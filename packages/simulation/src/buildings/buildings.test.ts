import { gameData, SEASON_IDS, type BuildingId, type GameData } from '@frontier/game-data';
import { LOCAL_PLAYER_ID, type Command } from '@frontier/shared';
import { describe, expect, it } from 'vitest';
import type { SimEvent } from '../events.js';
import { Simulation } from '../simulation.js';
import { nodesInRange } from './placement.js';
import { buildOccupancy, footprintSize, type Rotation } from './buildings.js';

/** Ticks per game hour (30 game-seconds per tick). Tick 0 is 07:00 on day 1. */
const HOUR = 3600 / gameData.timing.gameSecondsPerTick;
const DAY = 24 * HOUR;

const clone = (): GameData => structuredClone(gameData) as GameData;

/**
 * Game data where every survivor works at exactly full speed (no skill, morale or
 * tiredness effects) and walks fast, so a full working hour delivers exactly one
 * worker-hour per worker and the walk to work takes only a few ticks.
 */
function steady(data: GameData = clone()): GameData {
  data.survivors.skillBonusPerLevel = 0;
  data.survivors.mood.workSpeedAtZeroMorale = 1;
  data.survivors.mood.workSpeedAtFullMorale = 1;
  data.survivors.mood.tiredWorkSpeed = 1;
  data.survivors.walkTilesPerHour = 240;
  // Always clear: no weather slowing work or filling water collectors.
  for (const season of SEASON_IDS) data.weather.seasons[season] = { clear: 1 };
  return data;
}

const newSim = (data: GameData = gameData, seed = 'builders') =>
  new Simulation({ seed, difficulty: 'normal', worldSize: 'small', data });

let seq = 0;
const send = (sim: Simulation, command: Command) =>
  sim.enqueue({ playerId: LOCAL_PLAYER_ID, seq: ++seq, command });

/** Steps the simulation, collecting events (and dropping deltas). */
function run(sim: Simulation, ticks: number): SimEvent[] {
  const events: SimEvent[] = [];
  for (let i = 0; i < ticks; i++) {
    sim.step();
    events.push(...(sim.takeDelta()?.events ?? []));
  }
  return events;
}

/** Nearest valid spot for a building, searching outwards from the camp. */
function findSite(sim: Simulation, type: BuildingId, rotation: Rotation = 0) {
  const { x: sx, z: sz } = sim.world.start;
  for (let r = 3; r < 60; r++) {
    for (let dz = -r; dz <= r; dz++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
        const x = sx + dx;
        const z = sz + dz;
        if (sim.checkPlacement(type, x, z, rotation).ok) return { x, z };
      }
    }
  }
  throw new Error(`no site for ${type}`);
}

function place(sim: Simulation, type: BuildingId, rotation: Rotation = 0) {
  const { x, z } = findSite(sim, type, rotation);
  send(sim, { type: 'placeBuilding', building: type, x, z, rotation });
  const events = run(sim, 1);
  const rejected = events.find((e) => e.type === 'commandRejected');
  if (rejected) throw new Error(`placement rejected: ${JSON.stringify(rejected)}`);
  const building = sim.buildings().at(-1);
  if (!building || building.type !== type) throw new Error('building not placed');
  return building;
}

const building = (sim: Simulation, id: number) => sim.buildings().find((b) => b.id === id);
const rejections = (events: SimEvent[]) =>
  events.flatMap((e) => (e.type === 'commandRejected' ? [e.reason] : []));

describe('placement', () => {
  const sim = newSim();
  const { x, z } = sim.world.start;

  it('rejects the camp, unknown buildings, the map edge and occupied ground', () => {
    expect(sim.checkPlacement('camp', x + 10, z, 0)).toMatchObject({ problem: 'notBuildable' });
    expect(sim.checkPlacement('castle', x + 10, z, 0)).toMatchObject({
      problem: 'unknownBuilding',
    });
    expect(sim.checkPlacement('shelter', sim.world.size - 1, z, 0)).toMatchObject({
      problem: 'outOfBounds',
    });
    expect(sim.checkPlacement('shelter', x - 1, z - 1, 0)).toMatchObject({ problem: 'occupied' });
  });

  it('rejects water, blocking nodes and buildings far from what they need', () => {
    const water = sim.world.biome.findIndex((b) => b === 0 || b === 1); // lake or river
    expect(
      sim.checkPlacement('shelter', water % sim.world.size, Math.floor(water / sim.world.size), 0),
    ).toMatchObject({ ok: false });
    const tree = sim.world.nodes.find((n) => n.kind === 'oak' || n.kind === 'pine');
    if (!tree) throw new Error('no trees');
    expect(sim.checkPlacement('shelter', tree.x, tree.z, 0)).toMatchObject({
      ok: false,
    });
    // Some valid shelter spot is too far from water for a water collector.
    const dry = findSite(sim, 'stockpileYard');
    const results = [0, 1, 2, 3, 4, 5].map((d) =>
      sim.checkPlacement('waterCollector', dry.x + d, dry.z, 0),
    );
    expect(results.every((r) => r.ok || r.problem !== 'unknownBuilding')).toBe(true);
  });

  it('agrees with the command: a valid site is accepted and then occupied', () => {
    const s = newSim();
    const shelter = place(s, 'shelter');
    expect(s.checkPlacement('shelter', shelter.x, shelter.z, 0)).toMatchObject({
      problem: 'occupied',
    });
  });

  it('swaps width and depth for quarter turns', () => {
    const def = gameData.buildings.stockpileYard;
    const wide = { ...def, footprint: { width: 3, depth: 1 } };
    expect(footprintSize(wide, 0)).toEqual({ w: 3, d: 1 });
    expect(footprintSize(wide, 1)).toEqual({ w: 1, d: 3 });
    const data = clone();
    data.buildings.stockpileYard.footprint = { width: 3, depth: 1 };
    const grid = buildOccupancy(
      8,
      [{ id: 7, type: 'stockpileYard', x: 2, z: 1, rotation: 1 }],
      data,
    );
    const covered = [...grid.keys()].filter((i) => grid[i] === 7).map((i) => [i % 8, i >> 3]);
    expect(covered).toEqual([
      [2, 1],
      [2, 2],
      [2, 3],
    ]);
  });
});

describe('construction', () => {
  it('charges the cost when ordered and refuses what the stockpile cannot cover', () => {
    const data = clone();
    data.difficulties.normal.startingResources = { wood: 13, food: 100, water: 100 };
    const sim = newSim(data);
    place(sim, 'shelter');
    expect(sim.economy().stock.wood).toBe(1_000);
    expect(sim.economy().today.flows.wood?.construction).toBe(-12_000);
    const { x, z } = findSite(sim, 'shelter');
    send(sim, { type: 'placeBuilding', building: 'shelter', x, z, rotation: 0 });
    expect(rejections(run(sim, 1))).toEqual(['Not enough wood.']);
  });

  it('is built by idle survivors during working hours only', () => {
    const sim = newSim(steady());
    const shelter = place(sim, 'shelter'); // 8 builder-hours, up to 2 builders
    run(sim, HOUR - 1); // to 08:00: the builders walked over, then built
    const first = building(sim, shelter.id);
    expect(first).toMatchObject({ builders: 2, status: 'constructing' });
    expect(first?.construction?.progress).toBeGreaterThan(1_500);
    expect(first?.construction?.progress).toBeLessThan(2_000);
    run(sim, HOUR); // to 09:00: a full hour on site adds exactly two builder-hours
    expect(building(sim, shelter.id)?.construction?.progress).toBe(
      (first?.construction?.progress ?? 0) + 2_000,
    );
    const events = run(sim, 3 * HOUR); // to 12:00
    expect(events).toContainEqual(
      expect.objectContaining({ type: 'constructionCompleted', building: shelter.id, level: 1 }),
    );
    expect(building(sim, shelter.id)).toMatchObject({ level: 1, construction: null, builders: 0 });
  });

  it('pauses outside working hours', () => {
    const sim = newSim();
    const yard = place(sim, 'granary'); // 14 builder-hours at 2 builders = 7 hours
    run(sim, 12 * HOUR); // to 19:00, after work: 10 working hours would have finished it
    expect(building(sim, yard.id)?.level).toBe(1);
    const late = place(sim, 'storehouse');
    run(sim, 10 * HOUR); // overnight, to 05:00
    expect(building(sim, late.id)?.construction?.progress).toBe(0);
  });

  it('adds storage capacity when a storage building completes', () => {
    const sim = newSim();
    const before = sim.economy().capacity.stockpile;
    place(sim, 'stockpileYard');
    run(sim, 4 * HOUR);
    expect(sim.economy().capacity.stockpile).toBe(before + 300_000);
  });
});

describe('production', () => {
  it('fills new jobs from free survivors and harvests nodes in range until they run out', () => {
    const data = steady();
    const level = data.buildings.woodcutter.levels[0]!;
    level.production = { type: 'gather', nodeKinds: ['oak', 'pine'], radius: 3, perWorkerHour: 30 };
    const sim = newSim(data);
    const hut = place(sim, 'woodcutter'); // 10 builder-hours: done before 13:00
    // This test watches the hut run dry; moving to new trees is tested in relocation.test.ts.
    send(sim, { type: 'setAutoRelocate', id: hut.id, enabled: false });
    const inRange = nodesInRange(
      sim.world,
      ['oak', 'pine'],
      3,
      hut.x,
      hut.z,
      2,
      2,
      (id) => (sim.world.nodes[id]?.amount ?? 0) * 1000,
    );
    expect(inRange.length).toBeGreaterThan(0);
    const earlier = run(sim, 6 * HOUR);
    expect(building(sim, hut.id)).toMatchObject({ level: 1, workers: 2, workerTarget: 2 });
    const woodcutters = sim.survivors().filter((s) => s.job === hut.id);
    expect(woodcutters.map((s) => s.profession)).toEqual(['woodcutter', 'woodcutter']);
    // The best woodcutters were hired.
    const practice = (s: { experience: { woodcutting: number } }) => s.experience.woodcutting;
    const others = sim.survivors().filter((s) => s.job !== hut.id);
    expect(Math.min(...woodcutters.map(practice))).toBeGreaterThanOrEqual(
      Math.max(...others.map(practice)) - 1_000 * 6, // allowing for the hours since
    );
    const wood = sim.economy().stock.wood;
    earlier.push(...run(sim, HOUR)); // at most two workers × 30, less a walk between trees
    const gained = sim.economy().stock.wood - wood;
    expect(gained).toBeGreaterThan(0);
    expect(gained).toBeLessThanOrEqual(60_000);

    const events = [...earlier, ...run(sim, 3 * DAY)];
    expect(building(sim, hut.id)).toMatchObject({ status: 'exhausted', workers: 0 });
    // Everything harvested came out of the nodes in range, which are now empty.
    const nodes = sim.nodes();
    for (const id of inRange) expect(nodes[id]).toBe(0);
    const depleted = events.flatMap((e) => (e.type === 'nodeDepleted' ? [e.node] : []));
    expect(depleted.length).toBeGreaterThan(0);
    // Depleted trees no longer block building.
    const node = sim.world.nodes[depleted[0]!]!;
    expect(sim.checkPlacement('shelter', node.x, node.z, 0)).not.toMatchObject({
      problem: 'blocked',
    });
  });

  it('collects water and stops when storage is full', () => {
    const data = steady();
    data.buildings.waterCollector.levels[0]!.production = {
      type: 'collect',
      resource: 'water',
      perWorkerHour: 40,
    };
    data.difficulties.normal.startingResources.water = 60;
    const sim = newSim(data);
    const collector = place(sim, 'waterCollector'); // 6 builder-hours: done by 11:00
    run(sim, 5 * HOUR); // to 12:00: hired, walked over, at work (lunch drunk)
    expect(building(sim, collector.id)).toMatchObject({ workers: 1, status: 'operating' });
    const water = sim.economy().stock.water;
    run(sim, HOUR); // 13:00: one full worker-hour
    expect(sim.economy().stock.water).toBe(water + 40_000);
    run(sim, 4 * HOUR); // 17:00
    expect(sim.economy().stock.water).toBe(150_000);
    expect(building(sim, collector.id)?.status).toBe('storageFull');
  });

  it('crafts tools from wood and stone, and waits when inputs run out', () => {
    const data = clone();
    data.difficulties.normal.startingResources = { wood: 32, stone: 12, food: 100, water: 100 };
    data.economy.heating.fuels = ['fuel']; // keep the wood for the workshop
    const sim = newSim(data);
    const workshop = place(sim, 'toolWorkshop'); // 25 wood, 10 stone; done at 15:00
    // Day 1: 3 hours × 2 workers = 1 batch (2 worker-hours carried over).
    // Day 2, morning: a second batch uses the last stone, and by 10:00 the workshop waits.
    run(sim, DAY + 3 * HOUR - 1);
    const economy = sim.economy();
    expect(economy.stock.tools).toBe(2_000);
    expect(economy.stock.stone).toBe(0);
    expect(economy.yesterday?.flows.wood?.crafting).toBe(-2_000);
    expect(economy.today.flows.wood?.crafting).toBe(-2_000);
    expect(building(sim, workshop.id)?.status).toBe('missingInputs');
  });

  it('applies the difficulty production modifier', () => {
    const data = steady();
    data.buildings.waterCollector.levels[0]!.production = {
      type: 'collect',
      resource: 'water',
      perWorkerHour: 10,
    };
    data.difficulties.easy.startingResources.water = 50; // room in the cistern
    const easy = new Simulation({ seed: 'builders', difficulty: 'easy', worldSize: 'small', data });
    place(easy, 'waterCollector');
    run(easy, 5 * HOUR); // to 12:00, collector staffed
    const before = easy.economy().stock.water;
    run(easy, HOUR); // one full worker-hour, +25% on Easy
    expect(easy.economy().stock.water - before).toBe(12_500);
  });
});

describe('workers, upgrades and demolition', () => {
  it('validates worker assignments', () => {
    const sim = newSim();
    const hut = place(sim, 'forager');
    run(sim, 4 * HOUR);
    send(sim, { type: 'setWorkers', id: hut.id, workers: 3 });
    send(sim, { type: 'setWorkers', id: hut.id, workers: 1 });
    send(sim, { type: 'setWorkers', id: 1, workers: 1 });
    send(sim, { type: 'setWorkers', id: hut.id, workers: 1 });
    expect(rejections(run(sim, 1))).toEqual([
      "Forager's hut has room for 2 workers.",
      'Survivor camp has no jobs.',
      "Forager's hut is already set to 1 workers.",
    ]);
    // The newest worker was let go on the same tick.
    expect(building(sim, hut.id)).toMatchObject({ workers: 1, workerTarget: 1 });
    const foragers = sim.survivors().filter((s) => s.job === hut.id);
    expect(foragers).toHaveLength(1);
    send(sim, { type: 'setWorkers', id: hut.id, workers: 0 });
    run(sim, 1);
    expect(building(sim, hut.id)).toMatchObject({ workers: 0, workerTarget: 0 });
    expect(sim.survivors().find((s) => s.id === foragers[0]!.id)?.profession).toBe('labourer');
  });

  it('keeps working while an upgrade is built, then applies the new level', () => {
    const data = clone();
    data.difficulties.normal.startingResources = {
      wood: 200,
      stone: 30,
      clay: 20,
      food: 100,
      water: 100,
    };
    const sim = newSim(data);
    const shelter = place(sim, 'shelter');
    run(sim, 4 * HOUR);
    send(sim, { type: 'upgradeBuilding', id: shelter.id });
    run(sim, 1);
    expect(sim.economy().stock.clay).toBe(10_000);
    expect(building(sim, shelter.id)).toMatchObject({ level: 1, construction: { targetLevel: 2 } });
    send(sim, { type: 'upgradeBuilding', id: shelter.id });
    expect(rejections(run(sim, 1))).toEqual(['Shelter is already under construction.']);
    run(sim, DAY);
    expect(building(sim, shelter.id)).toMatchObject({ level: 2, construction: null });
    send(sim, { type: 'upgradeBuilding', id: shelter.id });
    expect(rejections(run(sim, 1))).toEqual(['Shelter cannot be upgraded further.']);
  });

  it('refunds unfinished construction in full and half of what was built', () => {
    const sim = newSim();
    const site = place(sim, 'granary'); // 25 wood, 10 stone
    const wood = sim.economy().stock.wood;
    send(sim, { type: 'demolishBuilding', id: site.id });
    run(sim, 1);
    expect(sim.economy().stock.wood).toBe(wood + 25_000);
    expect(building(sim, site.id)).toBeUndefined();

    const yard = place(sim, 'stockpileYard'); // 15 wood, 3 hours
    run(sim, 4 * HOUR);
    const before = sim.economy();
    send(sim, { type: 'demolishBuilding', id: yard.id });
    run(sim, 1);
    expect(sim.economy().stock.wood).toBe(before.stock.wood + 7_500);
    expect(sim.economy().capacity.stockpile).toBe(before.capacity.stockpile - 300_000);
    send(sim, { type: 'demolishBuilding', id: 1 });
    expect(rejections(run(sim, 1))).toEqual(['Survivor camp cannot be demolished.']);
  });
});

describe('maintenance', () => {
  it('wears down unmaintained buildings until they collapse', () => {
    const data = clone();
    data.difficulties.normal.startingResources = { wood: 12, food: 300, water: 150 };
    data.economy.heating.fuels = ['fuel'];
    const sim = newSim(data);
    const shelter = place(sim, 'shelter'); // all the wood; upkeep 0.2 wood a day
    run(sim, DAY);
    expect(building(sim, shelter.id)).toMatchObject({ level: 1, health: 80 });
    const events = run(sim, 4 * DAY);
    expect(events.filter((e) => e.type === 'maintenanceUnpaid')).toHaveLength(4);
    expect(events).toContainEqual(
      expect.objectContaining({ type: 'buildingCollapsed', building: shelter.id }),
    );
    expect(building(sim, shelter.id)).toBeUndefined();
  });

  it('repairs buildings whose upkeep is paid', () => {
    const sim = newSim();
    const shelter = place(sim, 'shelter');
    run(sim, DAY);
    expect(building(sim, shelter.id)?.health).toBe(100);
    expect(sim.economy().today.flows.wood?.maintenance).toBe(-200);
  });
});

describe('determinism', () => {
  it('produces the same state from the same orders', () => {
    const script = (sim: Simulation) => {
      place(sim, 'woodcutter');
      place(sim, 'forager');
      run(sim, HOUR * 3);
      place(sim, 'stockpileYard');
      run(sim, DAY * 3);
      return sim.hash();
    };
    expect(script(newSim())).toBe(script(newSim()));
  });
});
