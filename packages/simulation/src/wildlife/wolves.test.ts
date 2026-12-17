import { gameData, type GameData } from '@frontier/game-data';
import { LOCAL_PLAYER_ID, type Command } from '@frontier/shared';
import { describe, expect, it } from 'vitest';
import type { SimEvent } from '../events.js';
import { SAVE_VERSION, type SaveGame } from '../save.js';
import { Simulation } from '../simulation.js';
import { terrainCosts } from '../survivors/navigation.js';

const HOUR = 3600 / gameData.timing.gameSecondsPerTick;

type Mutable<T> = { -readonly [K in keyof T]: Mutable<T[K]> };

/** Game data where every den in reach sends its pack out every hour, day or night. */
function hungry(change: (wolves: Mutable<GameData['wildlife']['wolves']>) => void = () => {}) {
  const data = JSON.parse(JSON.stringify(gameData)) as Mutable<GameData>;
  const wolves = data.wildlife.wolves;
  wolves.chancePerHour = 1;
  wolves.nightFactor = 1;
  wolves.seasons = {};
  wolves.denRange = 300;
  wolves.restHours = 240;
  change(wolves);
  return data as GameData;
}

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

function rewrite(sim: Simulation, change: (save: SaveGame) => void): Simulation {
  const save = JSON.parse(JSON.stringify(sim.save())) as SaveGame;
  change(save);
  return Simulation.load(save, { data: sim.data });
}

/** The wolf den nearest the camp, and a walkable tile a few steps from it. */
function nearDen(sim: Simulation) {
  const { start } = sim.world;
  const dens = sim.world.pois
    .filter((p) => p.kind === 'wolfDen')
    .sort(
      (a, b) => Math.hypot(a.x - start.x, a.z - start.z) - Math.hypot(b.x - start.x, b.z - start.z),
    );
  const den = dens[0];
  if (!den) throw new Error('no wolf den');
  const costs = terrainCosts(sim.world, sim.data);
  const n = sim.world.size;
  for (let r = 3; r < 10; r++) {
    for (let dz = -r; dz <= r; dz++) {
      for (let dx = -r; dx <= r; dx++) {
        const x = den.x + dx;
        const z = den.z + dz;
        if (x >= 0 && z >= 0 && x < n && z < n && (costs[z * n + x] as number) > 0) {
          return { den, spot: { x, z } };
        }
      }
    }
  }
  throw new Error('no land near the den');
}

/** Moves the first survivor next to the den, just before the hour strikes. */
function strayNearDen(data: GameData) {
  let sim = new Simulation({ seed: 'wolves', difficulty: 'normal', worldSize: 'small', data });
  run(sim, HOUR - 2);
  const { den, spot } = nearDen(sim);
  sim = rewrite(sim, (save) => {
    const s = save.state.survivors.list[0]!;
    Object.assign(s, {
      x: spot.x * 1000 + 500,
      z: spot.z * 1000 + 500,
      route: null,
      goal: null,
      needsPath: false,
    });
  });
  return { sim, den, spot, id: sim.survivors()[0]!.id };
}

describe('wolves', () => {
  it('hunt someone out in the open, maul them and go home', () => {
    const { sim, id } = strayNearDen(hungry());
    const healthBefore = sim.survivors()[0]!.health;
    const events = run(sim, 3 * HOUR);
    const sighted = events.find((e) => e.type === 'wolvesSighted');
    expect(sighted).toMatchObject({ prey: 'survivor' });
    const attack = events.find((e) => e.type === 'wolfAttack');
    expect(attack).toMatchObject({ prey: 'survivor', survivor: id });
    const victim = sim.survivors().find((s) => s.id === id);
    if (victim) {
      expect(victim.health).toBeLessThan(healthBefore);
      expect(victim.condition?.kind).toBe('injury');
    } else {
      expect(events).toContainEqual(
        expect.objectContaining({ type: 'survivorDied', survivor: id, cause: 'wolves' }),
      );
    }
    // The pack goes home and is gone; its den rests.
    run(sim, 4 * HOUR);
    expect(sim.packs()).toEqual([]);
  });

  it('keep away from people within a ward', () => {
    const data = hungry() as Mutable<GameData>;
    // The camp claims the whole valley, so a fire may go up by the den.
    data.buildings.camp.levels[0]!.claim = 256;
    const stray = strayNearDen(data as GameData);
    const { spot } = stray;
    // The land about the den is known, so a fire may be built there.
    let sim = rewrite(stray.sim, (save) => {
      save.state.exploration.words = save.state.exploration.words.map(() => -1);
    });
    // A finished watchfire right beside the stray survivor.
    let placed = false;
    for (let r = 1; r < 4 && !placed; r++) {
      for (let dz = -r; dz <= r && !placed; dz++) {
        for (let dx = -r; dx <= r && !placed; dx++) {
          if (!sim.checkPlacement('watchfire', spot.x + dx, spot.z + dz, 0).ok) continue;
          send(sim, {
            type: 'placeBuilding',
            building: 'watchfire',
            x: spot.x + dx,
            z: spot.z + dz,
            rotation: 0,
          });
          placed = true;
        }
      }
    }
    expect(placed).toBe(true);
    // Place it, finish it, and put the survivor back before the hour strikes.
    sim.step();
    sim.takeDelta();
    const fire = sim.buildings().at(-1)!;
    sim = rewrite(sim, (save) => {
      const b = save.state.buildings.list.find((x) => x.id === fire.id)!;
      Object.assign(b, { level: 1, construction: null, status: 'passive' });
      Object.assign(save.state.survivors.list[0]!, {
        x: spot.x * 1000 + 500,
        z: spot.z * 1000 + 500,
        route: null,
        goal: null,
      });
      // Everyone else stays put in the camp's ward.
    });
    const events = run(sim, 2);
    expect(events.filter((e) => e.type === 'wolvesSighted')).toEqual([]);
  });

  it('take animals from a pen beyond the fires', () => {
    let sim = new Simulation({
      seed: 'wolves',
      difficulty: 'normal',
      worldSize: 'small',
      data: hungry((w) => {
        w.huntRadius = 200;
        w.giveUpHours = 10;
      }),
    });
    const { x: sx, z: sz } = sim.world.start;
    let site: { x: number; z: number } | null = null;
    for (let r = 14; r < 40 && !site; r++) {
      for (let dz = -r; dz <= r && !site; dz++) {
        for (let dx = -r; dx <= r && !site; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
          if (sim.checkPlacement('pen', sx + dx, sz + dz, 0).ok) site = { x: sx + dx, z: sz + dz };
        }
      }
    }
    if (!site) throw new Error('no site for a pen');
    send(sim, { type: 'placeBuilding', building: 'pen', ...site, rotation: 0 });
    run(sim, 1);
    const pen = sim.buildings().at(-1)!;
    sim = rewrite(sim, (save) => {
      const b = save.state.buildings.list.find((x) => x.id === pen.id)!;
      Object.assign(b, {
        level: 1,
        construction: null,
        status: 'noWorkers',
        workerTarget: 0,
        herd: { animals: 6, care: 0, hungry: false, cared: 1000 },
      });
      // Nobody strays: everyone stays at the camp, within its ward.
      for (const s of save.state.survivors.list) s.recovering = true;
    });
    const events = run(sim, 10 * HOUR);
    const attack = events.find((e) => e.type === 'wolfAttack' && e.prey === 'herd');
    expect(attack).toMatchObject({ building: pen.id });
    expect(sim.buildings().find((b) => b.id === pen.id)?.herd?.animals).toBeLessThan(6);
  });

  it('never set out when the dens are far from the settlement', () => {
    const data = hungry((w) => {
      w.denRange = 5;
    });
    const { sim } = strayNearDen(data);
    const events = run(sim, 6 * HOUR);
    expect(events.some((e) => e.type === 'wolvesSighted')).toBe(false);
  });

  it('are absent from saves made before them', () => {
    const sim = new Simulation({ seed: 'wolves', difficulty: 'normal', worldSize: 'small' });
    const save = JSON.parse(JSON.stringify(sim.save())) as Record<string, unknown> & {
      state: Record<string, unknown>;
    };
    expect(save.saveVersion).toBe(SAVE_VERSION);
    save.saveVersion = 4;
    delete save.state.wildlife;
    const loaded = Simulation.load(save);
    expect(loaded.packs()).toEqual([]);
    expect(() => run(loaded, HOUR + 1)).not.toThrow();
  });
});
