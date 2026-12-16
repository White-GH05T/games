import { gameData, type GameData } from '@frontier/game-data';
import { LOCAL_PLAYER_ID, type Command } from '@frontier/shared';
import { describe, expect, it } from 'vitest';
import type { SimEvent } from '../events.js';
import type { SaveGame } from '../save.js';
import { Simulation } from '../simulation.js';
import { buildNavGrid, Pathfinder, terrainCosts } from '../survivors/navigation.js';
import { exploredIn } from './fog.js';

const HOUR = 3600 / gameData.timing.gameSecondsPerTick;
const DAY = 24 * HOUR;

type Mutable<T> = { -readonly [K in keyof T]: Mutable<T[K]> };

/** Game data without wolves or illness, so a scout's trip only depends on the walk. */
function calm(): GameData {
  const data = JSON.parse(JSON.stringify(gameData)) as Mutable<GameData>;
  data.wildlife.wolves.chancePerHour = 0;
  for (const disease of Object.values(data.diseases)) disease.chancePerDay = 0;
  return data as GameData;
}

let seq = 0;
const send = (sim: Simulation, command: Command) =>
  sim.enqueue({ playerId: LOCAL_PLAYER_ID, seq: ++seq, command });

function run(
  sim: Simulation,
  ticks: number,
  stop: (events: SimEvent[]) => boolean = () => false,
): { events: SimEvent[]; revealed: number[] } {
  const events: SimEvent[] = [];
  const revealed: number[] = [];
  for (let i = 0; i < ticks; i++) {
    sim.step();
    const delta = sim.takeDelta();
    events.push(...(delta?.events ?? []));
    revealed.push(...(delta?.revealed ?? []));
    if (stop(events)) break;
  }
  return { events, revealed };
}

const explored = (sim: Simulation, x: number, z: number) =>
  exploredIn(sim.snapshot().explored, z * sim.world.size + x);

/** An unexplored tile about `distance` tiles from the camp that can be walked to. */
function unexploredSpot(sim: Simulation, distance: number): { x: number; z: number } {
  const { start, size } = sim.world;
  const costs = terrainCosts(sim.world, sim.data);
  const grid = buildNavGrid(sim.world, sim.data, costs, [], 'terrain');
  const pathfinder = new Pathfinder();
  const reachable = (x: number, z: number) =>
    pathfinder.find(grid, start.z * size + start.x, { x0: x, z0: z, x1: x, z1: z }, 100_000)
      .path !== null;
  for (let a = 0; a < 64; a++) {
    const angle = (a / 64) * Math.PI * 2;
    const x = Math.round(start.x + Math.cos(angle) * distance);
    const z = Math.round(start.z + Math.sin(angle) * distance);
    if (x < 2 || z < 2 || x >= size - 2 || z >= size - 2) continue;
    if ((costs[z * size + x] as number) > 0 && !explored(sim, x, z) && reachable(x, z)) {
      return { x, z };
    }
  }
  throw new Error('no spot');
}

const newSim = (data = calm()) =>
  new Simulation({ seed: 'fog', difficulty: 'normal', worldSize: 'small', data });

describe('fog of war', () => {
  it('starts with only the land about the camp explored', () => {
    const sim = newSim();
    const { start, size } = sim.world;
    expect(explored(sim, start.x, start.z)).toBe(true);
    expect(explored(sim, start.x + 10, start.z)).toBe(true);
    const far = unexploredSpot(sim, 40);
    expect(explored(sim, far.x, far.z)).toBe(false);
    const count = sim
      .snapshot()
      .explored.reduce((sum, w) => sum + (w >>> 0).toString(2).replaceAll('0', '').length, 0);
    expect(count).toBeGreaterThan(Math.PI * 18 * 18 * 0.8);
    expect(count).toBeLessThan((size * size) / 4);
  });

  it('forbids building on unexplored land', () => {
    const sim = newSim();
    const far = unexploredSpot(sim, 40);
    expect(sim.checkPlacement('shelter', far.x, far.z, 0)).toMatchObject({
      ok: false,
      problem: 'unexplored',
    });
  });

  it('lifts around survivors wherever they are', () => {
    const first = newSim();
    const spot = unexploredSpot(first, 30);
    // Someone finds themselves out beyond the known land.
    const save = JSON.parse(JSON.stringify(first.save())) as SaveGame;
    Object.assign(save.state.survivors.list[0]!, {
      x: spot.x * 1000 + 500,
      z: spot.z * 1000 + 500,
      route: null,
      goal: null,
    });
    const sim = Simulation.load(save, { data: first.data });
    const { revealed } = run(sim, gameData.exploration.revealEveryTicks);
    expect(revealed).toContain(spot.z * sim.world.size + spot.x);
    expect(explored(sim, spot.x, spot.z)).toBe(true);
    for (const i of revealed) expect(exploredIn(sim.snapshot().explored, i)).toBe(true);
  });
});

describe('scouting', () => {
  it('sends a survivor out to explore a spot, then back to their day', () => {
    const sim = newSim();
    run(sim, 1);
    const target = unexploredSpot(sim, 40);
    const scout = sim.survivors()[0]!;
    send(sim, { type: 'scout', survivor: scout.id, x: target.x, z: target.z });
    run(sim, 4);
    expect(sim.survivors()[0]).toMatchObject({ task: 'scouting', scout: target });

    const { events, revealed } = run(sim, 3 * DAY, (e) => e.some((x) => x.type === 'scoutArrived'));
    expect(events.find((e) => e.type === 'scoutArrived')).toMatchObject({
      survivor: scout.id,
      x: target.x,
      z: target.z,
    });
    expect(explored(sim, target.x, target.z)).toBe(true);
    // Scouts see farther than the survivor's usual sight around the spot.
    const sight = gameData.exploration.scoutSight - 1;
    expect(explored(sim, Math.min(127, target.x + sight), target.z)).toBe(true);
    expect(revealed).toContain(target.z * sim.world.size + target.x);
    run(sim, 2);
    expect(sim.survivors()[0]!.scout).toBeNull();
    expect(sim.survivors()[0]!.task).not.toBe('scouting');
  });

  it('camps out overnight and carries on in the morning', () => {
    const sim = newSim();
    // Set out in the evening, an hour before bedtime.
    run(sim, (gameData.survivors.needs.bedtimeHour - 7 - 1) * HOUR);
    const target = unexploredSpot(sim, 60);
    const id = sim.survivors()[0]!.id;
    send(sim, { type: 'scout', survivor: id, x: target.x, z: target.z });
    run(sim, 2 * HOUR);
    const night = sim.survivors()[0]!;
    expect(night).toMatchObject({ task: 'sleeping', route: null, scout: target });
    run(
      sim,
      (24 - gameData.survivors.needs.bedtimeHour + gameData.survivors.needs.wakeHour) * HOUR,
    );
    expect(sim.survivors()[0]!.task).toBe('scouting');
  });

  it('can be called back', () => {
    const sim = newSim();
    const target = unexploredSpot(sim, 40);
    const id = sim.survivors()[0]!.id;
    send(sim, { type: 'scout', survivor: id, x: target.x, z: target.z });
    run(sim, 10);
    send(sim, { type: 'recallScout', survivor: id });
    const { events } = run(sim, 2);
    expect(events.filter((e) => e.type === 'commandRejected')).toEqual([]);
    expect(sim.survivors()[0]).toMatchObject({ scout: null });
    expect(sim.survivors()[0]!.task).not.toBe('scouting');
  });

  it('refuses spots no one can walk to', () => {
    const sim = newSim();
    const { size } = sim.world;
    const costs = terrainCosts(sim.world, sim.data);
    let deep: { x: number; z: number } | null = null;
    for (let i = 0; i < size * size && !deep; i++) {
      const x = i % size;
      const z = (i - x) / size;
      if (x < 1 || z < 1 || x >= size - 1 || z >= size - 1) continue;
      let blocked = true;
      for (let dz = -1; dz <= 1; dz++)
        for (let dx = -1; dx <= 1; dx++)
          if ((costs[(z + dz) * size + x + dx] as number) > 0) blocked = false;
      if (blocked) deep = { x, z };
    }
    expect(deep).not.toBeNull();
    send(sim, { type: 'scout', survivor: sim.survivors()[0]!.id, ...deep! });
    const { events } = run(sim, 1);
    expect(events.find((e) => e.type === 'commandRejected')).toMatchObject({
      command: 'scout',
      code: 'notApplicable',
    });
  });

  it('reports points of interest found', () => {
    const sim = newSim();
    const { start } = sim.world;
    const poi = [...sim.world.pois]
      .filter((p) => !explored(sim, p.x, p.z))
      .sort(
        (a, b) =>
          Math.hypot(a.x - start.x, a.z - start.z) - Math.hypot(b.x - start.x, b.z - start.z),
      )[0]!;
    const costs = terrainCosts(sim.world, sim.data);
    // Walk to a passable tile beside it.
    let spot = { x: poi.x, z: poi.z };
    for (let r = 0; r < 6; r++) {
      const found = [
        [r, 0],
        [-r, 0],
        [0, r],
        [0, -r],
      ].find(([dx, dz]) => (costs[(poi.z + dz!) * sim.world.size + poi.x + dx!] as number) > 0);
      if (found) {
        spot = { x: poi.x + found[0]!, z: poi.z + found[1]! };
        break;
      }
    }
    send(sim, { type: 'scout', survivor: sim.survivors()[0]!.id, ...spot });
    const { events } = run(sim, 4 * DAY, (e) => e.some((x) => x.type === 'scoutArrived'));
    expect(events).toContainEqual(
      expect.objectContaining({ type: 'poiSighted', poi: poi.id, kind: poi.kind }),
    );
  });

  it('is saved and restored exactly mid-trip', () => {
    const sim = newSim();
    const target = unexploredSpot(sim, 40);
    send(sim, { type: 'scout', survivor: sim.survivors()[0]!.id, x: target.x, z: target.z });
    run(sim, HOUR);
    const loaded = Simulation.load(JSON.parse(JSON.stringify(sim.save())), { data: sim.data });
    expect(loaded.hash()).toBe(sim.hash());
    run(sim, 6 * HOUR);
    run(loaded, 6 * HOUR);
    expect(loaded.hash()).toBe(sim.hash());
  });

  it('upgrades saves from before the fog of war, knowing the land about the camp', () => {
    const sim = newSim();
    run(sim, HOUR);
    const save = JSON.parse(JSON.stringify(sim.save())) as SaveGame & { saveVersion: number };
    const old = save as unknown as { saveVersion: number; state: Record<string, unknown> };
    old.saveVersion = 5;
    delete old.state.exploration;
    for (const s of (old.state.survivors as { list: Record<string, unknown>[] }).list) {
      delete s.scout;
    }
    const loaded = Simulation.load(old, { data: sim.data });
    const { start } = loaded.world;
    expect(exploredIn(loaded.snapshot().explored, start.z * loaded.world.size + start.x)).toBe(
      true,
    );
    expect(loaded.survivors().every((s) => s.scout === null)).toBe(true);
    run(loaded, HOUR);
  });
});
