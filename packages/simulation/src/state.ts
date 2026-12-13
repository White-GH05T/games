import type { DifficultyId, WorldSizeId } from '@frontier/game-data';
import type { SimSpeed } from '@frontier/shared';
import type { EconomyState, EconomyView } from './economy/economy.js';
import type { SimEvent } from './events.js';

/** The complete authoritative simulation state (grows with each phase). */
export interface SimState {
  readonly seed: string;
  readonly difficulty: DifficultyId;
  readonly worldSize: WorldSizeId;
  tick: number;
  speed: SimSpeed;
  paused: boolean;
  economy: EconomyState;
}

/** Time-control portion of the state, sent to clients whenever it changes. */
export interface ClockView {
  readonly tick: number;
  readonly speed: SimSpeed;
  readonly paused: boolean;
}

/**
 * What a client receives when it starts or (re)joins a game. Deliberately excludes RNG
 * state and anything else a client could use to predict hidden outcomes.
 */
export interface SimSnapshot {
  readonly protocolVersion: number;
  readonly gameDataVersion: number;
  readonly seed: string;
  readonly difficulty: DifficultyId;
  /**
   * Identifies the generated world. Clients regenerate it from the seed (it is far
   * smaller to send a seed than terrain) and compare hashes to detect any divergence.
   */
  readonly world: { readonly size: WorldSizeId; readonly version: number; readonly hash: string };
  readonly clock: ClockView;
  readonly economy: EconomyView;
}

/** Changes since the previous delta. Empty deltas are never emitted. */
export interface SimDelta {
  readonly tick: number;
  /** Present only when speed or pause state changed. The tick alone is always in `tick`. */
  readonly clock?: ClockView;
  /** Present only when the stockpile, ledger or population changed. */
  readonly economy?: EconomyView;
  readonly events: readonly SimEvent[];
}
