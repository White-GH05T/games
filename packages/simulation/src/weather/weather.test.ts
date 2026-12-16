import { gameData, SEASON_IDS, type GameData, type WeatherId } from '@frontier/game-data';
import { describe, expect, it } from 'vitest';
import type { SimEvent } from '../events.js';
import { Simulation } from '../simulation.js';
import { coolingAt, heatingFuelPerHour, nightFuel, temperatureAt } from './weather.js';

const HOUR = 3600 / gameData.timing.gameSecondsPerTick;
const DAY = 24 * HOUR;
const SEASON = gameData.timing.daysPerSeason * DAY;

const clone = (): GameData => structuredClone(gameData) as GameData;
const newSim = (data: GameData = gameData, seed = 'weather') =>
  new Simulation({ seed, difficulty: 'normal', worldSize: 'small', data });

/** Data in which every season has only `kind` of weather. */
function only(kind: WeatherId, data: GameData = clone()): GameData {
  data.weather.start = kind;
  for (const season of SEASON_IDS) data.weather.seasons[season] = { [kind]: 1 };
  return data;
}

function run(sim: Simulation, ticks: number): SimEvent[] {
  const events: SimEvent[] = [];
  for (let i = 0; i < ticks; i++) {
    sim.step();
    events.push(...(sim.takeDelta()?.events ?? []));
  }
  return events;
}

describe('temperature', () => {
  it('is warmest mid-afternoon and coldest before dawn', () => {
    const { coldestHour, warmestHour } = gameData.weather;
    expect(coolingAt(warmestHour, gameData)).toBe(0);
    expect(coolingAt(coldestHour, gameData)).toBe(1);
    // Falls through the evening and night, rises through the morning.
    let last = 0;
    for (let h = warmestHour + 1; h < coldestHour + 24; h++) {
      const c = coolingAt(h % 24, gameData);
      expect(c).toBeGreaterThan(last);
      last = c;
    }
    for (let h = coldestHour + 1; h <= warmestHour; h++) {
      expect(coolingAt(h, gameData)).toBeLessThan(coolingAt(h - 1, gameData));
    }
  });

  it('follows the season and the weather', () => {
    // Tick 0 is 07:00 on the first day of spring.
    const springMorning = temperatureAt(0, 'clear', gameData);
    const winterMorning = temperatureAt(3 * SEASON, 'clear', gameData);
    expect(winterMorning).toBeLessThan(springMorning - 10);
    expect(temperatureAt(0, 'coldSnap', gameData)).toBe(
      springMorning +
        gameData.weather.kinds.coldSnap.temperatureC -
        gameData.weather.kinds.clear.temperatureC,
    );
  });

  it('needs no heating on a summer night and plenty on a winter one', () => {
    const [spring, summer, , winter] = gameData.seasons;
    expect(nightFuel(summer!, 'clear', gameData)).toBe(0);
    expect(nightFuel(spring!, 'clear', gameData)).toBeGreaterThan(0);
    expect(nightFuel(winter!, 'clear', gameData)).toBeGreaterThan(15);
    expect(nightFuel(winter!, 'coldSnap', gameData)).toBeGreaterThan(
      nightFuel(winter!, 'clear', gameData),
    );
    expect(heatingFuelPerHour(gameData.economy.heating.comfortC + 5, gameData)).toBe(0);
  });
});

describe('weather', () => {
  it('changes in spells drawn from each season, the same way for the same seed', () => {
    const watch = (seed: string) => {
      const sim = newSim(gameData, seed);
      const seen: { tick: number; weather: WeatherId; season: string }[] = [];
      for (let t = 0; t < 4 * SEASON; t++) {
        sim.step();
        const delta = sim.takeDelta();
        for (const e of delta?.events ?? []) {
          if (e.type === 'weatherChanged') {
            expect(delta?.weather).toEqual({ kind: e.weather, since: e.tick });
            expect(e.weather).not.toBe(e.previous);
            const season = gameData.seasons[Math.floor(t / SEASON) % 4]!.id;
            seen.push({ tick: e.tick, weather: e.weather, season });
          }
        }
      }
      expect(sim.snapshot().weather.kind).toBe(seen.at(-1)?.weather);
      return seen;
    };
    const a = watch('spells');
    expect(watch('spells')).toEqual(a);
    expect(a.length).toBeGreaterThan(20);
    for (const { tick, weather, season } of a) {
      expect(tick % HOUR).toBe(0);
      expect(gameData.weather.seasons[season as 'spring'][weather]).toBeGreaterThan(0);
    }
    // Every season sees more than one kind of weather over its ten days.
    for (const season of SEASON_IDS) {
      expect(
        new Set(a.filter((w) => w.season === season).map((w) => w.weather)).size,
      ).toBeGreaterThan(1);
    }
    expect(a.map((w) => w.weather)).toContain('snow');
  });

  it('batters buildings in storms but never brings them down', () => {
    const sim = newSim(only('storm'));
    const camp = () => sim.buildings()[0]!;
    const full = camp().health;
    run(sim, 3 * HOUR);
    expect(camp().health).toBeLessThan(full);
    const data = sim.data;
    data.weather.kinds.storm.buildingWearPerHour = 0.1;
    run(sim, 20 * HOUR);
    expect(camp().health).toBeGreaterThanOrEqual(1);
  });

  it('slows work and walking', () => {
    const efficiency = (sim: Simulation) =>
      sim.survivors().reduce((sum, s) => sum + s.efficiency, 0);
    const clear = newSim(only('clear'));
    const blizzard = newSim(only('blizzard'));
    run(clear, HOUR);
    run(blizzard, HOUR);
    const ratio = efficiency(blizzard) / efficiency(clear);
    expect(ratio).toBeGreaterThan(gameData.weather.kinds.blizzard.workSpeed - 0.1);
    expect(ratio).toBeLessThan(gameData.weather.kinds.blizzard.workSpeed + 0.1);

    // Send everyone home at the same moment and time the walk.
    const walk = (sim: Simulation) => {
      const routes = sim
        .survivors()
        .flatMap((s) => (s.route ? [s.route.arrive - s.route.start] : []));
      return routes.reduce((a, b) => Math.max(a, b), 0);
    };
    const slow = only('clear');
    slow.weather.kinds.clear.walkSpeed = 0.5;
    const a = newSim(only('clear'));
    const b = newSim(slow);
    run(a, 1);
    run(b, 1);
    expect(walk(a)).toBeGreaterThan(0);
    expect(walk(b)).toBeGreaterThan(1.8 * walk(a));
  });

  it('freezes survivors without shelter in bitter cold, even by day', () => {
    const data = only('coldSnap');
    for (const season of data.seasons)
      (season as { baseTemperatureC: number }).baseTemperatureC = -20;
    data.difficulties.normal.startingResources = { food: 200, water: 100, fuel: 300 };
    data.buildings.camp.levels[0]!.housing = 0; // nobody has a bed to shelter in
    const total = (sim: Simulation) => sim.survivors().reduce((sum, s) => sum + s.health, 0);
    const sim = newSim(data);
    run(sim, 6 * HOUR); // 07:00 to 13:00, plenty of fuel
    expect(sim.economy().stock.fuel).toBeGreaterThan(0);
    // The same day with a hardier exposure threshold costs no health.
    const hardy = structuredClone(data);
    hardy.economy.heating.exposureC = -60;
    const control = newSim(hardy);
    run(control, 6 * HOUR);
    const lost = total(control) - total(sim);
    // At least one hour's cold damage for most of the eight.
    expect(lost).toBeGreaterThan(4 * gameData.survivors.needs.coldDamagePerHour * 1000);
  });
});
