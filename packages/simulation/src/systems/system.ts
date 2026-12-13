import type { GameData } from '@frontier/game-data';
import type { SimEvent } from '../events.js';
import type { RngStreams } from '../rng.js';
import type { SimState } from '../state.js';

export interface SystemContext {
  readonly data: GameData;
  readonly rng: RngStreams;
  emit(event: SimEvent): void;
}

/**
 * A simulation system runs once per tick, in a fixed order, after commands are applied
 * and after the tick counter has advanced.
 */
export interface System {
  readonly name: string;
  update(state: SimState, ctx: SystemContext): void;
}
