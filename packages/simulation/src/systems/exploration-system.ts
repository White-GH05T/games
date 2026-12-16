import { buildingSight, layoutKey, survivorTile } from '../exploration/fog.js';
import type { SimState } from '../state.js';
import type { System, SystemContext } from './system.js';

/**
 * Exploration, every few ticks: the fog of war lifts around every survivor (farther
 * around scouts) and, when the building layout changes, around buildings.
 */
export const explorationSystem: System = {
  name: 'exploration',
  update(state, ctx) {
    if (state.tick % ctx.data.exploration.revealEveryTicks !== 0) return;
    revealAll(state, ctx);
  },
};

/** Reveals what every survivor and building can see now. */
export function revealAll(state: SimState, ctx: SystemContext): void {
  const def = ctx.data.exploration;
  const layout = layoutKey(state.buildings.list);
  if (layout !== state.exploration.layout) {
    state.exploration.layout = layout;
    for (const b of state.buildings.list) {
      const sight = buildingSight(b, ctx.data);
      ctx.reveal(sight.x, sight.z, sight.r);
    }
  }
  for (const s of state.survivors.list) {
    const at = survivorTile(s, state.tick);
    ctx.reveal(at.x, at.z, s.scout ? def.scoutSight : def.survivorSight);
  }
}
