import type { SeasonDef } from '@frontier/game-data';
import { calendarAt } from '../calendar.js';
import { drawWeather, startSpell, weatherKind } from '../weather/weather.js';
import type { System } from './system.js';

/**
 * Weather comes in spells. On the hour after a spell runs out, the next is drawn from the
 * current season's weights. Harsh weather wears buildings down every hour it lasts, though
 * never below 1 health.
 */
export const weatherSystem: System = {
  name: 'weather',
  update(state, ctx) {
    const { data } = ctx;
    const calendar = calendarAt(state.tick, data);
    if (calendar.secondOfDay % 3600 !== 0) return;
    const weather = state.weather;
    if (state.tick >= weather.until) {
      const season = data.seasons[calendar.seasonIndex] as SeasonDef;
      const rng = ctx.rng.get('weather');
      const kind = drawWeather(season, rng, data);
      const previous = weather.kind;
      state.weather = startSpell(kind, state.tick, rng, data);
      if (kind !== previous) {
        state.weatherRevision++;
        ctx.emit({ type: 'weatherChanged', tick: state.tick, weather: kind, previous });
      } else {
        // The same weather carries on; clients keep the original start.
        state.weather.since = weather.since;
      }
    }

    const wear = weatherKind(state.weather, data).buildingWearPerHour;
    if (wear > 0) {
      for (const b of state.buildings.list) {
        const def = data.buildings[b.type];
        // Weather batters buildings but never finishes them off; neglect does that.
        const health = Math.max(1, b.health - Math.max(1, Math.round(def.maxHealth * wear)));
        if (health !== b.health) {
          b.health = health;
          state.buildings.revision++;
        }
      }
    }
  },
};
