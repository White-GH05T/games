import { gameData, type GameData, type WeatherId } from '@frontier/game-data';
import { describe, expect, it } from 'vitest';
import type { SimEvent } from '../events.js';
import { Simulation } from '../simulation.js';
import {
  addResource,
  capacityOf,
  createEconomy,
  storedIn,
  takeResource,
  toMilli,
} from './economy.js';
import { netFlow } from './ledger.js';
import { activeModifiers, factorFor } from './modifiers.js';
import { heatingFuelPerHour, temperatureAt } from '../weather/weather.js';

/** Ticks per game hour with the built-in timing (30 s per tick). */
const HOUR = 3600 / gameData.timing.gameSecondsPerTick;
/** Ticks from the 07:00 start to a later hour of day 1 (or day 2 for hour ≤ 7). */
const ticksUntil = (hour: number) =>
  ((hour - gameData.timing.startHour + 24) % 24) * HOUR || 24 * HOUR;

/** Game data where every season has only the given weather. */
const steadyWeather = (data: GameData, kind: WeatherId): GameData => ({
  ...data,
  weather: {
    ...data.weather,
    start: kind,
    seasons: {
      spring: { [kind]: 1 },
      summer: { [kind]: 1 },
      autumn: { [kind]: 1 },
      winter: { [kind]: 1 },
    },
  },
});

const newSim = (difficulty: 'easy' | 'normal' | 'hard' = 'normal', data?: GameData) =>
  new Simulation({ seed: 'economy', difficulty, worldSize: 'small', ...(data ? { data } : {}) });

const run = (sim: Simulation, ticks: number): SimEvent[] => {
  const events: SimEvent[] = [];
  for (let i = 0; i < ticks; i++) {
    sim.step();
    events.push(...(sim.takeDelta()?.events ?? []));
  }
  return events;
};

/** Game data with a custom starting stockpile for the normal difficulty. */
const withStart = (resources: Partial<Record<string, number>>): GameData => ({
  ...gameData,
  difficulties: {
    ...gameData.difficulties,
    normal: { ...gameData.difficulties.normal, startingResources: resources },
  },
});

describe('stockpile', () => {
  it('starts with the difficulty stockpile in milli-units', () => {
    const economy = createEconomy('normal', gameData, 1);
    expect(economy.stock.wood).toBe(80_000);
    expect(economy.stock.steel).toBe(0);
    expect(economy.survivors).toBe(8);
  });

  it('stores up to capacity and records the rest as overflow', () => {
    const economy = createEconomy('normal', gameData, 1);
    const free = capacityOf(economy, 'stockpile') - storedIn(economy, 'stockpile', gameData);
    const stored = addResource(economy, gameData, 'stone', free + 5_000, 'meals');
    expect(stored).toBe(free);
    expect(storedIn(economy, 'stockpile', gameData)).toBe(capacityOf(economy, 'stockpile'));
    expect(economy.ledger.today.flows.stone).toEqual({ meals: free + 5_000, overflow: -5_000 });
    expect(netFlow(economy.ledger.today, 'stone')).toBe(free);
  });

  it('never goes negative and rejects fractional milli-units', () => {
    const economy = createEconomy('normal', gameData, 1);
    expect(takeResource(economy, 'wood', 1_000_000, 'heating')).toBe(80_000);
    expect(economy.stock.wood).toBe(0);
    expect(() => takeResource(economy, 'wood', 0.5, 'heating')).toThrow(RangeError);
    expect(() => addResource(economy, gameData, 'wood', -1, 'meals')).toThrow(RangeError);
  });
});

describe('modifiers', () => {
  it('derives difficulty and seasonal multipliers and omits neutral ones', () => {
    expect(activeModifiers('normal', 'spring', gameData)).toEqual([]);
    const easySummer = activeModifiers('easy', 'summer', gameData);
    expect(factorFor(easySummer, 'consumption')).toBe(0.8);
    expect(factorFor(easySummer, 'production')).toBe(1.25);
    expect(factorFor(easySummer, 'spoilage')).toBe(1.6);
    expect(easySummer.map((m) => m.label)).toContain('Summer');
  });
});

describe('settlement upkeep', () => {
  it('feeds survivors at meal times, an equal share of every food in store', () => {
    const sim = newSim('normal', withStart({ meat: 10, food: 100, water: 100 }));
    run(sim, ticksUntil(12));
    const economy = sim.economy();
    // 8 survivors × 6 nutrition ÷ 3 meals = 16 nutrition, half from each food; meat has 6
    // per unit.
    const perFood = gameData.resources.food.nutrition as number;
    expect(economy.stock.meat).toBe(10_000 - Math.ceil(8_000 / 6));
    const fromMeat = Math.ceil(8_000 / 6) * 6;
    expect(economy.stock.food).toBe(100_000 - Math.ceil((16_000 - fromMeat) / perFood));
    // 8 survivors × 2 water ÷ 3 meals.
    expect(economy.stock.water).toBe(100_000 - toMilli(16 / 3));
    expect(economy.today.flows.meat?.meals).toBe(-Math.ceil(8_000 / 6));
  });

  it('applies the difficulty consumption modifier', () => {
    const sim = newSim('easy');
    const before = sim.economy().stock.water;
    run(sim, ticksUntil(12));
    // 10 survivors × 2 water × 0.8 ÷ 3 meals.
    expect(before - sim.economy().stock.water).toBe(toMilli((10 * 2 * 0.8) / 3));
  });

  it('burns fuel before wood through the night, more the colder it gets', () => {
    const base = withStart({ fuel: 1, wood: 50, food: 100, water: 100 });
    const data = steadyWeather(base, 'cloudy');
    const heating = { ...data.economy.heating, comfortC: 18, fuelPerDegreeHour: 0.1 };
    const sim = newSim('normal', { ...data, economy: { ...data.economy, heating } });
    const burn = (hour: number) =>
      toMilli(heatingFuelPerHour(temperatureAt(ticksUntil(hour), 'cloudy', sim.data), sim.data));
    run(sim, ticksUntil(18));
    // Spring nights start at 19:00: nothing burns by day, however cool.
    expect(sim.economy().stock.fuel).toBe(1_000);
    run(sim, 2 * HOUR); // 19:00 and 20:00
    const { stock, today } = sim.economy();
    expect(stock.fuel).toBe(0);
    expect(today.flows.wood?.heating).toBe(1_000 - burn(19) - burn(20)); // negative: burned
    // The night cools towards 05:00, so each hour burns more than the one before.
    expect(burn(20)).toBeGreaterThan(burn(19));
    expect(burn(4)).toBeGreaterThan(burn(23));
  });

  it('spoils perishable stock at midnight and rolls the ledger', () => {
    const sim = newSim('normal', withStart({ food: 100, water: 100, wood: 100 }));
    const events = run(sim, ticksUntil(0));
    expect(events.some((e) => e.type === 'dayStarted' && e.day === 2)).toBe(true);
    const economy = sim.economy();
    expect(economy.today.day).toBe(2);
    expect(economy.yesterday?.day).toBe(1);
    expect(economy.yesterday?.flows.food?.meals).toBeLessThan(0);
    // Spoilage is charged to the new day: 4% of forage, 2% of water in spring.
    expect(economy.today.flows.food?.spoilage).toBeLessThan(0);
    expect(economy.today.flows.water?.spoilage).toBeLessThan(0);
    expect(economy.today.flows.wood?.spoilage).toBeUndefined();
    expect(economy.today.flows.wood?.heating).toBeLessThan(0);
  });

  it('records and announces shortages', () => {
    const sim = newSim('normal', withStart({ food: 1 }));
    const events = run(sim, ticksUntil(12));
    const shortages = events.filter((e) => e.type === 'shortage');
    expect(shortages.map((e) => e.type === 'shortage' && e.need).sort()).toEqual(['food', 'water']);
    const economy = sim.economy();
    expect(economy.stock.food).toBe(0);
    expect(economy.today.unmet.food).toBe(16_000 - 3_000);
    expect(economy.today.unmet.water).toBe(toMilli(16 / 3));
  });

  it('sends the economy in deltas only when it changes', () => {
    const sim = newSim();
    sim.step();
    expect(sim.takeDelta()?.economy).toBeUndefined();
    for (let i = 1; i < ticksUntil(12) - 1; i++) sim.step();
    sim.takeDelta();
    sim.step();
    const delta = sim.takeDelta();
    expect(delta?.economy?.stock.food).toBeLessThan(120_000);
    // The view is a copy: mutating it cannot change the simulation.
    (delta!.economy!.stock as Record<string, number>).food = 1e9;
    expect(sim.economy().stock.food).toBeLessThan(120_000);
  });

  it('runs a full season deterministically', () => {
    const a = newSim();
    const b = newSim();
    run(a, ticksUntil(7) * 10);
    run(b, ticksUntil(7) * 10);
    expect(a.hash()).toBe(b.hash());
    expect(a.economy()).toEqual(b.economy());
  });
});
