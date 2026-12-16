import { gameData, type GameData } from '@frontier/game-data';
import { LOCAL_PLAYER_ID, type Command } from '@frontier/shared';
import { describe, expect, it } from 'vitest';
import type { SimEvent } from '../events.js';
import { migrateSave, type SaveGame } from '../save.js';
import { Simulation } from '../simulation.js';
import { buildNavGrid, Pathfinder, terrainCosts } from '../survivors/navigation.js';
import type { PointOfInterest } from '../world/world.js';

const HOUR = 3600 / gameData.timing.gameSecondsPerTick;
const DAY = 24 * HOUR;

type Mutable<T> = { -readonly [K in keyof T]: Mutable<T[K]> };

/**
 * Game data without wolves, illness or accidents; `finding` keeps only that finding, and
 * searches take `hours` of work.
 */
function rules(finding?: string, hours = 4, injury = 0): GameData {
  const data = JSON.parse(JSON.stringify(gameData)) as Mutable<GameData>;
  data.wildlife.wolves.chancePerHour = 0;
  for (const disease of Object.values(data.diseases)) disease.chancePerDay = 0;
  data.health.injuries.chancePerWorkHour = {};
  const ruins = data.sites.ruins!;
  ruins.searchHours = hours;
  ruins.injuryChancePerHour = injury;
  if (finding) for (const f of ruins.findings) f.weight = f.id === finding ? 1 : 0;
  return data as GameData;
}

let seq = 0;
const send = (sim: Simulation, command: Command) =>
  sim.enqueue({ playerId: LOCAL_PLAYER_ID, seq: ++seq, command });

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

const rejections = (events: SimEvent[]) =>
  events.flatMap((e) => (e.type === 'commandRejected' ? [e.reason] : []));

const SEED = 'ruins';

/** A game with the whole map explored (as if scouted), so ruins can be sent to. */
function explored(data: GameData): Simulation {
  const fresh = new Simulation({ seed: SEED, difficulty: 'easy', worldSize: 'small', data });
  const save = fresh.save() as Mutable<SaveGame>;
  save.state.exploration.words = save.state.exploration.words.map(() => -1);
  return Simulation.load(save, { data });
}

/** The nearest ruin survivors can walk to. */
function reachableRuin(sim: Simulation): PointOfInterest {
  const { start, size } = sim.world;
  const grid = buildNavGrid(sim.world, sim.data, terrainCosts(sim.world, sim.data), [], 'terrain');
  const pathfinder = new Pathfinder();
  const ruins = sim.world.pois
    .filter((p) => p.kind === 'ruins')
    .sort(
      (a, b) => Math.hypot(a.x - start.x, a.z - start.z) - Math.hypot(b.x - start.x, b.z - start.z),
    );
  const ruin = ruins.find(
    (p) =>
      pathfinder.find(
        grid,
        start.z * size + start.x,
        { x0: p.x - 1, z0: p.z - 1, x1: p.x + 1, z1: p.z + 1 },
        100_000,
      ).path !== null,
  );
  if (!ruin) throw new Error('no reachable ruin');
  return ruin;
}

const people = (sim: Simulation, n: number) =>
  sim
    .snapshot()
    .survivors.slice(0, n)
    .map((s) => s.id);

/** Sends people to search the ruin and runs until it has been searched through. */
function search(sim: Simulation, poi: number, n = 2) {
  for (const survivor of people(sim, n)) send(sim, { type: 'searchSite', survivor, poi });
  return run(sim, 4 * DAY, (ev) => of(ev, 'siteSearched').length > 0);
}

describe('searching sites', () => {
  it('only sends people to ruins that have been found', () => {
    const data = rules();
    const sim = new Simulation({ seed: SEED, difficulty: 'easy', worldSize: 'small', data });
    const [a] = people(sim, 1) as [number];
    const ruin = sim.world.pois.find((p) => p.kind === 'ruins')!;
    const den = sim.world.pois.find((p) => p.kind === 'wolfDen')!;
    send(sim, { type: 'searchSite', survivor: a, poi: ruin.id });
    send(sim, { type: 'searchSite', survivor: a, poi: den.id });
    send(sim, { type: 'searchSite', survivor: a, poi: 9999 });
    expect(rejections(run(sim, 1))).toEqual([
      'No one has found that place yet.',
      'A wolf den cannot be searched.',
      'There is nothing there to search.',
    ]);
  });

  it('is walked to, searched through by day and turns something up, once', () => {
    const sim = explored(rules('salvage', 12));
    const ruin = reachableRuin(sim);
    const before = sim.snapshot().economy.stock;
    const events = search(sim, ruin.id);
    const [found] = of(events, 'siteSearched');
    expect(found).toMatchObject({ poi: ruin.id, kind: 'ruins', finding: 'salvage', joined: [] });
    expect(found!.names).toHaveLength(2);
    run(sim, 1);
    const after = sim.snapshot();
    expect(after.economy.stock.wood).toBe(before.wood + found!.goods.wood!);
    expect(after.economy.today.flows.wood?.discoveries).toBe(found!.goods.wood);
    expect(after.sites).toEqual([{ poi: ruin.id, progress: 1000, finding: 'salvage' }]);
    // The searchers went back to their usual day.
    expect(after.survivors.every((s) => s.search === null && s.task !== 'searching')).toBe(true);
    const [a] = people(sim, 1) as [number];
    send(sim, { type: 'searchSite', survivor: a, poi: ruin.id });
    expect(rejections(run(sim, 1))).toEqual(['That place has already been searched.']);
  });

  it('shows progress while searching and camps there overnight', () => {
    const sim = explored(rules('nothing', 40));
    const ruin = reachableRuin(sim);
    const [a] = people(sim, 1) as [number];
    send(sim, { type: 'searchSite', survivor: a, poi: ruin.id });
    run(sim, 20 * HOUR);
    const midway = sim.snapshot();
    const view = midway.sites.find((s) => s.poi === ruin.id);
    expect(view?.finding).toBeNull();
    expect(view?.progress).toBeGreaterThan(0);
    expect(view?.progress).toBeLessThan(1000);
    const searcher = midway.survivors.find((s) => s.id === a)!;
    expect(searcher.search).toBe(ruin.id);
    // 03:00 the next night: asleep at the site, not at home.
    expect(searcher.task).toBe('sleeping');
    expect(Math.hypot(searcher.x / 1000 - ruin.x, searcher.z / 1000 - ruin.z)).toBeLessThan(4);
  });

  it('can be called off', () => {
    const sim = explored(rules('nothing', 40));
    const ruin = reachableRuin(sim);
    const [a] = people(sim, 1) as [number];
    send(sim, { type: 'searchSite', survivor: a, poi: ruin.id });
    run(sim, 6 * HOUR);
    expect(sim.snapshot().survivors.find((s) => s.id === a)?.search).toBe(ruin.id);
    send(sim, { type: 'recallScout', survivor: a });
    run(sim, 1);
    const s = sim.snapshot().survivors.find((v) => v.id === a)!;
    expect(s.search).toBeNull();
    expect(s.scout).toBeNull();
  });

  it('may find people who join the settlement', () => {
    const sim = explored(rules('strangers'));
    const population = sim.snapshot().economy.survivors;
    const [found] = of(search(sim, reachableRuin(sim).id), 'siteSearched');
    expect(found!.joined.length).toBeGreaterThanOrEqual(1);
    const after = sim.snapshot();
    expect(after.economy.survivors).toBe(population + found!.joined.length);
    expect(after.survivors.map((s) => s.name)).toEqual(expect.arrayContaining(found!.joined));
  });

  it('may find an old map that shows other places', () => {
    const data = rules('oldMap');
    // Explore only the way to the ruin: the rest stays in the fog for the map to show.
    const fresh = new Simulation({ seed: SEED, difficulty: 'easy', worldSize: 'small', data });
    const ruin = reachableRuin(fresh);
    const save = fresh.save() as Mutable<SaveGame>;
    const size = fresh.world.size;
    const words = save.state.exploration.words;
    const mark = (x: number, z: number) => {
      const i = z * size + x;
      words[i >> 5] = (words[i >> 5] as number) | (1 << (i & 31));
    };
    const { start } = fresh.world;
    for (let t = 0; t <= 1; t += 1 / 400) {
      const x = Math.round(start.x + (ruin.x - start.x) * t);
      const z = Math.round(start.z + (ruin.z - start.z) * t);
      for (let dz = -3; dz <= 3; dz++) for (let dx = -3; dx <= 3; dx++) mark(x + dx, z + dz);
    }
    const sim = Simulation.load(save, { data });
    const events = search(sim, ruin.id);
    const [found] = of(events, 'siteSearched');
    expect(found!.revealed.length).toBeGreaterThan(0);
    const sighted = of(events, 'poiSighted').map((e) => e.poi);
    expect(sighted).toEqual(expect.arrayContaining(found!.revealed));
  });

  it('can hurt a searcher, who then gives up', () => {
    const sim = explored(rules('nothing', 200, 1));
    const ruin = reachableRuin(sim);
    const [a] = people(sim, 1) as [number];
    send(sim, { type: 'searchSite', survivor: a, poi: ruin.id });
    const events = run(sim, DAY, (ev) => of(ev, 'scoutTurnedBack').length > 0);
    expect(of(events, 'injured').map((e) => e.survivor)).toContain(a);
    expect(of(events, 'scoutTurnedBack')[0]).toMatchObject({ survivor: a, reason: 'unwell' });
    expect(sim.snapshot().survivors.find((s) => s.id === a)?.search).toBeNull();
  });

  it('saves and restores a search under way exactly', () => {
    const sim = explored(rules(undefined, 30, 0.05));
    const ruin = reachableRuin(sim);
    for (const survivor of people(sim, 3))
      send(sim, { type: 'searchSite', survivor, poi: ruin.id });
    run(sim, 10 * HOUR);
    const copy = Simulation.load(JSON.parse(JSON.stringify(sim.save())), { data: sim.data });
    expect(copy.hash()).toBe(sim.hash());
    run(sim, 2 * DAY);
    run(copy, 2 * DAY);
    expect(copy.hash()).toBe(sim.hash());
  });

  it('upgrades saves from before sites could be searched', () => {
    const sim = new Simulation({ seed: SEED, difficulty: 'easy', worldSize: 'small' });
    const save = sim.save() as unknown as Mutable<Record<string, unknown>>;
    const state = save.state as Record<string, Record<string, unknown>>;
    delete (state as Record<string, unknown>).discoveries;
    for (const s of state.survivors!.list as Record<string, unknown>[]) delete s.search;
    save.saveVersion = 7;
    const upgraded = migrateSave(save, sim.data);
    expect(upgraded.state.discoveries).toEqual({ progress: {}, searched: {}, revision: 0 });
    expect(upgraded.state.survivors.list.every((s) => s.search === null)).toBe(true);
    expect(Simulation.load(save, { data: sim.data }).hash()).toBe(sim.hash());
  });
});
