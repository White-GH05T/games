import { assaultNotice, sightedText } from '../ui/hud/combatModel';
import { gameData, type BuildingId, type DiseaseId, type SeasonDef } from '@frontier/game-data';
import { PROTOCOL_VERSION, type Command, type SimSpeed } from '@frontier/shared';
import {
  buildingSight,
  calendarAt,
  gameSecondsAt,
  generateWorld,
  type BuildingView,
  type NeedId,
  type PlacementResult,
  type SimEvent,
  type SimSnapshot,
  type SimulationHost,
  type SurvivorView,
  type Unsubscribe,
  type WeatherView,
  type World,
  type AssaultView,
  type PackView,
  type RaidView,
} from '@frontier/simulation';
import { config } from '../config';
import { computeDaylight } from '../render/daylight';
import { GameRenderer, type ClickInfo } from '../render/GameRenderer';
import type { GameLaunchConfig } from '../state/appStore';
import { useHud } from '../state/hudStore';
import { useSettings } from '../state/settingsStore';
import { useWorld } from '../state/worldStore';
import { ClockModel } from './clockModel';
import { FogModel } from './fogModel';
import { anchorAt, nextRotation, SettlementModel } from './placementModel';
import { LocalWorkerHost } from './hosts/LocalWorkerHost';
import { listSaves, readSave, writeSave } from './saves';
import { WorldOverlay } from './WorldOverlay';
import { compassDirection } from './overlayModel';
import { RemoteHost } from './hosts/RemoteHost';
import { haulText, mishapNotice, returnNotice } from '../ui/hud/expeditionModel';
import { searchableSiteAt, searchNotice } from '../ui/hud/siteModel';

/** HUD refresh interval. The HUD shows minutes; it never needs per-frame updates. */
const HUD_INTERVAL_MS = 250;
/** Two in-game hours between autosaves. */
const AUTOSAVE_TICKS = (2 * 3600) / gameData.timing.gameSecondsPerTick;
const FPS_INTERVAL_MS = 500;
/** How far around the view centre the placement overlay marks suitable tiles. */
const SUITABILITY_RADIUS = 26;
/** The overlay is recomputed when the view centre moves this many tiles. */
const SUITABILITY_STEP = 6;

const seasonName = (id: string): string => gameData.seasons.find((s) => s.id === id)?.name ?? id;
const buildingName = (type: BuildingId): string => gameData.buildings[type].name;
const lowerFirst = (text: string): string => text.charAt(0).toLowerCase() + text.slice(1);
/** "Ada", "Ada and Bram", "Ada, Bram and Cora". */
const listNames = (names: readonly string[]): string =>
  names.length <= 1
    ? (names[0] ?? 'No one')
    : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;

const sameCheck = (a: PlacementResult | null, b: PlacementResult): boolean =>
  a !== null && a.ok === b.ok && (a.ok || (!b.ok && a.reason === b.reason));

const SHORTAGE_MESSAGES: Record<NeedId, { title: string; body: string }> = {
  food: { title: 'Food has run out', body: 'Survivors went hungry. Gather or grow more food.' },
  water: {
    title: 'Water has run out',
    body: 'Survivors went thirsty. Fetch water from a river or lake.',
  },
  heat: { title: 'Fuel has run out', body: 'The camp went cold tonight. Stock wood or fuel.' },
};

/** Lets the browser paint (e.g. a loading message) before a long synchronous step. */
const nextFrame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

/**
 * Regenerates the host's world from its seed and checks that it matches exactly. The
 * world is deterministic, so a mismatch means a different client/server build.
 */
export function regenerateWorld(snapshot: SimSnapshot): World {
  const world = generateWorld({ seed: snapshot.seed, size: snapshot.world.size, data: gameData });
  if (world.version !== snapshot.world.version || world.hash !== snapshot.world.hash) {
    throw new Error(
      `World mismatch: the simulation generated world ${snapshot.world.hash} (v${snapshot.world.version}) ` +
        `but this client generated ${world.hash} (v${world.version}). Reload the page.`,
    );
  }
  return world;
}

/**
 * Connects a simulation host, the renderer and the HUD. Owns their lifetimes: create with
 * `GameClient.boot`, release with `dispose`.
 */
export class GameClient {
  private clock: ClockModel | null = null;
  private renderer: GameRenderer | null = null;
  private readonly unsubscribers: Unsubscribe[] = [];
  private disposed = false;
  /** Day on which each shortage was last announced; one warning per need per day. */
  private readonly shortageNotified = new Map<NeedId, number>();
  /** Cases of each illness on the current day, to announce outbreaks once. */
  private readonly illnessToday = new Map<DiseaseId, { day: number; count: number }>();
  private difficulty: SimSnapshot['difficulty'] = 'normal';
  private settlement: SettlementModel | null = null;
  private world: World | null = null;
  /** Survivors by id, merged from the snapshot and every delta. */
  private readonly survivors = new Map<number, SurvivorView>();
  /** Survivors changed since the store was last refreshed (it refreshes with the HUD). */
  private survivorsDirty = false;
  /** Save slot this game writes to. */
  private saveId = '';
  private saving: Promise<boolean> | null = null;
  /** Tick of the last autosave (or of the start of play). */
  private autosavedAt = 0;
  /** Bumped when buildings or nodes change, so the placement overlay is recomputed. */
  private settlementRevision = 0;
  /** What the placement overlay currently shows ('' when hidden). */
  private suitabilityKey = '';
  private fog: FogModel | null = null;
  /** Icons, labels and threat markers over the 3D view. */
  private overlay: WorldOverlay | null = null;
  /** Wolf packs out on the land, by id. */
  private packs = new Map<number, PackView>();
  /** Survivors marked as the selected building's workers. */
  private highlightKey = '';
  /** Revision of the fog last handed to the HUD (the minimap). */
  private fogShown = -1;
  /** What each building sees through the fog, for showing wolves only where seen. */
  private buildingSights: { x: number; z: number; r: number }[] = [];

  private constructor(private readonly host: SimulationHost) {}

  static async boot(canvas: HTMLCanvasElement, launch: GameLaunchConfig): Promise<GameClient> {
    if (launch.host === 'server' && !config.gameServerUrl) {
      throw new Error('This build has no game server configured. Start a single-player game.');
    }
    const host =
      launch.host === 'server' && config.gameServerUrl
        ? new RemoteHost(config.gameServerUrl)
        : new LocalWorkerHost();
    const client = new GameClient(host);
    try {
      await client.init(canvas, launch);
    } catch (error) {
      client.dispose();
      throw error;
    }
    return client;
  }

  private async init(canvas: HTMLCanvasElement, launch: GameLaunchConfig): Promise<void> {
    const hud = useHud.getState();
    const settings = useSettings.getState();

    hud.setLoading(
      launch.host === 'server' ? 'Connecting to the game server…' : 'Starting simulation…',
    );
    this.saveId = launch.saveId;
    let snapshot: SimSnapshot;
    if (launch.resume) {
      const save = readSave(launch.saveId);
      if (!save || !this.host.load) throw new Error('This save could not be found.');
      snapshot = await this.host.load(save);
    } else {
      snapshot = await this.host.start({
        seed: launch.seed,
        difficulty: launch.difficulty,
        worldSize: launch.worldSize,
      });
    }
    if (this.disposed) return;
    if (
      snapshot.protocolVersion !== PROTOCOL_VERSION ||
      snapshot.gameDataVersion !== gameData.version
    ) {
      throw new Error(
        `Version mismatch: simulation speaks protocol ${snapshot.protocolVersion} / data ${snapshot.gameDataVersion}, ` +
          `this client expects ${PROTOCOL_VERSION} / ${gameData.version}. Reload the page.`,
      );
    }

    hud.setLoading('Generating world…');
    await nextFrame();
    if (this.disposed) return;
    const world = regenerateWorld(snapshot);
    this.world = world;
    useWorld.getState().setWorld(world, snapshot.age);
    this.settlement = new SettlementModel(world, gameData, snapshot.age);
    const fog = new FogModel(world.size);
    fog.load(snapshot.explored);
    this.fog = fog;
    this.settlement.setExplored(fog.explored);
    useWorld.getState().setExplored(fog.explored, fog.revision);
    this.fogShown = fog.revision;

    hud.setLoading('Building terrain…');
    await nextFrame();
    if (this.disposed) return;
    this.renderer = await GameRenderer.create(canvas, world, gameData, {
      renderer: settings.renderer,
      quality: settings.graphicsQuality,
      cameraSettings: () => useSettings.getState(),
      onHover: (tile) => {
        useWorld.getState().setHovered(tile);
        this.refreshPointer();
      },
      onClick: (click) => this.handleClick(click),
    });
    if (this.disposed) return;
    if (canvas.parentElement) {
      this.overlay = new WorldOverlay(
        canvas.parentElement,
        (x, z) => this.focusCamera(x, z),
        (id) => this.selectBuilding(id),
      );
    }
    this.renderer.worldView.setExplored(fog.explored, null);
    this.applyBuildings(snapshot.buildings);
    this.applyNodes(snapshot.nodes);
    this.applySurvivors(snapshot.survivors, []);
    this.applyPacks(snapshot.packs);
    this.applyRaids(snapshot.raids);
    useWorld.getState().setExpeditions(snapshot.expeditions);
    useWorld.getState().setSites(snapshot.sites);
    this.applyAssaults(snapshot.assaults, snapshot.cleared);

    const clock = new ClockModel(
      snapshot,
      gameData.timing.ticksPerSecond,
      performance.now(),
      gameData.timing.nightSkipTicksPerSecond,
    );
    this.clock = clock;
    this.difficulty = snapshot.difficulty;
    useHud
      .getState()
      .setSaving(!!this.host.save, listSaves().find((s) => s.id === this.saveId)?.savedAt ?? null);
    useHud.getState().setEconomy(snapshot.economy, snapshot.difficulty);
    this.applyWeather(snapshot.weather);
    this.unsubscribers.push(
      this.host.onDelta((delta) => {
        clock.apply(delta, performance.now());
        if (delta.economy) useHud.getState().setEconomy(delta.economy, this.difficulty);
        if (delta.buildings) this.applyBuildings(delta.buildings);
        if (delta.nodes) this.applyNodes(delta.nodes);
        if (delta.weather) this.applyWeather(delta.weather);
        if (delta.packs) this.applyPacks(delta.packs);
        if (delta.raids) this.applyRaids(delta.raids);
        if (delta.revealed) this.applyRevealed(delta.revealed);
        if (delta.expeditions) useWorld.getState().setExpeditions(delta.expeditions);
        if (delta.sites) useWorld.getState().setSites(delta.sites);
        if (delta.assaults && delta.cleared) this.applyAssaults(delta.assaults, delta.cleared);
        if (delta.survivors || delta.departed) {
          this.applySurvivors(delta.survivors ?? [], delta.departed ?? []);
        }
        for (const event of delta.events) this.handleEvent(event);
      }),
      this.host.onError((message) => useHud.getState().setError(message)),
      useSettings.subscribe((next, prev) => {
        if (next.graphicsQuality !== prev.graphicsQuality)
          this.renderer?.setQuality(next.graphicsQuality);
        if (!next.showFps) useHud.getState().setFps(null);
      }),
    );

    let lastHud = -Infinity;
    let lastFps = -Infinity;
    const renderer = this.renderer;
    renderer.start((dt) => {
      const now = performance.now();
      const tick = clock.estimateTick(now);
      const calendar = calendarAt(Math.floor(tick), gameData);
      const hour = (gameSecondsAt(tick, gameData) % 86_400) / 3600;
      const season = gameData.seasons[calendar.seasonIndex] as SeasonDef;
      renderer.applyDaylight(computeDaylight(hour, season));
      renderer.setSeason(season.id);
      renderer.survivorsView.update(tick, dt);
      renderer.wolvesView.update(tick, dt, (x, z) => this.seen(x, z));
      renderer.raidersView.update(tick, dt, (x, z) => this.seen(x, z));
      this.overlay?.update({
        project: renderer.projector(),
        ...renderer.viewSize(),
        heightAt: (x, z) => renderer.heightAt(x, z),
        survivors: renderer.survivorsView.positions(),
        raiders: renderer.raidersView.positions(),
        wolves: renderer.wolvesView.positions(),
      });

      if (now - lastHud >= HUD_INTERVAL_MS) {
        lastHud = now;
        if (this.survivorsDirty) {
          this.survivorsDirty = false;
          useWorld.getState().setSurvivors([...this.survivors.values()]);
        }
        useHud.getState().setTime(clock.current, calendar);
        // Autosave every couple of in-game hours, so a closed tab loses little.
        if (clock.current.tick - this.autosavedAt >= AUTOSAVE_TICKS) {
          this.autosavedAt = clock.current.tick;
          void this.saveGame(true);
        }
        useWorld.getState().setView(renderer.viewFootprint());
        this.refreshSuitability();
        if (this.fog && this.fog.revision !== this.fogShown) {
          this.fogShown = this.fog.revision;
          useWorld.getState().setExplored(this.fog.explored, this.fog.revision);
        }
      }
      if (useSettings.getState().showFps && now - lastFps >= FPS_INTERVAL_MS) {
        lastFps = now;
        useHud.getState().setFps(Math.round(renderer.engine.getFps()));
      }
    });
    useHud.getState().setRunning(renderer.backendName);
    this.autosavedAt = clock.current.tick;
    // Save when the player switches away or closes the tab: reloading resumes from here.
    const saveOnHide = () => {
      if (document.visibilityState === 'hidden') void this.saveGame(true);
    };
    document.addEventListener('visibilitychange', saveOnHide);
    this.unsubscribers.push(() => document.removeEventListener('visibilitychange', saveOnHide));
  }

  private applyPacks(packs: readonly PackView[]): void {
    this.packs = new Map(packs.map((p) => [p.id, p]));
    this.renderer?.wolvesView.sync(packs);
    this.overlay?.setPacks(packs);
  }

  private applyRaids(raids: readonly RaidView[]): void {
    this.renderer?.raidersView.sync(raids);
    this.overlay?.setRaids(raids);
  }

  /** Parties out to clear lairs, and lairs cleared for good (no longer drawn). */
  private applyAssaults(assaults: readonly AssaultView[], cleared: readonly number[]): void {
    useWorld.getState().setAssaults(assaults, cleared);
    this.renderer?.worldView.setCleared(new Set(cleared));
  }

  send(command: Command): void {
    this.host.send(command);
  }

  get paused(): boolean {
    return this.clock?.current.paused ?? false;
  }

  togglePause(): void {
    this.send({ type: this.paused ? 'resume' : 'pause' });
  }

  setSpeed(speed: SimSpeed): void {
    if (this.clock?.current.speed !== speed) this.send({ type: 'setSpeed', speed });
    if (this.paused) this.send({ type: 'resume' });
  }

  rotateCamera(direction: 1 | -1): void {
    this.renderer?.camera.rotate(direction);
  }

  /** Moves the camera to look at a ground position (tile coordinates). */
  focusCamera(x: number, z: number): void {
    this.renderer?.camera.focusOn(x, z);
  }

  /** Selects a tile (as if clicked) or clears the selection. */
  selectTile(tile: number | null): void {
    useWorld.getState().setSelection(tile === null ? null : { tile });
    this.renderer?.survivorsView.setSelected(null);
    this.refreshPointer();
  }

  /** Selects a building or clears the selection. */
  selectBuilding(id: number | null): void {
    useWorld.getState().setSelection(id === null ? null : { building: id });
    this.renderer?.survivorsView.setSelected(null);
    this.refreshPointer();
  }

  /** Selects a survivor or clears the selection. */
  selectSurvivor(id: number | null): void {
    useWorld.getState().setSelection(id === null ? null : { survivor: id });
    this.renderer?.survivorsView.setSelected(id);
    this.refreshPointer();
  }

  /** Moves the camera to a survivor and selects them. */
  focusSurvivor(id: number): void {
    const drawn = this.renderer?.survivorsView.positions().find((s) => s.id === id);
    if (drawn) this.focusCamera(drawn.x, drawn.z);
    this.selectSurvivor(id);
  }

  /** Enters scouting mode: the next click on the map sends the survivor there. */
  startScouting(survivor: number): void {
    const world = useWorld.getState();
    if (world.placement) this.cancelPlacement();
    world.toggleBuildMenu(false);
    world.setScouting(survivor);
    this.refreshPointer();
  }

  cancelScouting(): void {
    useWorld.getState().setScouting(null);
    this.refreshPointer();
  }

  recallScout(survivor: number): void {
    this.send({ type: 'recallScout', survivor });
  }

  /** Enters placement mode: the building follows the pointer until placed or cancelled. */
  startPlacement(type: BuildingId): void {
    const world = useWorld.getState();
    world.setScouting(null);
    world.setSelection(null);
    world.setPlacement({ type, rotation: world.placement?.rotation ?? 0, at: null, check: null });
    this.refreshPointer();
  }

  rotatePlacement(): void {
    const { placement, setPlacement } = useWorld.getState();
    if (!placement) return;
    setPlacement({ ...placement, rotation: nextRotation(placement.rotation) });
    this.refreshPointer();
  }

  cancelPlacement(): void {
    useWorld.getState().setPlacement(null);
    this.refreshPointer();
  }

  upgradeBuilding(id: number): void {
    this.send({ type: 'upgradeBuilding', id });
  }

  demolishBuilding(id: number): void {
    this.send({ type: 'demolishBuilding', id });
  }

  setWorkers(id: number, workers: number): void {
    this.send({ type: 'setWorkers', id, workers: Math.max(0, workers) });
  }

  setCrop(id: number, crop: string): void {
    this.send({ type: 'setCrop', id, crop });
  }

  setAutoRelocate(id: number, enabled: boolean): void {
    this.send({ type: 'setAutoRelocate', id, enabled });
  }

  relocateBuilding(id: number): void {
    this.send({ type: 'relocateBuilding', id });
  }

  /** Fast-forwards to sunrise (only at night). */
  /** Skips every night automatically (and the current one, if it is night). */
  setAutoSkipNight(enabled: boolean): void {
    this.send({ type: 'setAutoSkipNight', enabled });
  }

  skipNight(): void {
    this.send({ type: 'skipNight' });
  }

  /**
   * Saves the game to its slot in this browser. Autosaves are silent unless they fail.
   * Resolves to whether the save succeeded.
   */
  saveGame(auto = false): Promise<boolean> {
    if (this.saving) return this.saving;
    const save = this.host.save?.bind(this.host);
    if (!save) return Promise.resolve(false);
    const { notify, setSaving } = useHud.getState();
    this.saving = save()
      .then((data) => {
        if (this.disposed) return false;
        const summary = writeSave(this.saveId, data, Date.now());
        setSaving(true, summary.savedAt);
        if (!auto) notify({ tone: 'info', title: 'Game saved' });
        return true;
      })
      .catch((error: unknown) => {
        if (!this.disposed) {
          notify({
            tone: 'warning',
            title: auto ? 'Autosave failed' : 'Could not save',
            body: error instanceof Error ? error.message : String(error),
          });
        }
        return false;
      })
      .finally(() => {
        this.saving = null;
      });
    return this.saving;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const unsubscribe of this.unsubscribers) unsubscribe();
    this.host.dispose();
    this.overlay?.dispose();
    this.overlay = null;
    this.renderer?.dispose();
    this.renderer = null;
    // A client aborted during boot (e.g. React StrictMode's double effect in development)
    // can finish after its replacement started: only clear the store if it is still ours.
    if (this.world && useWorld.getState().world === this.world) useWorld.getState().setWorld(null);
  }

  private handleEvent(event: SimEvent): void {
    const { notify } = useHud.getState();
    switch (event.type) {
      case 'dayStarted': {
        void this.saveGame(true); // autosave every midnight too
        const calendar = calendarAt(event.tick, gameData);
        notify({
          tone: 'info',
          title: `Day ${event.day}`,
          body: `${seasonName(calendar.season)}, year ${calendar.year}`,
        });
        break;
      }
      case 'seasonStarted':
        notify({
          tone: 'highlight',
          title: `${seasonName(event.season)} has arrived`,
          body: `Year ${event.year}`,
        });
        break;
      case 'shortage': {
        const { day } = calendarAt(event.tick, gameData);
        if (this.shortageNotified.get(event.need) === day) break;
        this.shortageNotified.set(event.need, day);
        notify({ tone: 'warning', ...SHORTAGE_MESSAGES[event.need] });
        break;
      }
      case 'commandRejected':
        notify({ tone: 'warning', title: 'Not possible', body: event.reason });
        break;
      case 'constructionCompleted': {
        const def = gameData.buildings[event.buildingType];
        const level = def.levels[event.level - 1];
        notify({
          tone: 'highlight',
          title: event.level === 1 ? `${def.name} built` : `${def.name} upgraded`,
          ...(level ? { body: level.name } : {}),
        });
        break;
      }
      case 'buildingCollapsed':
        notify({
          tone: 'warning',
          title: `${buildingName(event.buildingType)} collapsed`,
          body: 'It fell apart after going without maintenance.',
        });
        break;
      case 'maintenanceUnpaid': {
        const n = event.buildings.length;
        notify({
          tone: 'warning',
          title: 'Maintenance unpaid',
          body: `${n} building${n === 1 ? '' : 's'} went without upkeep and lost condition. Stock what they need.`,
        });
        break;
      }
      case 'survivorDied': {
        const causes: Record<string, string> = {
          starvation: 'starved',
          dehydration: 'died of thirst',
          cold: 'died of cold',
          injury: 'died of their injuries',
          wolves: 'was killed by wolves',
          raiders: 'was killed by raiders',
        };
        const cause =
          causes[event.cause] ??
          `died of ${gameData.diseases[event.cause as DiseaseId].name.toLowerCase()}`;
        notify({
          tone: 'warning',
          title: `${event.name} ${cause}`,
          body: 'The settlement mourns. Morale has fallen.',
        });
        break;
      }
      case 'fellIll': {
        // One notice for the first case of the day, and one when it becomes an outbreak.
        const disease = gameData.diseases[event.disease];
        const { day } = calendarAt(event.tick, gameData);
        const seen = this.illnessToday.get(event.disease);
        const count = seen?.day === day ? seen.count + 1 : 1;
        this.illnessToday.set(event.disease, { day, count });
        if (count === 1) {
          notify({
            tone: 'warning',
            title: `${event.name} has ${disease.name.toLowerCase()}`,
            body: event.caught
              ? `Caught from someone they live or work with. ${disease.description}`
              : disease.description,
          });
        } else if (count === 3) {
          notify({
            tone: 'warning',
            title: `${disease.name} is spreading`,
            body: "Several have fallen ill today. Keep everyone warm, fed and housed, and the sick in a healer's care.",
          });
        }
        break;
      }
      case 'injured':
        notify({
          tone: 'warning',
          title: `${event.name} was hurt at work`,
          body: "They must rest for a few days. A healer's hut with medicine speeds recovery.",
        });
        break;
      case 'poiSighted': {
        const kind = gameData.poiKinds[event.kind];
        notify({
          tone: kind.dangerous ? 'warning' : 'highlight',
          title: `${kind.name} found`,
          body: kind.dangerous
            ? `${kind.description} Keep people away from it.`
            : `${kind.description} There may be something to find there.`,
        });
        break;
      }
      case 'scoutArrived':
        notify({
          tone: 'info',
          title: `${event.name} has scouted the land`,
          body: 'They are heading back to their work.',
        });
        break;
      case 'scoutTurnedBack':
        notify({
          tone: 'warning',
          title: `${event.name} turned back`,
          body:
            event.reason === 'unreachable'
              ? 'There is no way to walk there.'
              : event.reason === 'exhausted'
                ? 'Too tired to go on, they are going home to rest.'
                : 'They are unwell and are coming home.',
        });
        break;
      case 'siteSearched':
        notify(searchNotice(gameData, event));
        break;
      case 'expeditionDeparted': {
        const place = gameData.expeditions.destinations[event.destination].name;
        notify({
          tone: 'info',
          title: `The party sets out for ${lowerFirst(place)}`,
          body: `${listNames(event.names)} will be away for days. Track them in Expeditions (X).`,
        });
        break;
      }
      case 'expeditionArrived':
        notify({
          tone: 'info',
          title: `The party reached ${lowerFirst(gameData.expeditions.destinations[event.destination].name)}`,
          body: 'They have begun searching.',
        });
        break;
      case 'expeditionMishap':
        if (event.mishap !== 'delay') {
          notify({
            tone: 'warning',
            title: 'Trouble on the expedition',
            body: `${mishapNotice(event)}.`,
          });
        }
        break;
      case 'expeditionTurnedBack':
        if (event.reason !== 'recalled') {
          notify({
            tone: 'warning',
            title: 'The party has turned back',
            body:
              event.reason === 'supplies'
                ? 'Their rations are running short.'
                : 'Someone is badly hurt.',
          });
        }
        break;
      case 'expeditionReturned':
        notify(returnNotice(gameData, event));
        break;
      case 'expeditionLost':
        notify({
          tone: 'warning',
          title: 'An expedition was lost',
          body: `${listNames(event.names)} never came back from ${lowerFirst(gameData.expeditions.destinations[event.destination].name)}.`,
        });
        break;
      case 'wolvesSighted': {
        const seen = this.packs.get(event.pack);
        const pack = seen ? { x: seen.x / 1000, z: seen.z / 1000 } : null;
        notify({
          tone: 'danger',
          title: `${event.size} wolves are hunting${pack ? this.fromCamp(pack) : ''}`,
          ...(pack ? { focus: pack } : {}),
          body:
            event.prey === 'herd'
              ? `A pack of ${event.size} is after the animals in an unguarded pen. A watchfire nearby keeps wolves away.`
              : `A pack of ${event.size} is after someone out in the open. Wolves will not come near the camp fire or a watchfire.`,
        });
        break;
      }
      case 'wolfAttack':
        if (event.prey === 'herd') {
          notify({
            tone: 'warning',
            title: `Wolves took ${event.animals === 1 ? 'an animal' : `${event.animals} animals`}`,
            body: 'Build a watchfire beside the pen to guard it.',
          });
        } else if (!event.killed) {
          notify({
            tone: 'warning',
            title: `${event.name} was attacked by wolves`,
            body: 'Badly hurt, they must rest for days. Watchfires make work far from the camp safer.',
          });
        }
        break;
      case 'raidersSighted':
        notify({
          tone: 'danger',
          title: `${event.size} bandit${event.size === 1 ? '' : 's'} attacking${this.fromCamp(event)}!`,
          focus: { x: event.x, z: event.z },
          body: sightedText(gameData, useHud.getState().economy?.stock),
        });
        break;
      case 'raidEnded': {
        const fell = event.fallen === 0 ? '' : ` ${event.fallen} of them fell.`;
        if (event.outcome === 'repelled') {
          notify({
            tone: 'highlight',
            title: 'The raiders were driven off',
            body: `They ran without taking anything.${fell}`,
          });
        } else if (event.outcome === 'looted') {
          const goods = haulText(gameData, event.goods);
          notify({
            tone: 'warning',
            title: 'Raiders looted the stores',
            body: `${goods ? `They made off with ${goods}.` : 'They found nothing worth taking.'}${fell} With more people fit to fight, they can be stopped.`,
          });
        }
        break;
      }
      case 'assaultEnded':
        notify(assaultNotice(gameData, event));
        break;
      case 'wallBreached':
        notify({
          tone: 'warning',
          title: `Raiders broke through the ${gameData.buildings[event.buildingType].name.toLowerCase()}`,
          body: 'The way in is open. Rebuild it once they are gone; stone walls and braced gates hold out longer, and watchtowers shoot at bands hacking at the walls.',
        });
        break;
      case 'territoryChanged':
        notify(
          event.change > 0
            ? {
                tone: 'highlight',
                title: 'Your territory grows',
                body: `${event.change} more tiles are yours to build on (${event.tiles} in all). The golden line marks the border.`,
              }
            : {
                tone: 'warning',
                title: 'Your territory shrinks',
                body: `${-event.change} tiles are no longer claimed. Buildings there stay, but nothing new can go up.`,
              },
        );
        break;
      case 'wolvesDrivenOff':
        notify({ tone: 'info', title: 'Wolves driven off', body: 'The fires kept them at bay.' });
        break;
      case 'recovered':
        // Visible on the survivor; recoveries are good news but not worth a notice each.
        break;
      case 'survivorsArrived': {
        const names = event.names;
        const who =
          names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
        notify({
          tone: 'highlight',
          title: names.length === 1 ? 'A newcomer arrives' : `${names.length} newcomers arrive`,
          body: `${who} ${names.length === 1 ? 'has' : 'have'} come to join the settlement.`,
        });
        break;
      }
      case 'weatherChanged': {
        const kind = gameData.weather.kinds[event.weather];
        if (kind.warn) notify({ tone: 'warning', title: kind.name, body: kind.description });
        break;
      }
      case 'harvestCompleted':
        notify({
          tone: 'highlight',
          title: `${gameData.crops[event.crop].name} harvested`,
          body: 'The field lies fallow until the next sowing.',
        });
        break;
      case 'cropFailed':
        notify({
          tone: 'warning',
          title: `Frost killed the ${gameData.crops[event.crop].name.toLowerCase()}`,
          body: 'The field must be sown again.',
        });
        break;
      case 'buildingRelocated':
        notify({
          tone: 'highlight',
          title: `${buildingName(event.buildingType)} moved`,
          body: 'Nothing was left to gather, so it is being rebuilt where there is more.',
        });
        if (useWorld.getState().selectedBuilding === event.from) this.selectBuilding(event.to);
        break;
      case 'relocationBlocked':
        notify({
          tone: 'warning',
          title: `${buildingName(event.buildingType)} cannot move`,
          body: `Nothing is left to gather. ${event.reason}`,
        });
        break;
      case 'nodeDepleted':
        // Shown on the map (the node disappears) and on the gathering building's status.
        break;
    }
  }

  private applyWeather(weather: WeatherView): void {
    useHud.getState().setWeather(weather);
    this.renderer?.setWeather(gameData.weather.kinds[weather.kind]);
  }

  /** While placing: tints the tiles around the view where the building would fit. */
  private refreshSuitability(): void {
    const renderer = this.renderer;
    const settlement = this.settlement;
    if (!renderer || !settlement) return;
    const placement = useWorld.getState().placement;
    if (!placement) {
      if (this.suitabilityKey !== '') renderer.setSuitability(null);
      this.suitabilityKey = '';
      return;
    }
    const view = renderer.viewCentre();
    const centre = {
      x: Math.round(view.x / SUITABILITY_STEP) * SUITABILITY_STEP,
      z: Math.round(view.z / SUITABILITY_STEP) * SUITABILITY_STEP,
    };
    const key = `${placement.type}:${placement.rotation}:${centre.x}:${centre.z}:${this.settlementRevision}`;
    if (key === this.suitabilityKey) return;
    this.suitabilityKey = key;
    renderer.setSuitability(
      settlement.suitableTiles(placement.type, placement.rotation, centre, SUITABILITY_RADIUS),
    );
  }

  /** Newly explored tiles: lifts the fog on the map and in placement checks. */
  private applyRevealed(tiles: readonly number[]): void {
    const fog = this.fog;
    if (!fog) return;
    const fresh = fog.reveal(tiles);
    if (fresh.length === 0) return;
    this.renderer?.worldView.setExplored(fog.explored, fresh);
    this.settlementRevision++;
    this.refreshPointer();
  }

  /**
   * Whether someone can see a spot (tile coordinates) right now: near a survivor (farther
   * for scouts) or within a building's sight.
   */
  private seen(x: number, z: number): boolean {
    for (const b of this.buildingSights) {
      if ((b.x - x) ** 2 + (b.z - z) ** 2 <= b.r * b.r) return true;
    }
    const renderer = this.renderer;
    if (!renderer) return false;
    const { survivorSight, scoutSight } = gameData.exploration;
    for (const s of renderer.survivorsView.positions()) {
      const r = this.survivors.get(s.id)?.scout ? scoutSight : survivorSight;
      if ((s.x - x) ** 2 + (s.z - z) ** 2 <= r * r) return true;
    }
    return false;
  }

  private applyBuildings(buildings: readonly BuildingView[]): void {
    const settlement = this.settlement;
    if (!settlement) return;
    this.buildingSights = buildings.map((b) => buildingSight(b, gameData));
    settlement.setBuildings(buildings);
    this.renderer?.setTerritory(settlement.territory.mask, settlement.territory.key);
    this.settlementRevision++;
    useWorld.getState().setBuildings(buildings);
    this.renderer?.buildingsView.sync(buildings);
    this.overlay?.setBuildings(buildings);
    this.renderer?.survivorsView.setIndoorHomes(
      new Set(
        buildings
          .filter((b) => {
            const def = gameData.buildings[b.type];
            return !def.walkable && (def.levels[b.level - 1]?.housing ?? 0) > 0;
          })
          .map((b) => b.id),
      ),
    );
    this.renderer?.worldView.setHiddenNodes(settlement.hiddenNodes());
    this.refreshPointer();
  }

  private applySurvivors(changed: readonly SurvivorView[], departed: readonly number[]): void {
    for (const s of changed) this.survivors.set(s.id, s);
    for (const id of departed) this.survivors.delete(id);
    this.survivorsDirty = true;
    this.renderer?.survivorsView.sync([...this.survivors.values()]);
    this.overlay?.setSurvivors(this.survivors.values());
    this.refreshHighlights();
    if (departed.length > 0 && departed.includes(useWorld.getState().selectedSurvivor ?? -1)) {
      this.selectSurvivor(null);
    }
  }

  private applyNodes(changes: Readonly<Record<number, number>>): void {
    const settlement = this.settlement;
    if (!settlement) return;
    useWorld.getState().setNodes(settlement.updateNodes(changes));
    this.settlementRevision++;
    this.renderer?.worldView.setHiddenNodes(settlement.hiddenNodes());
    this.refreshPointer();
  }

  private handleClick(click: ClickInfo): void {
    const world = useWorld.getState();
    const settlement = this.settlement;
    if (world.placement) {
      if (click.secondary) this.cancelPlacement();
      else this.place(click.shift);
      return;
    }
    if (world.scouting !== null) {
      if (!click.secondary && click.tile !== null && settlement) {
        const size = settlement.world.size;
        // A click on a ruin that has been found sends them to search it.
        const site = searchableSiteAt(
          settlement.world,
          gameData,
          click.tile,
          world.explored,
          world.sites,
        );
        if (site) {
          this.send({ type: 'searchSite', survivor: world.scouting, poi: site.id });
        } else {
          this.send({
            type: 'scout',
            survivor: world.scouting,
            x: click.tile % size,
            z: Math.floor(click.tile / size),
          });
        }
      }
      this.cancelScouting();
      return;
    }
    if (click.survivor !== null && !click.secondary) {
      this.selectSurvivor(world.selectedSurvivor === click.survivor ? null : click.survivor);
      return;
    }
    if (click.secondary || click.tile === null || !settlement) {
      this.selectTile(null);
      return;
    }
    const building = settlement.buildingAtTile(click.tile);
    if (building) this.selectBuilding(world.selectedBuilding === building.id ? null : building.id);
    else this.selectTile(world.selected === click.tile ? null : click.tile);
  }

  /** Orders the previewed building, if the local check allows it. Shift keeps placing. */
  private place(keepPlacing: boolean): void {
    const { placement } = useWorld.getState();
    if (!placement?.at || !placement.check) return;
    if (!placement.check.ok) {
      useHud.getState().notify({
        tone: 'warning',
        title: 'Cannot build here',
        body: placement.check.reason,
      });
      return;
    }
    this.send({
      type: 'placeBuilding',
      building: placement.type,
      x: placement.at.x,
      z: placement.at.z,
      rotation: placement.rotation,
    });
    // Walls and gates go up a tile at a time, so placing them carries on until cancelled.
    if (!keepPlacing && !gameData.buildings[placement.type].barrier) this.cancelPlacement();
  }

  /** Updates the placement preview, or the hover/selection outline, after any change. */
  private refreshPointer(): void {
    const renderer = this.renderer;
    const settlement = this.settlement;
    if (!renderer || !settlement) return;
    const world = useWorld.getState();
    const { placement, hovered } = world;
    const size = settlement.world.size;

    const hoveredBuilding =
      !placement && hovered !== null ? (settlement.buildingAtTile(hovered)?.id ?? null) : null;
    this.overlay?.setHovered(hoveredBuilding);
    this.overlay?.setSelected(world.selectedBuilding);
    this.refreshHighlights();

    if (placement) {
      renderer.setMarker(null);
      if (hovered === null) {
        renderer.setPlacementPreview(null);
        if (placement.at) world.setPlacement({ ...placement, at: null, check: null });
        return;
      }
      const def = gameData.buildings[placement.type];
      const at = anchorAt(def, placement.rotation, hovered % size, Math.floor(hovered / size));
      const check = settlement.check(placement.type, at.x, at.z, placement.rotation);
      const unchanged =
        placement.at?.x === at.x && placement.at.z === at.z && sameCheck(placement.check, check);
      if (!unchanged) world.setPlacement({ ...placement, at, check });
      renderer.setPlacementPreview({
        type: placement.type,
        ...at,
        rotation: placement.rotation,
        valid: check.ok,
      });
      return;
    }

    renderer.setPlacementPreview(null);
    const selected =
      world.selectedBuilding !== null ? settlement.building(world.selectedBuilding) : undefined;
    if (selected) {
      renderer.setMarker(settlement.rectOf(selected), 'select', true);
    } else if (world.selected !== null) {
      renderer.setMarker(
        { x: world.selected % size, z: Math.floor(world.selected / size), w: 1, d: 1 },
        'select',
      );
    } else if (hovered !== null) {
      const under = settlement.buildingAtTile(hovered);
      if (under) renderer.setMarker(settlement.rectOf(under), 'hover', true);
      else renderer.setMarker({ x: hovered % size, z: Math.floor(hovered / size), w: 1, d: 1 });
    } else {
      renderer.setMarker(null);
    }
  }

  /** " from the north-east", for a threat at a spot (tile coordinates); '' at the camp. */
  private fromCamp(at: { x: number; z: number }): string {
    const world = this.world;
    if (!world) return '';
    const direction = compassDirection(world.start, at);
    return direction ? ` from the ${direction}` : '';
  }

  /** Marks the selected building's workers, builders and patients in the world. */
  private refreshHighlights(): void {
    const id = useWorld.getState().selectedBuilding;
    const ids = new Set<number>();
    if (id !== null) {
      for (const s of this.survivors.values()) {
        if (s.job === id || s.site === id || s.patientAt === id) ids.add(s.id);
      }
    }
    const key = `${id}:${[...ids].join(',')}`;
    if (key === this.highlightKey) return;
    this.highlightKey = key;
    this.renderer?.survivorsView.setHighlighted(ids);
    this.overlay?.setHighlighted(ids);
  }
}
