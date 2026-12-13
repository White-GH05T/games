import { RESOURCE_IDS, type GameData, type ResourceId, type SeasonDef } from '@frontier/game-data';
import { calendarAt } from '../calendar.js';
import { takeResource, toMilli, type EconomyState } from '../economy/economy.js';
import { recordUnmet, rollLedger } from '../economy/ledger.js';
import { activeModifiers, factorFor } from '../economy/modifiers.js';
import type { SimState } from '../state.js';
import type { System, SystemContext } from './system.js';

/** Foods in the order survivors eat them: most perishable first, then by resource order. */
const eatingOrder = (data: GameData): ResourceId[] =>
  RESOURCE_IDS.filter((id) => data.resources[id].nutrition !== undefined).sort(
    (a, b) =>
      data.resources[b].spoilagePerDay - data.resources[a].spoilagePerDay ||
      RESOURCE_IDS.indexOf(a) - RESOURCE_IDS.indexOf(b),
  );

/**
 * Settlement upkeep, applied on the hour: the ledger rolls over at midnight, stored food
 * and water spoil once a day, survivors eat and drink at meal times, and the camp burns
 * fuel through the night. Unmet needs are recorded and announced; their consequences
 * (health, morale, death) arrive with survivor needs in Phases 5–6.
 */
export const economySystem: System = {
  name: 'economy',
  update(state, ctx) {
    const { data } = ctx;
    const calendar = calendarAt(state.tick, data);
    if (calendar.secondOfDay % 3600 !== 0) return;
    const economy = state.economy;
    const season = data.seasons[calendar.seasonIndex] as SeasonDef;
    const modifiers = activeModifiers(state.difficulty, season.id, data);
    const hour = calendar.hour;

    if (hour === 0) {
      rollLedger(economy.ledger, calendar.day);
      economy.revision++;
      applySpoilage(economy, data, factorFor(modifiers, 'spoilage'));
    }

    const consumption = factorFor(modifiers, 'consumption');
    const { needs } = data.economy;
    if (needs.mealHours.includes(hour) && economy.survivors > 0) {
      const share = economy.survivors / needs.mealHours.length;
      const nutrition = toMilli(share * needs.nutritionPerSurvivorPerDay * consumption);
      const missingFood = eat(economy, data, nutrition);
      if (missingFood > 0) shortage(state, ctx, 'food', missingFood);
      const water = toMilli(share * needs.waterPerSurvivorPerDay * consumption);
      const missingWater = water - takeResource(economy, 'water', water, 'meals');
      if (missingWater > 0) shortage(state, ctx, 'water', missingWater);
    }

    const night = hour >= season.sunsetHour || hour < season.sunriseHour;
    if (night && season.heatingFuelPerHour > 0) {
      let needed = toMilli(season.heatingFuelPerHour * consumption);
      for (const fuel of data.economy.heating.fuels) {
        if (needed === 0) break;
        needed -= takeResource(economy, fuel, needed, 'heating');
      }
      if (needed > 0) shortage(state, ctx, 'heat', needed);
    }
  },
};

/** Eats `nutrition` milli-nutrition from stored food. Returns the shortfall. */
function eat(economy: EconomyState, data: GameData, nutrition: number): number {
  let remaining = nutrition;
  for (const food of eatingOrder(data)) {
    if (remaining <= 0) break;
    const perUnit = data.resources[food].nutrition as number;
    const wanted = Math.ceil(remaining / perUnit);
    const eaten = takeResource(economy, food, wanted, 'meals');
    remaining -= eaten * perUnit;
  }
  return Math.max(0, remaining);
}

function applySpoilage(economy: EconomyState, data: GameData, factor: number): void {
  for (const id of RESOURCE_IDS) {
    const rate = data.resources[id].spoilagePerDay * factor;
    const stock = economy.stock[id];
    if (rate <= 0 || stock <= 0) continue;
    takeResource(economy, id, Math.floor(stock * rate), 'spoilage');
  }
}

function shortage(
  state: SimState,
  ctx: SystemContext,
  need: 'food' | 'water' | 'heat',
  missing: number,
): void {
  recordUnmet(state.economy.ledger, need, missing);
  state.economy.revision++;
  ctx.emit({ type: 'shortage', tick: state.tick, need, missing });
}
