import { gameData, type GameData } from '@frontier/game-data';
import { LOCAL_PLAYER_ID, type Command } from '@frontier/shared';
import { describe, expect, it } from 'vitest';
import type { SimEvent } from '../events.js';
import type { SaveGame } from '../save.js';
import { Simulation } from '../simulation.js';
import { borderTiles, claimsOf, territoryMask, territoryOf } from './territory.js';

const HOUR = 3600 / gameData.timing.gameSecondsPerTick;
const DAY = 24 * HOUR;

type Mutable<T> = { -readonly [K in keyof T]: Mutable<T[K]> };

/** Game data without wolves, illness or accidents, and outposts quick to build. */
function rules(): GameData {
  const data = JSON.parse(JSON.stringify(gameData)) as Mutable<GameData>;
  data.wildlife.wolves.chancePerHour = 0;
  for (const disease of Object.values(data.diseases)) disease.chancePerDay = 0;
  data.health.injuries.chancePerWorkHour = {};
  for (const level of data.buildings.outpost.levels) level.buildHours = 2;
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

const SEED = 'territory';

/** A game with the whole map explored, so only territory limits where to build. */
function explored(data: GameData): Simulation {
  const fresh = new Simulation({ seed: SEED, difficulty: 'easy', worldSize: 'small', data });
  const save = fresh.save() as Mutable<SaveGame>;
  save.state.exploration.words = save.state.exploration.words.map(() => -1);
  return Simulation.load(save, { data });
}

const territory = (sim: Simulation) => territoryOf(sim.world, sim.data, sim.buildings());
const claimed = (sim: Simulation, x: number, z: number) =>
  territory(sim).mask[z * sim.world.size + x] === 1;

/**
 * The valid outpost site farthest from the camp (inside the territory, so near its
 * edge), and the tile just beyond the edge in the same direction.
 */
function edgeSite(sim: Simulation) {
  const { start, size } = sim.world;
  let best: { x: number; z: number; dist: number } | null = null;
  for (let z = 0; z < size; z++) {
    for (let x = 0; x < size; x++) {
      const dist = Math.hypot(x - start.x, z - start.z);
      if (best && dist <= best.dist) continue;
      if (sim.checkPlacement('outpost', x, z, 0).ok) best = { x, z, dist };
    }
  }
  if (!best) throw new Error('no outpost site');
  const ux = (best.x - start.x) / best.dist;
  const uz = (best.z - start.z) / best.dist;
  const beyond = { x: Math.round(best.x + 1 + ux * 8), z: Math.round(best.z + 1 + uz * 8) };
  return { site: best, beyond };
}

/** Places an outpost at the edge and builds it; returns it and the tile beyond. */
function buildOutpost(sim: Simulation) {
  const { site, beyond } = edgeSite(sim);
  send(sim, { type: 'placeBuilding', building: 'outpost', x: site.x, z: site.z, rotation: 0 });
  const placed = run(sim, 1);
  expect(of(placed, 'commandRejected')).toEqual([]);
  const outpost = sim.buildings().at(-1)!;
  expect(outpost.type).toBe('outpost');
  return { outpost, beyond, placed };
}

describe('territory', () => {
  it('starts as the land about the camp', () => {
    const sim = new Simulation({ seed: SEED, difficulty: 'easy', worldSize: 'small' });
    const { start } = sim.world;
    const t = territory(sim);
    const claim = sim.data.buildings.camp.levels[0]!.claim!;
    // A disc of the camp's claim around its centre.
    expect(t.tiles).toBeGreaterThan(Math.PI * claim * claim * 0.95);
    expect(t.tiles).toBeLessThan(Math.PI * claim * claim * 1.05);
    expect(claimed(sim, start.x, start.z)).toBe(true);
    expect(claimed(sim, start.x + claim + 3, start.z)).toBe(false);
    expect(claimsOf(sim.buildings(), sim.data)).toHaveLength(1);
  });

  it('is the only land that can be built on', () => {
    const sim = explored(rules());
    const { start } = sim.world;
    const claim = sim.data.buildings.camp.levels[0]!.claim!;
    const x = start.x + claim + 6;
    const result = sim.checkPlacement('watchfire', x, start.z, 0);
    expect(result).toMatchObject({ ok: false, problem: 'outsideTerritory' });
    send(sim, { type: 'placeBuilding', building: 'watchfire', x, z: start.z, rotation: 0 });
    const rejected = of(run(sim, 1), 'commandRejected');
    expect(rejected.map((r) => r.reason)).toEqual([
      'This land is outside your territory. Build an outpost near here to claim it.',
    ]);
  });

  it('grows when an outpost is finished, and the new land can be built on', () => {
    const sim = explored(rules());
    const before = territory(sim).tiles;
    const { outpost, beyond, placed } = buildOutpost(sim);
    // A site going up claims nothing yet.
    expect(of(placed, 'territoryChanged')).toEqual([]);
    expect(territory(sim).tiles).toBe(before);
    expect(claimed(sim, beyond.x, beyond.z)).toBe(false);

    const events = run(sim, DAY, (e) => of(e, 'territoryChanged').length > 0);
    expect(of(events, 'constructionCompleted')).toContainEqual(
      expect.objectContaining({ building: outpost.id, level: 1 }),
    );
    const [grown] = of(events, 'territoryChanged');
    expect(grown?.change).toBeGreaterThan(0);
    expect(grown?.tiles).toBe(before + grown!.change);
    expect(territory(sim).tiles).toBe(grown?.tiles);
    expect(claimed(sim, beyond.x, beyond.z)).toBe(true);
    const there = sim.checkPlacement('watchfire', beyond.x, beyond.z, 0);
    expect(there.ok || there.problem !== 'outsideTerritory').toBe(true);
  });

  it('grows further when an outpost becomes a stockade', () => {
    const sim = explored(rules());
    const { outpost } = buildOutpost(sim);
    run(sim, DAY, (e) => of(e, 'territoryChanged').length > 0);
    const withOutpost = territory(sim).tiles;
    send(sim, { type: 'upgradeBuilding', id: outpost.id });
    const events = run(sim, 2 * DAY, (e) => of(e, 'territoryChanged').length > 0);
    // Upgrading keeps the outpost's claim until the stockade is finished.
    const [grown] = of(events, 'territoryChanged');
    expect(grown?.change).toBeGreaterThan(0);
    expect(territory(sim).tiles).toBe(withOutpost + grown!.change);
    expect(sim.buildings().find((b) => b.id === outpost.id)?.level).toBe(2);
  });

  it('shrinks again when the outpost is taken down', () => {
    const sim = explored(rules());
    const before = territory(sim).tiles;
    const { outpost } = buildOutpost(sim);
    const grown = of(
      run(sim, DAY, (e) => of(e, 'territoryChanged').length > 0),
      'territoryChanged',
    )[0]!;
    send(sim, { type: 'demolishBuilding', id: outpost.id });
    const [shrunk] = of(run(sim, 1), 'territoryChanged');
    expect(shrunk).toMatchObject({ change: -grown.change, tiles: before });
  });

  it('is the same after saving and loading, without a report of change', () => {
    const data = rules();
    const sim = explored(data);
    buildOutpost(sim);
    run(sim, DAY, (e) => of(e, 'territoryChanged').length > 0);
    const loaded = Simulation.load(sim.save(), { data });
    expect(territory(loaded).tiles).toBe(territory(sim).tiles);
    expect(of(run(loaded, 10), 'territoryChanged')).toEqual([]);
  });

  it('has a border of claimed tiles beside unclaimed ones', () => {
    const size = 12;
    const mask = territoryMask(size, [{ building: 1, x: 6, z: 6, r: 3 }]);
    const border = new Set(borderTiles(mask, size));
    expect(border.has(6 * size + 6)).toBe(false); // the middle
    expect(border.has(6 * size + 3)).toBe(true); // the westernmost claimed tile
    for (const i of border) expect(mask[i]).toBe(1);
  });
});
