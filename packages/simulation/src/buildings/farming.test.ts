import { gameData, SEASON_IDS, type BuildingId, type GameData } from '@frontier/game-data';
import { LOCAL_PLAYER_ID, type Command } from '@frontier/shared';
import { describe, expect, it } from 'vitest';
import type { SimEvent } from '../events.js';
import { Simulation } from '../simulation.js';
import { fertilityYield } from './farming.js';

const HOUR = 3600 / gameData.timing.gameSecondsPerTick;
const DAY = 24 * HOUR;

const clone = (): GameData => structuredClone(gameData) as GameData;

/** Clear weather, quick walking, no skill or morale effects, plenty of everything. */
function steady(data: GameData = clone()): GameData {
  data.survivors.skillBonusPerLevel = 0;
  data.survivors.mood.workSpeedAtZeroMorale = 1;
  data.survivors.mood.workSpeedAtFullMorale = 1;
  data.survivors.mood.tiredWorkSpeed = 1;
  data.survivors.walkTilesPerHour = 240;
  for (const season of SEASON_IDS) data.weather.seasons[season] = { clear: 1 };
  data.difficulties.normal.startingResources = {
    wood: 200,
    stone: 60,
    tools: 10,
    food: 200,
    water: 150,
    fuel: 50,
  };
  return data;
}

const newSim = (data: GameData, seed = 'farming') =>
  new Simulation({ seed, difficulty: 'normal', worldSize: 'small', data });

let seq = 0;
const send = (sim: Simulation, command: Command) =>
  sim.enqueue({ playerId: LOCAL_PLAYER_ID, seq: ++seq, command });

function run(sim: Simulation, ticks: number): SimEvent[] {
  const events: SimEvent[] = [];
  for (let i = 0; i < ticks; i++) {
    sim.step();
    events.push(...(sim.takeDelta()?.events ?? []));
  }
  return events;
}

/** Places a building at the nearest valid spot to the camp; returns it. */
function place(sim: Simulation, type: BuildingId, accept = (_x: number, _z: number) => true) {
  const { x: sx, z: sz } = sim.world.start;
  for (let r = 3; r < 60; r++) {
    for (let dz = -r; dz <= r; dz++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
        const x = sx + dx;
        const z = sz + dz;
        if (!sim.checkPlacement(type, x, z, 0).ok || !accept(x, z)) continue;
        send(sim, { type: 'placeBuilding', building: type, x, z, rotation: 0 });
        const rejected = run(sim, 1).find((e) => e.type === 'commandRejected');
        if (rejected) throw new Error(`placement rejected: ${JSON.stringify(rejected)}`);
        return sim.buildings().at(-1)!;
      }
    }
  }
  throw new Error(`no site for ${type}`);
}

const building = (sim: Simulation, id: number) => sim.buildings().find((b) => b.id === id)!;

/** Runs until a condition holds, failing after `limit` ticks. */
function until(sim: Simulation, limit: number, done: () => boolean): SimEvent[] {
  const events: SimEvent[] = [];
  for (let t = 0; t < limit && !done(); t++) events.push(...run(sim, 1));
  expect(done()).toBe(true);
  return events;
}

describe('fields', () => {
  it('need fertile soil', () => {
    const sim = newSim(steady());
    const { world } = sim;
    const fertility = (x: number, z: number) => world.fertility[z * world.size + x] as number;
    // Find a buildable spot where the soil is poor.
    let poor: { x: number; z: number } | null = null;
    for (let z = 0; z < world.size - 4 && !poor; z++) {
      for (let x = 0; x < world.size - 4 && !poor; x++) {
        let sum = 0;
        for (let dz = 0; dz < 4; dz++)
          for (let dx = 0; dx < 4; dx++) sum += fertility(x + dx, z + dz);
        // Shelters (2×2) fit in all four quarters: the ground is buildable and explored.
        const fits = [0, 2].every((dz) =>
          [0, 2].every((dx) => sim.checkPlacement('shelter', x + dx, z + dz, 0).ok),
        );
        if (sum / 16 < gameData.farming.minFertility && fits) {
          poor = { x, z };
        }
      }
    }
    expect(poor).not.toBeNull();
    expect(sim.checkPlacement('field', poor!.x, poor!.z, 0)).toMatchObject({
      ok: false,
      problem: 'poorSoil',
    });
  });

  it('are planted, grow, ripen and are harvested into the granary', () => {
    const sim = newSim(steady());
    const field = place(sim, 'field');
    const events = until(sim, 2 * DAY, () => building(sim, field.id).farm?.stage === 'growing');
    expect(events.some((e) => e.type === 'constructionCompleted')).toBe(true);
    const farm = building(sim, field.id).farm!;
    expect(farm.crop).toBe('wheat');
    expect(farm.fertility).toBeGreaterThanOrEqual(gameData.farming.minFertility);
    expect(building(sim, field.id).status).toBe('growing');

    const grain = sim.economy().stock.grain;
    until(sim, 20 * DAY, () => building(sim, field.id).farm?.stage === 'ripe');
    const ripe = building(sim, field.id).farm!;
    const expected =
      gameData.crops.wheat.yieldPerTile * 16 * fertilityYield(ripe.fertility, gameData);
    expect(ripe.yieldLeft).toBeGreaterThan(expected * 0.95);
    expect(ripe.yieldLeft).toBeLessThanOrEqual(expected + 1);

    const harvest = until(sim, 3 * DAY, () => building(sim, field.id).farm?.stage !== 'ripe');
    expect(harvest.some((e) => e.type === 'harvestCompleted' && e.building === field.id)).toBe(
      true,
    );
    // Grain came in (a little may have gone to meals or spoiled meanwhile).
    expect(sim.economy().stock.grain - grain).toBeGreaterThan(expected * 0.7 * 1000);
    expect(sim.economy().today.flows.grain?.production ?? 0).toBeGreaterThan(0);
  });

  it('grow faster when irrigated and tended', () => {
    const grow = (data: GameData, workers: number) => {
      const sim = newSim(data);
      const field = place(sim, 'field');
      until(sim, 2 * DAY, () => building(sim, field.id).farm?.stage === 'growing');
      if (workers === 0) {
        send(sim, { type: 'setWorkers', id: field.id, workers: 0 });
      }
      run(sim, 2 * DAY);
      return building(sim, field.id).farm!.progress;
    };
    const tended = grow(steady(), 2);
    const untended = grow(steady(), 0);
    expect(tended).toBeGreaterThan(untended * 1.15);

    const dry = steady();
    dry.buildings.field.levels[0]!.production = {
      type: 'farm',
      irrigationRadius: 0,
      irrigatedGrowth: 1.25,
      tendedGrowth: 0,
    };
    const wet = structuredClone(dry);
    (wet.buildings.field.levels[0]!.production as { irrigationRadius: number }).irrigationRadius =
      20;
    expect(grow(wet, 0)).toBeGreaterThan(grow(dry, 0) * 1.2);
  });

  it('lose a crop to frost', () => {
    const data = steady();
    data.crops.wheat.frostKillC = 20; // a spring morning is frost to this wheat
    const sim = newSim(data);
    const field = place(sim, 'field');
    const events = until(sim, 2 * DAY, () => building(sim, field.id).farm?.stage === 'growing');
    const more = run(sim, 2 * HOUR);
    const failed = [...events, ...more].find((e) => e.type === 'cropFailed');
    expect(failed).toMatchObject({ building: field.id, crop: 'wheat' });
    expect(building(sim, field.id).farm!.stage).not.toBe('growing');
  });

  it('change crop only between crops', () => {
    const sim = newSim(steady());
    const field = place(sim, 'field');
    until(sim, 2 * DAY, () => building(sim, field.id).farm?.stage === 'planting');
    send(sim, { type: 'setCrop', id: field.id, crop: 'vegetables' });
    run(sim, 1);
    expect(building(sim, field.id).farm!.crop).toBe('vegetables');
    until(sim, 2 * DAY, () => building(sim, field.id).farm?.stage === 'growing');
    send(sim, { type: 'setCrop', id: field.id, crop: 'wheat' });
    const rejected = run(sim, 1).find((e) => e.type === 'commandRejected');
    expect(rejected).toMatchObject({ reason: 'Wait until the vegetables is harvested.' });
  });
});

describe('livestock', () => {
  it('breed when fed and cared for, and the surplus is slaughtered for meat', () => {
    const data = steady();
    // Quick breeders, so the flock fills the pen while the stores last.
    (
      data.buildings.pen.levels[0]!.production as { birthsPerAnimalPerDay: number }
    ).birthsPerAnimalPerDay = 0.4;
    const sim = newSim(data);
    const pen = place(sim, 'pen');
    until(sim, 2 * DAY, () => building(sim, pen.id).herd !== undefined);
    expect(building(sim, pen.id).herd!.animals).toBe(2);
    const capacity = (gameData.buildings.pen.levels[0]!.production as { capacity: number })
      .capacity;
    until(sim, 12 * DAY, () => (sim.economy().today.flows.meat?.production ?? 0) > 0);
    expect(building(sim, pen.id).herd!.animals).toBe(capacity);
    expect(sim.economy().today.flows.food?.livestock ?? 0).toBeLessThan(0);
    expect(sim.economy().stock.clothing).toBeGreaterThan(
      gameData.difficulties.normal.startingResources.clothing ?? 0,
    );
  });

  it('dwindle when there is nothing to eat', () => {
    const data = steady();
    const pen = data.buildings.pen.levels[0]!.production as { feeds: string[] };
    pen.feeds = ['meat']; // there is no meat
    const sim = newSim(data);
    const placed = place(sim, 'pen');
    until(sim, 2 * DAY, () => building(sim, placed.id).herd !== undefined);
    until(sim, 4 * DAY, () => building(sim, placed.id).herd!.animals === 0);
    run(sim, 12 * HOUR);
    expect(building(sim, placed.id).status).toBe('empty');
  });
});
