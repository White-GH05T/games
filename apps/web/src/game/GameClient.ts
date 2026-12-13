import { gameData, type SeasonDef } from '@frontier/game-data';
import { PROTOCOL_VERSION, type Command, type SimSpeed } from '@frontier/shared';
import {
  calendarAt,
  gameSecondsAt,
  generateWorld,
  type NeedId,
  type SimEvent,
  type SimSnapshot,
  type SimulationHost,
  type Unsubscribe,
  type World,
} from '@frontier/simulation';
import { config } from '../config';
import { computeDaylight } from '../render/daylight';
import { GameRenderer } from '../render/GameRenderer';
import type { GameLaunchConfig } from '../state/appStore';
import { useHud } from '../state/hudStore';
import { useSettings } from '../state/settingsStore';
import { useWorld } from '../state/worldStore';
import { ClockModel } from './clockModel';
import { LocalWorkerHost } from './hosts/LocalWorkerHost';
import { RemoteHost } from './hosts/RemoteHost';

/** HUD refresh interval. The HUD shows minutes; it never needs per-frame updates. */
const HUD_INTERVAL_MS = 250;
const FPS_INTERVAL_MS = 500;

const seasonName = (id: string): string => gameData.seasons.find((s) => s.id === id)?.name ?? id;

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
  private difficulty: SimSnapshot['difficulty'] = 'normal';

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
    const snapshot = await this.host.start({
      seed: launch.seed,
      difficulty: launch.difficulty,
      worldSize: launch.worldSize,
    });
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
    useWorld.getState().setWorld(world);

    hud.setLoading('Building terrain…');
    await nextFrame();
    if (this.disposed) return;
    this.renderer = await GameRenderer.create(canvas, world, gameData, {
      renderer: settings.renderer,
      quality: settings.graphicsQuality,
      cameraSettings: () => useSettings.getState(),
      onHover: (tile) => useWorld.getState().setHovered(tile),
      onSelect: (tile) => useWorld.getState().setSelected(tile),
    });
    if (this.disposed) return;

    const clock = new ClockModel(snapshot, gameData.timing.ticksPerSecond, performance.now());
    this.clock = clock;
    this.difficulty = snapshot.difficulty;
    useHud.getState().setEconomy(snapshot.economy, snapshot.difficulty);
    this.unsubscribers.push(
      this.host.onDelta((delta) => {
        clock.apply(delta, performance.now());
        if (delta.economy) useHud.getState().setEconomy(delta.economy, this.difficulty);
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
    renderer.start(() => {
      const now = performance.now();
      const tick = clock.estimateTick(now);
      const calendar = calendarAt(Math.floor(tick), gameData);
      const hour = (gameSecondsAt(tick, gameData) % 86_400) / 3600;
      const season = gameData.seasons[calendar.seasonIndex] as SeasonDef;
      renderer.applyDaylight(computeDaylight(hour, season));
      renderer.setSeason(season.id);

      if (now - lastHud >= HUD_INTERVAL_MS) {
        lastHud = now;
        useHud.getState().setTime(clock.current, calendar);
        useWorld.getState().setView(renderer.viewFootprint());
      }
      if (useSettings.getState().showFps && now - lastFps >= FPS_INTERVAL_MS) {
        lastFps = now;
        useHud.getState().setFps(Math.round(renderer.engine.getFps()));
      }
    });
    useHud.getState().setRunning(renderer.backendName);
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
    this.renderer?.select(tile);
    useWorld.getState().setSelected(tile);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const unsubscribe of this.unsubscribers) unsubscribe();
    this.host.dispose();
    this.renderer?.dispose();
    this.renderer = null;
    useWorld.getState().setWorld(null);
  }

  private handleEvent(event: SimEvent): void {
    const { notify } = useHud.getState();
    switch (event.type) {
      case 'dayStarted': {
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
    }
  }
}
