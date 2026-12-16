import { gameData, SKILL_IDS, type BuildingId, type GameData } from '@frontier/game-data';
import { LOCAL_PLAYER_ID, type Command } from '@frontier/shared';
import { describe, expect, it } from 'vitest';
import type { SimEvent } from '../events.js';
import { Simulation } from '../simulation.js';
import { positionAt } from './routes.js';
import { skillLevel, type SurvivorView } from './survivors.js';

/** Ticks per game hour. Tick 0 is 07:00 on day 1. */
const HOUR = 3600 / gameData.timing.gameSecondsPerTick;
const DAY = 24 * HOUR;

const clone = (): GameData => structuredClone(gameData) as GameData;
const newSim = (
  data: GameData = gameData,
  seed = 'survivors',
  difficulty: 'easy' | 'normal' | 'hard' = 'normal',
) => new Simulation({ seed, difficulty, worldSize: 'small', data });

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

function place(sim: Simulation, type: BuildingId) {
  const { x: sx, z: sz } = sim.world.start;
  for (let r = 3; r < 60; r++) {
    for (let dz = -r; dz <= r; dz++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
        if (!sim.checkPlacement(type, sx + dx, sz + dz, 0).ok) continue;
        send(sim, { type: 'placeBuilding', building: type, x: sx + dx, z: sz + dz, rotation: 0 });
        const events = run(sim, 1);
        const rejected = events.find((e) => e.type === 'commandRejected');
        if (rejected) throw new Error(`placement rejected: ${JSON.stringify(rejected)}`);
        return sim.buildings().at(-1)!;
      }
    }
  }
  throw new Error(`no site for ${type}`);
}

/** Where a survivor is at the current tick, in tiles. */
const where = (sim: Simulation, s: SurvivorView) => {
  const at = s.route ? positionAt(s.route, sim.tick) : { x: s.x, z: s.z };
  return { x: at.x / 1000, z: at.z / 1000 };
};

const insideCamp = (sim: Simulation, s: SurvivorView) => {
  const camp = sim.buildings()[0]!;
  const { x, z } = where(sim, s);
  return x >= camp.x && x <= camp.x + 5 && z >= camp.z && z <= camp.z + 5;
};

describe('starting population', () => {
  it('follows the difficulty, with unique names and full attributes', () => {
    for (const [difficulty, count] of [
      ['easy', 10],
      ['normal', 8],
      ['hard', 6],
    ] as const) {
      const people = newSim(gameData, 'pop', difficulty).survivors();
      expect(people).toHaveLength(count);
      expect(new Set(people.map((s) => s.name)).size).toBe(count);
      for (const s of people) {
        expect(s.age).toBeGreaterThanOrEqual(gameData.survivors.age.min);
        expect(s.age).toBeLessThanOrEqual(gameData.survivors.age.max);
        for (const key of [
          'health',
          'hunger',
          'thirst',
          'energy',
          'happiness',
          'morale',
        ] as const) {
          expect(s[key]).toBeGreaterThanOrEqual(0);
          expect(s[key]).toBeLessThanOrEqual(100_000);
        }
        expect(Object.keys(s.experience).sort()).toEqual([...SKILL_IDS].sort());
        expect(s).toMatchObject({ profession: 'labourer', job: null, site: null, task: 'idle' });
        expect(insideCamp(newSim(gameData, 'pop', difficulty), s)).toBe(true);
      }
    }
  });

  it('is the same for the same seed and differs between seeds', () => {
    const names = (seed: string) =>
      newSim(gameData, seed)
        .survivors()
        .map((s) => s.name);
    expect(names('a')).toEqual(names('a'));
    expect(names('a')).not.toEqual(names('b'));
  });

  it('levels skills with practice', () => {
    expect(skillLevel(0, gameData)).toBe(1);
    expect(skillLevel(8, gameData)).toBe(2);
    expect(skillLevel(10_000, gameData)).toBe(gameData.survivors.skillLevels.length + 1);
  });
});

describe('daily routine', () => {
  it('waits at the camp by day, goes to bed at night and gets up in the morning', () => {
    const sim = newSim();
    run(sim, 2 * HOUR); // 09:00, nothing to do
    for (const s of sim.survivors()) {
      expect(s.task).toBe('idle');
      expect(insideCamp(sim, s)).toBe(true);
      expect(s.home).toBe(1); // eight beds in the camp
    }
    run(sim, 13 * HOUR); // 22:00
    expect(sim.survivors().every((s) => s.task === 'sleeping')).toBe(true);
    run(sim, 10 * HOUR); // 08:00 next day
    expect(sim.survivors().every((s) => s.task === 'idle')).toBe(true);
    // A night in bed restores more than a day of rest uses.
    expect(Math.min(...sim.survivors().map((s) => s.energy))).toBeGreaterThan(80_000);
  });

  it('walks builders to the site and workers to their job, where they practise', () => {
    const sim = newSim();
    const hut = place(sim, 'woodcutter');
    run(sim, 2);
    const builders = sim.survivors().filter((s) => s.site === hut.id);
    expect(builders).toHaveLength(2);
    expect(builders.every((s) => s.profession === 'builder' && s.task === 'walking')).toBe(true);
    expect(builders.every((s) => s.route !== null)).toBe(true);
    run(sim, 2 * HOUR);
    for (const s of sim.survivors().filter((o) => o.site === hut.id)) {
      expect(s.task).toBe('building');
      const { x, z } = where(sim, s);
      // Beside the footprint (2×2), not inside it.
      expect(x).toBeGreaterThan(hut.x - 1.5);
      expect(x).toBeLessThan(hut.x + 3.5);
      expect(z).toBeGreaterThan(hut.z - 1.5);
      expect(z).toBeLessThan(hut.z + 3.5);
    }
    run(sim, 6 * HOUR); // finished; woodcutters at the trees
    const workers = sim.survivors().filter((s) => s.job === hut.id);
    expect(workers).toHaveLength(2);
    const before = workers.map((s) => s.experience.woodcutting);
    run(sim, HOUR);
    const after = sim.survivors().filter((s) => s.job === hut.id);
    expect(after.every((s) => s.task === 'working' && s.profession === 'woodcutter')).toBe(true);
    after.forEach((s, i) => expect(s.experience.woodcutting).toBeGreaterThan(before[i]!));
    run(sim, 6 * HOUR); // 22:00: everyone home
    expect(sim.survivors().every((s) => s.task === 'sleeping' && insideCamp(sim, s))).toBe(true);
  });
});

describe('needs', () => {
  it('meals keep hunger and thirst in check while the stores last', () => {
    const sim = newSim();
    run(sim, 3 * DAY);
    for (const s of sim.survivors()) {
      expect(s.hunger).toBeLessThan(50_000);
      expect(s.thirst).toBeLessThan(50_000);
      expect(s.health).toBeGreaterThan(90_000);
    }
  });

  it('starving survivors lose health and die; their jobs and beds are freed', () => {
    const data = clone();
    data.difficulties.normal.startingResources = { wood: 40, food: 5, water: 6 };
    const sim = newSim(data);
    const events = run(sim, 4 * DAY);
    expect(events.some((e) => e.type === 'shortage' && e.need === 'water')).toBe(true);
    const deaths = events.filter((e) => e.type === 'survivorDied');
    expect(deaths.length).toBeGreaterThan(0);
    expect(deaths[0]).toMatchObject({ cause: 'dehydration' });
    expect(sim.economy().survivors).toBe(sim.survivors().length);
    expect(sim.survivors().length).toBe(8 - deaths.length);
    // Grief weighs on the living.
    for (const s of sim.survivors()) expect(s.morale).toBeLessThan(60_000);
  });

  it('newcomers arrive while there are spare beds and supplies, and walk to the camp', () => {
    const data = clone();
    data.difficulties.normal.startingSurvivors = 5;
    const sim = newSim(data);
    const events = run(sim, 5 * HOUR + 2); // just after noon, when arrivals come
    const arrived = events.find((e) => e.type === 'survivorsArrived');
    expect(arrived).toBeDefined();
    if (arrived?.type !== 'survivorsArrived') return;
    expect(arrived.names.length).toBeGreaterThanOrEqual(1);
    expect(arrived.names.length).toBeLessThanOrEqual(gameData.survivors.immigration.maxPerDay);
    const newcomer = sim.survivors().find((s) => s.id === arrived.survivors[0])!;
    expect(newcomer.task).toBe('walking');
    run(sim, 3 * HOUR);
    expect(
      insideCamp(
        sim,
        sim.survivors().find((s) => s.id === newcomer.id)!,
      ),
    ).toBe(true);
    expect(sim.economy().survivors).toBe(5 + arrived.names.length);
  });

  it('no newcomers come without a free bed', () => {
    const events = run(newSim(), 3 * DAY); // eight survivors, eight beds
    expect(events.some((e) => e.type === 'survivorsArrived')).toBe(false);
  });
});

describe('resource regrowth', () => {
  it('harvested berry bushes grow back overnight', () => {
    const data = clone();
    data.buildings.forager.levels[0]!.production = {
      type: 'gather',
      nodeKinds: ['berryBush'],
      radius: 10,
      perWorkerHour: 50,
    };
    const sim = newSim(data, 'berries');
    place(sim, 'forager');
    run(sim, 11 * HOUR); // to 18:00
    const harvested = sim.nodes();
    const ids = Object.keys(harvested).map(Number);
    expect(ids.length).toBeGreaterThan(0);
    run(sim, 7 * HOUR); // past midnight
    const after = sim.nodes();
    const grew = ids.filter((id) => after[id]! > harvested[id]!);
    expect(grew.length).toBeGreaterThan(0);
    for (const id of grew) {
      const node = sim.world.nodes[id]!;
      expect(after[id]).toBeLessThanOrEqual(node.amount * 1000);
    }
  });
});

describe('a hundred survivors', () => {
  it('organise themselves into every job within the tick budget', () => {
    const data = clone();
    data.difficulties.normal.startingSurvivors = 100;
    data.difficulties.normal.startingResources = {
      wood: 300,
      stone: 100,
      food: 300,
      water: 150,
      tools: 10,
    };
    data.buildings.camp.levels[0]!.housing = 100;
    data.economy.heating.fuels = ['fuel', 'wood'];
    const sim = new Simulation({
      seed: 'hundred',
      difficulty: 'normal',
      worldSize: 'medium',
      data,
    });
    for (const type of [
      'forager',
      'waterCollector',
      'woodcutter',
      'fishingHut',
      'shelter',
      'shelter',
      'stockpileYard',
    ] as const) {
      place(sim, type);
    }
    const times: number[] = [];
    let worst = 0;
    for (let i = 0; i < DAY; i++) {
      const t0 = performance.now();
      sim.step();
      const t = performance.now() - t0;
      times.push(t);
      worst = Math.max(worst, t);
      sim.takeDelta();
    }
    const people = sim.survivors();
    expect(people).toHaveLength(100);
    // Every job is filled (exhausted huts excepted) and the rest are idle, not lost.
    for (const b of sim.buildings()) {
      if (b.status === 'exhausted' || b.workerTarget === 0) continue;
      expect(b.workers).toBe(b.workerTarget);
      expect(b.status).not.toBe('unreachable');
    }
    const employed = people.filter((s) => s.job !== null).length;
    expect(sim.buildings().filter((b) => b.level > 0)).toHaveLength(8);
    expect(employed).toBeGreaterThanOrEqual(5);
    run(sim, 2 * HOUR); // 09:00 on day 2
    expect(sim.survivors().filter((s) => s.task === 'walking').length).toBeLessThan(10);
    const mean = times.reduce((a, b) => a + b, 0) / times.length;
    // Architecture budget: under 4 ms a tick on average at 200 survivors.
    expect(mean).toBeLessThan(4);
    expect(worst).toBeLessThan(100);
  });
});
