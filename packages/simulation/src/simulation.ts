import {
  assertValidGameData,
  DIFFICULTY_IDS,
  gameData as builtInGameData,
  WORLD_SIZE_IDS,
  type DifficultyId,
  type GameData,
  type WorldSizeId,
} from '@frontier/game-data';
import {
  PROTOCOL_VERSION,
  type Command,
  type CommandEnvelope,
  type PlayerId,
  type RejectionCode,
} from '@frontier/shared';
import {
  buildingView,
  type Building,
  type BuildingView,
  type Rotation,
} from './buildings/buildings.js';
import { placementContext } from './buildings/operations.js';
import { checkPlacement, type PlacementResult } from './buildings/placement.js';
import { applyCommand } from './commands.js';
import type { SimEvent } from './events.js';
import { hashValue } from './hash.js';
import { RngStreams } from './rng.js';
import { migrateSave, SAVE_VERSION, SaveError, type SaveGame } from './save.js';
import type { ClockView, SimDelta, SimSnapshot, SimState } from './state.js';
import { calendarAt, nextSunrise } from './calendar.js';
import { createEconomy, economyView } from './economy/economy.js';
import { calendarSystem } from './systems/calendar-system.js';
import { buildingSystem } from './systems/building-system.js';
import { economySystem } from './systems/economy-system.js';
import { weatherSystem } from './systems/weather-system.js';
import { startSpell, weatherView } from './weather/weather.js';
import type { System, SystemContext } from './systems/system.js';
import { survivorSystem } from './systems/survivor-system.js';
import { wildlifeSystem } from './systems/wildlife-system.js';
import { combatSystem } from './systems/combat-system.js';
import { assaultView, type AssaultView } from './combat/assaults.js';
import { createCombatState, raidView, type RaidView } from './combat/raids.js';
import { explorationSystem, revealAll } from './systems/exploration-system.js';
import { expeditionSystem } from './systems/expedition-system.js';
import {
  createExpeditionsState,
  expeditionView,
  type ExpeditionView,
} from './expeditions/expeditions.js';
import { createSitesState, siteViews } from './exploration/sites.js';
import { territoryOf } from './exploration/territory.js';
import { createExplorationState, revealDisc, sightings } from './exploration/fog.js';
import { createWildlifeState, packView, type PackView } from './wildlife/wolves.js';
import { buildNavGrid, Pathfinder, terrainCosts, type NavGrid } from './survivors/navigation.js';
import { updateEfficiency } from './survivors/needs.js';
import {
  createSurvivorsState,
  spawnSurvivor,
  survivorView,
  type SurvivorView,
} from './survivors/survivors.js';
import { generateWorld } from './world/generate.js';
import type { World } from './world/world.js';

export const MAX_SEED_LENGTH = 64;

export interface NewGameConfig {
  readonly seed: string;
  readonly difficulty: DifficultyId;
  readonly worldSize: WorldSizeId;
}

export interface SimulationOptions extends NewGameConfig {
  readonly data?: GameData;
  /**
   * Decides whether a player may issue a command. Single-player allows everything;
   * multiplayer rooms supply role-based permissions.
   */
  readonly authorize?: (playerId: PlayerId, command: Command) => boolean;
  /** Restores a saved game instead of starting a new one (see `Simulation.load`). */
  readonly restore?: SaveGame;
}

/** Systems in execution order. Order is part of the game rules: do not reorder casually. */
const SYSTEMS: readonly System[] = [
  calendarSystem,
  weatherSystem,
  economySystem,
  survivorSystem,
  explorationSystem,
  expeditionSystem,
  wildlifeSystem,
  combatSystem,
  buildingSystem,
];

const validatedData = new WeakSet<GameData>();

/** Deep copy through JSON: saves must survive exactly this round trip through storage. */
const cloneJson = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

export function normalizeSeed(seed: string): string {
  const trimmed = seed.trim();
  if (trimmed.length === 0) throw new RangeError('Seed must not be empty.');
  if (trimmed.length > MAX_SEED_LENGTH) {
    throw new RangeError(`Seed must be at most ${MAX_SEED_LENGTH} characters.`);
  }
  return trimmed;
}

/**
 * The authoritative game simulation. Pure and deterministic: no timers, no I/O, no
 * global randomness. A host decides when to call `step()`.
 */
export class Simulation {
  readonly data: GameData;
  /** Generated terrain. Immutable; gameplay changes to it live in `state`. */
  readonly world: World;
  private readonly state: SimState;
  private readonly rng: RngStreams;
  private readonly authorize: (playerId: PlayerId, command: Command) => boolean;
  private readonly ctx: SystemContext;
  private queue: CommandEnvelope[] = [];
  private pendingEvents: SimEvent[] = [];
  private lastClock: ClockView;
  private lastDeltaTick: number;
  private lastEconomyRevision: number;
  private lastBuildingsRevision: number;
  private lastWeatherRevision: number;
  private lastWildlifeRevision: number;
  private lastCombatRevision: number;
  private lastExpeditionsRevision: number;
  private lastSitesRevision: number;
  /** Claimed land as of the last tick, to report when it grows or shrinks. */
  private lastTerritory: { key: string; tiles: number };
  private changedNodes = new Set<number>();
  private changedSurvivors = new Set<number>();
  private departedSurvivors: number[] = [];
  private revealedTiles: number[] = [];
  private terrain: Uint8Array | null = null;
  private navGrid: NavGrid | null = null;

  constructor(options: SimulationOptions) {
    this.data = options.data ?? builtInGameData;
    if (!validatedData.has(this.data)) {
      assertValidGameData(this.data);
      validatedData.add(this.data);
    }
    if (!DIFFICULTY_IDS.includes(options.difficulty)) {
      throw new RangeError(`Unknown difficulty "${String(options.difficulty)}".`);
    }
    if (!WORLD_SIZE_IDS.includes(options.worldSize)) {
      throw new RangeError(`Unknown world size "${String(options.worldSize)}".`);
    }
    const seed = normalizeSeed(options.seed);
    this.world = generateWorld({ seed, size: options.worldSize, data: this.data });
    const restore = options.restore;
    if (
      restore &&
      (restore.world.version !== this.world.version || restore.world.hash !== this.world.hash)
    ) {
      throw new SaveError(
        'This save was made with a different world generator and cannot be loaded.',
      );
    }
    this.state = restore
      ? cloneJson(restore.state)
      : {
          seed,
          difficulty: options.difficulty,
          worldSize: options.worldSize,
          tick: 0,
          speed: 1,
          paused: false,
          skipUntil: null,
          autoSkipNight: false,
          age: 'primitive',
          economy: createEconomy(options.difficulty, this.data, calendarAt(0, this.data).day),
          buildings: { list: [this.startingCamp()], nextId: 2, revision: 0 },
          survivors: createSurvivorsState(),
          nodes: {},
          weather: { kind: this.data.weather.start, since: 0, until: 0 },
          weatherRevision: 0,
          wildlife: createWildlifeState(),
          combat: createCombatState(),
          exploration: createExplorationState(),
          expeditions: createExpeditionsState(),
          discoveries: createSitesState(),
        };
    this.rng = new RngStreams(seed, restore?.rng);
    if (!restore) {
      this.state.weather = startSpell(
        this.data.weather.start,
        0,
        this.rng.get('weather'),
        this.data,
      );
      this.populate();
    }
    this.authorize = options.authorize ?? (() => true);
    this.ctx = {
      data: this.data,
      rng: this.rng,
      world: this.world,
      emit: (event) => this.pendingEvents.push(event),
      nodeChanged: (id) => this.changedNodes.add(id),
      survivorChanged: (id) => this.changedSurvivors.add(id),
      survivorRemoved: (id) => {
        this.changedSurvivors.delete(id);
        this.departedSurvivors.push(id);
      },
      reveal: (x, z, radius) => {
        const fresh = revealDisc(this.state.exploration, this.world, x, z, radius);
        if (fresh.length === 0) return;
        for (const i of fresh) this.revealedTiles.push(i);
        for (const event of sightings(this.world, fresh, this.state.tick)) {
          this.pendingEvents.push(event);
        }
      },
      terrain: () => (this.terrain ??= terrainCosts(this.world, this.data)),
      nav: () => this.nav(),
      pathfinder: new Pathfinder(),
    };
    if (this.state.exploration.words.length === 0) {
      // A new settlement (or a save from before the fog of war) knows the land about the camp.
      const { x, z } = this.world.start;
      this.ctx.reveal(x + 0.5, z + 0.5, this.data.exploration.startRadius);
      revealAll(this.state, this.ctx);
    }
    // What was known at the start goes out in the snapshot, not as a discovery.
    this.revealedTiles = [];
    this.pendingEvents = [];
    this.lastClock = this.clock();
    this.lastDeltaTick = this.state.tick;
    this.lastEconomyRevision = this.state.economy.revision;
    this.lastBuildingsRevision = this.state.buildings.revision;
    this.lastWeatherRevision = this.state.weatherRevision;
    this.lastWildlifeRevision = this.state.wildlife.revision;
    this.lastCombatRevision = this.state.combat.revision;
    this.lastExpeditionsRevision = this.state.expeditions.revision;
    this.lastSitesRevision = this.state.discoveries.revision;
    const territory = territoryOf(this.world, this.data, this.state.buildings.list);
    this.lastTerritory = { key: territory.key, tiles: territory.tiles };
  }

  get tick(): number {
    return this.state.tick;
  }

  get paused(): boolean {
    return this.state.paused;
  }

  get speed(): SimState['speed'] {
    return this.state.speed;
  }

  /** True while fast-forwarding through the night. */
  get skipping(): boolean {
    return this.state.skipUntil !== null;
  }

  /**
   * Restores a game from a save (any supported version). Throws a `SaveError` with a
   * player-facing message when the save cannot be loaded.
   */
  static load(
    value: unknown,
    options: Pick<SimulationOptions, 'data' | 'authorize'> = {},
  ): Simulation {
    const data = options.data ?? builtInGameData;
    const save = migrateSave(value, data);
    const { seed, difficulty, worldSize } = save.state;
    return new Simulation({ ...options, seed, difficulty, worldSize, restore: save });
  }

  /** Everything needed to restore this game exactly, including the RNG streams. */
  save(): SaveGame {
    return {
      saveVersion: SAVE_VERSION,
      gameDataVersion: this.data.version,
      world: { size: this.world.sizeId, version: this.world.version, hash: this.world.hash },
      state: cloneJson(this.state),
      rng: this.rng.getState(),
    };
  }

  /** Queues a command to be applied at the next tick boundary. */
  enqueue(envelope: CommandEnvelope): void {
    this.queue.push(envelope);
  }

  /**
   * Applies queued commands. Called at the start of every tick, and by hosts while the
   * game is paused so that commands (including "resume") still take effect.
   */
  processCommands(): void {
    if (this.queue.length === 0) return;
    const queue = this.queue;
    this.queue = [];
    for (const envelope of queue) {
      const reject = (code: RejectionCode, reason: string): void =>
        this.ctx.emit({
          type: 'commandRejected',
          tick: this.state.tick,
          playerId: envelope.playerId,
          seq: envelope.seq,
          command: envelope.command.type,
          code,
          reason,
        });
      if (!this.authorize(envelope.playerId, envelope.command)) {
        reject('notPermitted', 'You do not have permission to do that.');
        continue;
      }
      const result = applyCommand(this.state, envelope, {
        data: this.data,
        world: this.world,
        emit: this.ctx.emit,
        survivorRemoved: this.ctx.survivorRemoved,
      });
      if (!result.ok) reject(result.error.code, result.error.reason);
    }
  }

  /** Reports when finished, upgraded or demolished buildings change the claimed land. */
  private noteTerritory(): void {
    const territory = territoryOf(this.world, this.data, this.state.buildings.list);
    if (territory.key === this.lastTerritory.key) return;
    const change = territory.tiles - this.lastTerritory.tiles;
    this.lastTerritory = { key: territory.key, tiles: territory.tiles };
    if (change !== 0) {
      this.pendingEvents.push({
        type: 'territoryChanged',
        tick: this.state.tick,
        tiles: territory.tiles,
        change,
      });
    }
  }

  /** Advances the simulation by exactly one tick. */
  step(): void {
    this.processCommands();
    this.state.tick += 1;
    for (const system of SYSTEMS) system.update(this.state, this.ctx);
    this.noteTerritory();
    if (this.state.skipUntil !== null && this.state.tick >= this.state.skipUntil) {
      this.state.skipUntil = null;
    }
    // With auto-skip on, nightfall (or resuming at night) starts the fast-forward.
    if (
      this.state.autoSkipNight &&
      !this.state.paused &&
      this.state.skipUntil === null &&
      !calendarAt(this.state.tick, this.data).isDaylight
    ) {
      this.state.skipUntil = nextSunrise(this.state.tick, this.data);
    }
  }

  /** Returns everything that changed since the previous call, or null if nothing did. */
  takeDelta(): SimDelta | null {
    const clock = this.clock();
    const clockChanged =
      clock.speed !== this.lastClock.speed ||
      clock.paused !== this.lastClock.paused ||
      clock.skipping !== this.lastClock.skipping ||
      clock.autoSkip !== this.lastClock.autoSkip;
    const tickChanged = this.state.tick !== this.lastDeltaTick;
    const economyChanged = this.state.economy.revision !== this.lastEconomyRevision;
    const buildingsChanged = this.state.buildings.revision !== this.lastBuildingsRevision;
    const nodesChanged = this.changedNodes.size > 0;
    const survivorsChanged = this.changedSurvivors.size > 0;
    const departed = this.departedSurvivors.length > 0;
    const weatherChanged = this.state.weatherRevision !== this.lastWeatherRevision;
    const packsChanged = this.state.wildlife.revision !== this.lastWildlifeRevision;
    const raidsChanged = this.state.combat.revision !== this.lastCombatRevision;
    const revealed = this.revealedTiles.length > 0;
    const expeditionsChanged = this.state.expeditions.revision !== this.lastExpeditionsRevision;
    const sitesChanged = this.state.discoveries.revision !== this.lastSitesRevision;
    if (
      !clockChanged &&
      !tickChanged &&
      !economyChanged &&
      !buildingsChanged &&
      !nodesChanged &&
      !survivorsChanged &&
      !departed &&
      !weatherChanged &&
      !packsChanged &&
      !raidsChanged &&
      !revealed &&
      !expeditionsChanged &&
      !sitesChanged &&
      this.pendingEvents.length === 0
    ) {
      return null;
    }
    const delta: SimDelta = {
      tick: this.state.tick,
      ...(clockChanged ? { clock } : {}),
      ...(economyChanged ? { economy: economyView(this.state.economy) } : {}),
      ...(buildingsChanged ? { buildings: this.buildings() } : {}),
      ...(nodesChanged ? { nodes: this.nodeView([...this.changedNodes]) } : {}),
      ...(survivorsChanged ? { survivors: this.survivors(this.changedSurvivors) } : {}),
      ...(departed ? { departed: this.departedSurvivors } : {}),
      ...(weatherChanged ? { weather: weatherView(this.state.weather) } : {}),
      ...(packsChanged ? { packs: this.packs() } : {}),
      ...(raidsChanged
        ? { raids: this.raids(), assaults: this.assaults(), cleared: this.cleared() }
        : {}),
      ...(revealed ? { revealed: this.revealedTiles } : {}),
      ...(expeditionsChanged ? { expeditions: this.expeditions() } : {}),
      ...(sitesChanged ? { sites: siteViews(this.state, this.world, this.data) } : {}),
      events: this.pendingEvents,
    };
    this.pendingEvents = [];
    this.lastClock = clock;
    this.lastDeltaTick = this.state.tick;
    this.lastEconomyRevision = this.state.economy.revision;
    this.lastBuildingsRevision = this.state.buildings.revision;
    this.lastWeatherRevision = this.state.weatherRevision;
    this.lastWildlifeRevision = this.state.wildlife.revision;
    this.lastCombatRevision = this.state.combat.revision;
    this.lastExpeditionsRevision = this.state.expeditions.revision;
    this.lastSitesRevision = this.state.discoveries.revision;
    this.changedNodes = new Set();
    this.changedSurvivors = new Set();
    this.departedSurvivors = [];
    this.revealedTiles = [];
    return delta;
  }

  snapshot(): SimSnapshot {
    return {
      protocolVersion: PROTOCOL_VERSION,
      gameDataVersion: this.data.version,
      seed: this.state.seed,
      difficulty: this.state.difficulty,
      age: this.state.age,
      world: { size: this.world.sizeId, version: this.world.version, hash: this.world.hash },
      clock: this.clock(),
      economy: economyView(this.state.economy),
      buildings: this.buildings(),
      survivors: this.survivors(),
      weather: weatherView(this.state.weather),
      packs: this.packs(),
      raids: this.raids(),
      assaults: this.assaults(),
      cleared: this.cleared(),
      explored: [...this.state.exploration.words],
      expeditions: this.expeditions(),
      sites: siteViews(this.state, this.world, this.data),
      nodes: this.nodeView(Object.keys(this.state.nodes).map(Number)),
    };
  }

  /** Survivors as clients see them: all of them, or only those with the given ids. */
  survivors(only?: ReadonlySet<number>): SurvivorView[] {
    return this.state.survivors.list
      .filter((s) => !only || only.has(s.id))
      .map((s) => survivorView(s, this.data));
  }

  /** Parties away on expeditions, as clients see them. */
  expeditions(): ExpeditionView[] {
    return this.state.expeditions.list.map((e) => expeditionView(e, this.data));
  }

  /** Bands of raiders out of their camps, as clients see them. */
  raids(): RaidView[] {
    return this.state.combat.raids.map((r) => raidView(r, this.data));
  }

  /** Parties out to clear lairs, as clients see them. */
  assaults(): AssaultView[] {
    return this.state.combat.assaults.map((a) => assaultView(a, this.world, this.data));
  }

  /** Lairs (point of interest ids) cleared for good. */
  cleared(): number[] {
    return Object.keys(this.state.combat.cleared)
      .map(Number)
      .sort((a, b) => a - b);
  }

  /** Wolf packs out of their dens, as clients see them. */
  packs(): PackView[] {
    return this.state.wildlife.packs.map(packView);
  }

  /** Whether a building may be placed there now (the same check placement commands run). */
  checkPlacement(type: string, x: number, z: number, rotation: Rotation): PlacementResult {
    return checkPlacement(
      placementContext(this.state, this.world, this.data),
      type,
      x,
      z,
      rotation,
    );
  }

  /** Every building as clients see it. */
  buildings(): BuildingView[] {
    return this.state.buildings.list.map((b) => buildingView(b, this.data));
  }

  /** Milli-units left in harvested nodes. */
  nodes(): Record<number, number> {
    return { ...this.state.nodes };
  }

  /** Live economy view (a copy). */
  economy(): ReturnType<typeof economyView> {
    return economyView(this.state.economy);
  }

  /** Stable hash of the full authoritative state, including RNG streams. */
  hash(): string {
    return hashValue({ state: this.state, world: this.world.hash, rng: this.rng.getState() });
  }

  /** Walking costs for the current layout, rebuilt when a building is placed or removed. */
  private nav(): NavGrid {
    const { list, nextId } = this.state.buildings;
    const key = `${nextId}:${list.length}`;
    if (!this.navGrid || this.navGrid.layout !== key) {
      this.terrain ??= terrainCosts(this.world, this.data);
      this.navGrid = buildNavGrid(this.world, this.data, this.terrain, list, key);
    }
    return this.navGrid;
  }

  /** The starting survivors, standing about the camp. */
  private populate(): void {
    const rng = this.rng.get('survivors');
    const camp = this.state.buildings.list[0] as Building;
    const { width, depth } = this.data.buildings.camp.footprint;
    const count = this.data.difficulties[this.state.difficulty].startingSurvivors;
    for (let i = 0; i < count; i++) {
      const x = (camp.x + rng.int(0, width - 1)) * 1000 + rng.int(150, 850);
      const z = (camp.z + rng.int(0, depth - 1)) * 1000 + rng.int(150, 850);
      const s = spawnSurvivor(this.state.survivors, this.data, rng, x, z);
      updateEfficiency(s, this.data);
    }
    this.state.economy.survivors = this.state.survivors.list.length;
  }

  private nodeView(ids: readonly number[]): Record<number, number> {
    const out: Record<number, number> = {};
    for (const id of [...ids].sort((a, b) => a - b)) out[id] = this.state.nodes[id] as number;
    return out;
  }

  /** The pre-placed starting camp, centred on the world's start tile. */
  private startingCamp(): Building {
    const def = this.data.buildings.camp;
    const { width, depth } = def.footprint;
    return {
      id: 1,
      type: 'camp',
      x: this.world.start.x - Math.floor(width / 2),
      z: this.world.start.z - Math.floor(depth / 2),
      rotation: 0,
      level: 1,
      construction: null,
      workers: 0,
      workerTarget: 0,
      builders: 0,
      labour: 0,
      buildLabour: 0,
      unreachable: false,
      health: def.maxHealth,
      invested: {},
      craftProgress: 0,
      farm: null,
      herd: null,
      autoRelocate: false,
      relocateBlocked: null,
      status: 'passive',
    };
  }

  private clock(): ClockView {
    return {
      tick: this.state.tick,
      speed: this.state.speed,
      paused: this.state.paused,
      skipping: this.state.skipUntil !== null,
      autoSkip: this.state.autoSkipNight,
    };
  }
}
