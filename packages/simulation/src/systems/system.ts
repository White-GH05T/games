import type { GameData } from '@frontier/game-data';
import type { SimEvent } from '../events.js';
import type { RngStreams } from '../rng.js';
import type { SimState } from '../state.js';
import type { NavGrid, Pathfinder } from '../survivors/navigation.js';
import type { World } from '../world/world.js';

export interface SystemContext {
  readonly data: GameData;
  readonly rng: RngStreams;
  readonly world: World;
  emit(event: SimEvent): void;
  /** Records that a resource node's remaining amount changed, for the next delta. */
  nodeChanged(nodeId: number): void;
  /** Records that a survivor changed (or appeared), for the next delta. */
  survivorChanged(id: number): void;
  /** Records that a survivor is gone, for the next delta. */
  survivorRemoved(id: number): void;
  /**
   * Lifts the fog of war within `radius` tiles of (x, z) (tile coordinates), recording
   * newly explored tiles for the next delta and reporting points of interest found.
   */
  reveal(x: number, z: number, radius: number): void;
  /** Walking costs per tile from terrain alone (0 = impassable). */
  terrain(): Uint8Array;
  /** Walking costs for the current building layout, rebuilt when buildings come or go. */
  nav(): NavGrid;
  readonly pathfinder: Pathfinder;
}

/**
 * A simulation system runs once per tick, in a fixed order, after commands are applied
 * and after the tick counter has advanced.
 */
export interface System {
  readonly name: string;
  update(state: SimState, ctx: SystemContext): void;
}
