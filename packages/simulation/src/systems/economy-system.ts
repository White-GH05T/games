import { RESOURCE_IDS, type GameData, type SeasonDef } from '@frontier/game-data';
import { calendarAt } from '../calendar.js';
import { takeResource, toMilli, type EconomyState } from '../economy/economy.js';
import { recordUnmet, rollLedger } from '../economy/ledger.js';
import { activeModifiers, factorFor } from '../economy/modifiers.js';
import { heatingFuelPerHour, temperatureAt } from '../weather/weather.js';
import type { SimState } from '../state.js';
import type { System, SystemContext } from './system.js';

/**
 * Settlement upkeep, applied on the hour: the ledger rolls over at midnight, stored food
 * and water spoil and harvested bushes and fishing grounds grow back once a day, and the
 * camp burns fuel through the night, more the colder it is. A night hour without enough fuel
 * leaves everyone cold (the survivor system applies the harm). Meals are served by the
 * survivor system.
 */
export const economySystem: System = {
  name: 'economy',
  update(state, ctx) {
    const { data } = ctx;
    const calendar = calendarAt(state.tick, data);
    if (calendar.secondOfDay % 3600 !== 0) return;
    const economy = state.economy;
    const season = data.seasons[calendar.seasonIndex] as SeasonDef;
    const modifiers = activeModifiers(state.difficulty, season.id, data, state.weather.kind);
    const hour = calendar.hour;

    if (hour === 0) {
      rollLedger(economy.ledger, calendar.day);
      economy.revision++;
      applySpoilage(economy, data, factorFor(modifiers, 'spoilage'));
      regrowNodes(state, ctx);
    }

    const consumption = factorFor(modifiers, 'consumption');
    const night = hour >= season.sunsetHour || hour < season.sunriseHour;
    const fuelPerHour = heatingFuelPerHour(
      temperatureAt(state.tick, state.weather.kind, data),
      data,
    );
    let cold = false;
    if (night && fuelPerHour > 0 && state.survivors.list.length > 0) {
      let needed = toMilli(fuelPerHour * consumption);
      for (const fuel of data.economy.heating.fuels) {
        if (needed === 0) break;
        needed -= takeResource(economy, fuel, needed, 'heating');
      }
      if (needed > 0) {
        shortage(state, ctx, 'heat', needed);
        cold = true;
      }
    }
    state.survivors.cold = cold;
  },
};

/** Harvested nodes of kinds that grow back recover a share of their original amount. */
function regrowNodes(state: SimState, ctx: SystemContext): void {
  const { data, world } = ctx;
  for (const key of Object.keys(state.nodes)) {
    const id = Number(key);
    const node = world.nodes[id];
    const rate = node ? data.nodeKinds[node.kind].regrowPerDay : undefined;
    if (!node || !rate) continue;
    const full = toMilli(node.amount);
    const left = state.nodes[id] as number;
    if (left >= full) continue;
    state.nodes[id] = Math.min(full, left + toMilli(node.amount * rate));
    ctx.nodeChanged(id);
  }
}

function applySpoilage(economy: EconomyState, data: GameData, factor: number): void {
  for (const id of RESOURCE_IDS) {
    const rate = data.resources[id].spoilagePerDay * factor;
    const stock = economy.stock[id];
    if (rate <= 0 || stock <= 0) continue;
    takeResource(economy, id, Math.floor(stock * rate), 'spoilage');
  }
}

function shortage(state: SimState, ctx: SystemContext, need: 'heat', missing: number): void {
  recordUnmet(state.economy.ledger, need, missing);
  state.economy.revision++;
  ctx.emit({ type: 'shortage', tick: state.tick, need, missing });
}
