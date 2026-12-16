import { calendarAt } from '../calendar.js';
import { raidsAdvance, raidsSetOut } from '../combat/raids.js';
import type { System } from './system.js';

/**
 * Combat, every tick: on the hour bandit camps may send raiders; bands out raiding march,
 * fight the defenders in their way, loot or flee.
 */
export const combatSystem: System = {
  name: 'combat',
  update(state, ctx) {
    if (calendarAt(state.tick, ctx.data).secondOfDay % 3600 === 0) raidsSetOut(state, ctx);
    if (state.combat.raids.length > 0) raidsAdvance(state, ctx, ctx.nav());
  },
};
