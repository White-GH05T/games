import { calendarAt } from '../calendar.js';
import type { System } from './system.js';

/** Announces day, season and year boundaries. */
export const calendarSystem: System = {
  name: 'calendar',
  update(state, ctx) {
    const now = calendarAt(state.tick, ctx.data);
    const before = calendarAt(state.tick - 1, ctx.data);
    if (now.day !== before.day) {
      ctx.emit({ type: 'dayStarted', tick: state.tick, day: now.day });
    }
    if (now.seasonIndex !== before.seasonIndex) {
      ctx.emit({ type: 'seasonStarted', tick: state.tick, season: now.season, year: now.year });
    }
  },
};
