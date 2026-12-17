import { calendarAt } from '../calendar.js';
import { packsHunt, packsSetOut } from '../wildlife/wolves.js';
import type { System } from './system.js';

/**
 * Wildlife, every tick: on the hour wolf packs may set out from dens near the settlement;
 * packs out hunting follow their prey, strike, and go home.
 */
export const wildlifeSystem: System = {
  name: 'wildlife',
  update(state, ctx) {
    if (calendarAt(state.tick, ctx.data).secondOfDay % 3600 === 0) packsSetOut(state, ctx);
    if (state.wildlife.packs.length > 0) packsHunt(state, ctx, ctx.nav());
  },
};
