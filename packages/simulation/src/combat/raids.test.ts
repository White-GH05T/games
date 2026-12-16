import { gameData, type GameData } from '@frontier/game-data';
import { describe, expect, it } from 'vitest';
import type { SimEvent } from '../events.js';
import { migrateSave, type SaveGame } from '../save.js';
import { Simulation } from '../simulation.js';
import { buildNavGrid, Pathfinder, terrainCosts } from '../survivors/navigation.js';
import type { Raid } from './raids.js';

const HOUR = 3600 / gameData.timing.gameSecondsPerTick;
const DAY = 24 * HOUR;

type Mutable<T> = { -readonly [K in keyof T]: Mutable<T[K]> };

/** Game data without wolves, illness or accidents, and with raids allowed from day 1. */
function rules(change: (data: Mutable<GameData>) => void = () => {}): GameData {
  const data = JSON.parse(JSON.stringify(gameData)) as Mutable<GameData>;
  data.wildlife.wolves.chancePerHour = 0;
  for (const disease of Object.values(data.diseases)) disease.chancePerDay = 0;
  data.health.injuries.chancePerWorkHour = {};
  data.combat.raids.firstDay = 1;
  data.combat.raids.minSurvivors = 1;
  data.combat.raids.range = 300;
  // No band sets out by itself unless a test asks for it.
  data.combat.raids.chancePerDay = 0;
  change(data);
  return data as GameData;
}

function run(
  sim: Simulation,
  ticks: number,
  stop: (events: SimEvent[]) => boolean = () => false,
): SimEvent[] {
  const events: SimEvent[] = [];
  for (let i = 0; i < ticks; i++) {
    sim.step();
    events.push(...(sim.takeDelta()?.events ?? []));
    if (stop(events)) break;
  }
  return events;
}

const of = <T extends SimEvent['type']>(events: SimEvent[], type: T) =>
  events.filter((e): e is Extract<SimEvent, { type: T }> => e.type === type);

const SEED = 'raids';

const newSim = (data: GameData) =>
  new Simulation({ seed: SEED, difficulty: 'normal', worldSize: 'small', data });

function rewrite(sim: Simulation, change: (save: Mutable<SaveGame>) => void): Simulation {
  const save = sim.save() as Mutable<SaveGame>;
  change(save);
  return Simulation.load(save as SaveGame, { data: sim.data });
}

/** A walkable tile `distance` tiles from the camp from which the camp can be reached. */
function approach(sim: Simulation, distance: number): { x: number; z: number } {
  const { start, size } = sim.world;
  const grid = buildNavGrid(sim.world, sim.data, terrainCosts(sim.world, sim.data), [], 'terrain');
  const pathfinder = new Pathfinder();
  for (let a = 0; a < 32; a++) {
    const x = Math.round(start.x + Math.cos((a / 32) * Math.PI * 2) * distance);
    const z = Math.round(start.z + Math.sin((a / 32) * Math.PI * 2) * distance);
    if (x < 0 || z < 0 || x >= size || z >= size) continue;
    const found = pathfinder.find(
      grid,
      z * size + x,
      { x0: start.x, z0: start.z, x1: start.x + 1, z1: start.z + 1 },
      100_000,
    );
    if (found.path) return { x, z };
  }
  throw new Error('no way to the camp');
}

/** Puts a band of `size` raiders `distance` tiles from the camp, marching on it. */
function withRaid(sim: Simulation, size: number, distance = 30): Simulation {
  const spot = approach(sim, distance);
  const camp = sim.world.pois.find((p) => p.kind === 'banditCamp')!;
  return rewrite(sim, (save) => {
    const raid: Raid = {
      id: save.state.combat.nextId++,
      camp: camp.id,
      size,
      health: size * sim.data.combat.raids.raider.health,
      x: spot.x * 1000 + 500,
      z: spot.z * 1000 + 500,
      route: null,
      stage: 'approaching',
      since: save.state.tick,
      rally: null,
      loot: {},
    };
    save.state.combat.raids.push(raid as Mutable<Raid>);
    save.state.combat.revision++;
  });
}

const ended = (e: SimEvent[]) => of(e, 'raidEnded').length > 0;

describe('raids', () => {
  it('set out from bandit camps once the settlement is worth robbing', () => {
    const eager = rules((d) => {
      d.combat.raids.chancePerDay = 1;
      d.combat.raids.nightFactor = 10;
    });
    const sim = newSim(eager);
    run(sim, 3 * DAY, () => sim.raids().length > 0);
    expect(sim.raids()).toHaveLength(1);
    expect(sim.raids()[0]).toMatchObject({ stage: 'approaching' });

    // Too few people: nothing worth taking.
    const poor = newSim(
      rules((d) => {
        d.combat.raids.chancePerDay = 1;
        d.combat.raids.nightFactor = 10;
        d.combat.raids.minSurvivors = 100;
      }),
    );
    run(poor, 3 * DAY);
    expect(poor.raids()).toEqual([]);
  });

  it('are seen coming, met by the defenders and beaten off', () => {
    const sim = withRaid(newSim(rules()), 4);
    const stock = sim.snapshot().economy.stock;
    let defending = 0;
    const events = run(sim, 6 * HOUR, (e) => {
      defending = Math.max(defending, sim.survivors().filter((s) => s.task === 'defending').length);
      return ended(e);
    });
    const [sighted] = of(events, 'raidersSighted');
    expect(sighted).toMatchObject({ size: 4 });
    expect(defending).toBeGreaterThan(3);
    const [end] = of(events, 'raidEnded');
    expect(end).toMatchObject({ outcome: 'repelled', goods: {} });
    expect(end!.fallen).toBeGreaterThanOrEqual(2);
    // Nothing was taken.
    for (const id of sim.data.combat.raids.loot) {
      expect(sim.snapshot().economy.stock[id]).toBeLessThanOrEqual(stock[id]);
    }
    expect(of(run(sim, 1), 'raidEnded')).toEqual([]);
    // Once they run, everyone goes back to their day.
    run(sim, HOUR);
    expect(sim.survivors().filter((s) => s.task === 'defending')).toEqual([]);
  });

  it('loot the stores when no one stands in their way', () => {
    let sim = withRaid(newSim(rules()), 3);
    // Everyone is too weak to fight.
    sim = rewrite(sim, (save) => {
      for (const s of save.state.survivors.list) s.health = 30_000;
    });
    const before = sim.snapshot().economy.stock;
    const events = run(sim, 6 * HOUR, ended);
    const [end] = of(events, 'raidEnded');
    expect(end?.outcome).toBe('looted');
    const carried = Object.values(end!.goods).reduce((a, b) => a + (b ?? 0), 0);
    expect(carried).toBe(3 * sim.data.combat.raids.carry * 1000);
    // The first thing they prize that the stores hold went first.
    const first = sim.data.combat.raids.loot.find((id) => before[id] > 0)!;
    expect(end!.goods[first]).toBeGreaterThan(0);
    expect(sim.snapshot().economy.stock[first]).toBeLessThan(before[first]);
    expect(of(events, 'raidersSighted')).toHaveLength(1);
  });

  it('wound and kill those who stand against a band too strong for them', () => {
    let sim = withRaid(
      newSim(
        rules((d) => {
          d.combat.raids.raider = { health: 500, hitChance: 1, harm: { min: 35, max: 35 } };
        }),
      ),
      6,
    );
    // Only two are fit to fight.
    sim = rewrite(sim, (save) => {
      for (const s of save.state.survivors.list.slice(2)) s.health = 30_000;
    });
    const fighters = sim
      .survivors()
      .slice(0, 2)
      .map((s) => s.id);
    const events = run(sim, 6 * HOUR, ended);
    const deaths = of(events, 'survivorDied').filter((e) => e.cause === 'raiders');
    const wounded = sim
      .survivors()
      .filter((s) => fighters.includes(s.id) && s.condition?.kind === 'injury');
    expect(deaths.length + wounded.length).toBe(2);
    // With no one left to stop them, they loot.
    expect(of(events, 'raidEnded')[0]?.outcome).toBe('looted');
  });

  it('give up a march that takes too long', () => {
    const sim = withRaid(newSim(rules((d) => (d.combat.raids.giveUpHours = 0.1))), 3, 60);
    const [end] = of(run(sim, 2 * HOUR, ended), 'raidEnded');
    expect(end).toMatchObject({ outcome: 'gaveUp', fallen: 0 });
  });

  it('carry on the same after saving mid-raid', () => {
    const sim = withRaid(newSim(rules()), 4);
    run(sim, HOUR);
    const copy = Simulation.load(sim.save(), { data: sim.data });
    expect(copy.hash()).toBe(sim.hash());
    run(sim, 2 * HOUR);
    run(copy, 2 * HOUR);
    expect(copy.hash()).toBe(sim.hash());
  });

  it('migrates version 8 saves: no band out, every camp rested', () => {
    const sim = newSim(rules());
    run(sim, 10);
    const save = sim.save() as Mutable<SaveGame>;
    const old = save as unknown as { saveVersion: number; state: Record<string, unknown> };
    old.saveVersion = 8;
    delete old.state.combat;
    const upgraded = migrateSave(save, sim.data);
    expect(upgraded.state.combat).toEqual({ raids: [], nextId: 1, revision: 0, rested: {} });
    expect(Simulation.load(upgraded, { data: sim.data }).hash()).toBe(sim.hash());
  });
});
