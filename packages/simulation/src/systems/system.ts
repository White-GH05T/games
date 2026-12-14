import type { GameData } from '@frontier/game-data';
import type { SimEvent } from '../events.js';
import type { RngStreams } from '../rng.js';
import type { SimState } from '../state.js';
import type { World } from '../world/world.js';

export interface SystemContext {
  readonly data: GameData;
  readonly rng: RngStreams;
  readonly world: World;
  emit(event: SimEvent): void;
  /** Records that a resource node's remaining amount changed, for the next delta. */
  nodeChanged(nodeId: number): void;
}

/**
 * A simulation system runs once per tick, in a fixed order, after commands are applied
 * and after the tick counter has advanced.
 */
export interface System {
  readonly name: string;
  update(state: SimState, ctx: SystemContext): void;
}
