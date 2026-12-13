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
import { applyCommand } from './commands.js';
import type { SimEvent } from './events.js';
import { hashValue } from './hash.js';
import { RngStreams } from './rng.js';
import type { ClockView, SimDelta, SimSnapshot, SimState } from './state.js';
import { calendarAt } from './calendar.js';
import { createEconomy, economyView } from './economy/economy.js';
import { calendarSystem } from './systems/calendar-system.js';
import { economySystem } from './systems/economy-system.js';
import type { System, SystemContext } from './systems/system.js';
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
}

/** Systems in execution order. Order is part of the game rules: do not reorder casually. */
const SYSTEMS: readonly System[] = [calendarSystem, economySystem];

const validatedData = new WeakSet<GameData>();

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
    this.state = {
      seed,
      difficulty: options.difficulty,
      worldSize: options.worldSize,
      tick: 0,
      speed: 1,
      paused: false,
      economy: createEconomy(options.difficulty, this.data, calendarAt(0, this.data).day),
    };
    this.rng = new RngStreams(seed);
    this.authorize = options.authorize ?? (() => true);
    this.ctx = {
      data: this.data,
      rng: this.rng,
      emit: (event) => this.pendingEvents.push(event),
    };
    this.lastClock = this.clock();
    this.lastDeltaTick = this.state.tick;
    this.lastEconomyRevision = this.state.economy.revision;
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
      const result = applyCommand(this.state, envelope);
      if (!result.ok) reject(result.error.code, result.error.reason);
    }
  }

  /** Advances the simulation by exactly one tick. */
  step(): void {
    this.processCommands();
    this.state.tick += 1;
    for (const system of SYSTEMS) system.update(this.state, this.ctx);
  }

  /** Returns everything that changed since the previous call, or null if nothing did. */
  takeDelta(): SimDelta | null {
    const clock = this.clock();
    const clockChanged =
      clock.speed !== this.lastClock.speed || clock.paused !== this.lastClock.paused;
    const tickChanged = this.state.tick !== this.lastDeltaTick;
    const economyChanged = this.state.economy.revision !== this.lastEconomyRevision;
    if (!clockChanged && !tickChanged && !economyChanged && this.pendingEvents.length === 0) {
      return null;
    }
    const delta: SimDelta = {
      tick: this.state.tick,
      ...(clockChanged ? { clock } : {}),
      ...(economyChanged ? { economy: economyView(this.state.economy, this.data) } : {}),
      events: this.pendingEvents,
    };
    this.pendingEvents = [];
    this.lastClock = clock;
    this.lastDeltaTick = this.state.tick;
    this.lastEconomyRevision = this.state.economy.revision;
    return delta;
  }

  snapshot(): SimSnapshot {
    return {
      protocolVersion: PROTOCOL_VERSION,
      gameDataVersion: this.data.version,
      seed: this.state.seed,
      difficulty: this.state.difficulty,
      world: { size: this.world.sizeId, version: this.world.version, hash: this.world.hash },
      clock: this.clock(),
      economy: economyView(this.state.economy, this.data),
    };
  }

  /** Live economy view (a copy). */
  economy(): ReturnType<typeof economyView> {
    return economyView(this.state.economy, this.data);
  }

  /** Stable hash of the full authoritative state, including RNG streams. */
  hash(): string {
    return hashValue({ state: this.state, world: this.world.hash, rng: this.rng.getState() });
  }

  private clock(): ClockView {
    return { tick: this.state.tick, speed: this.state.speed, paused: this.state.paused };
  }
}
