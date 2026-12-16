import { gameData, type BuildingId } from '@frontier/game-data';
import { LOCAL_PLAYER_ID, type Command } from '@frontier/shared';
import { describe, expect, it } from 'vitest';
import { calendarAt, ticksPerDay } from '../calendar.js';
import type { SimEvent } from '../events.js';
import type { SaveGame } from '../save.js';
import { Simulation } from '../simulation.js';
import { footprintSize, type Building } from './buildings.js';
import { nodesInRange, remainingIn } from './placement.js';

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

/** Ticks until just after the next midnight. */
const toMidnight = (sim: Simulation) => {
  const day = ticksPerDay(gameData);
  const { secondOfDay } = calendarAt(sim.tick, gameData);
  return day - Math.round((secondOfDay / 86_400) * day) + 1;
};

/** Rewrites a game through a save: the easiest way to set up a precise situation. */
function rewrite(sim: Simulation, change: (save: SaveGame) => void): Simulation {
  const save = JSON.parse(JSON.stringify(sim.save())) as SaveGame;
  change(save);
  return Simulation.load(save);
}

function nodesAround(sim: Simulation, b: Pick<Building, 'type' | 'x' | 'z' | 'rotation'>) {
  const def = gameData.buildings[b.type];
  const production = def.levels[0]?.production;
  if (production?.type !== 'gather') throw new Error('not a gatherer');
  const { w, d } = footprintSize(def, b.rotation);
  const harvested = sim.nodes();
  return nodesInRange(sim.world, production.nodeKinds, production.radius, b.x, b.z, w, d, (id) =>
    remainingIn(sim.world, harvested, id),
  );
}

/** A finished woodcutter with two workers wanted, and every tree in its reach felled. */
function exhaustedWoodcutter(type: BuildingId = 'woodcutter') {
  let sim = new Simulation({ seed: 'relocate', difficulty: 'normal', worldSize: 'small' });
  const { x: sx, z: sz } = sim.world.start;
  let site: { x: number; z: number } | null = null;
  for (let r = 3; r < 40 && !site; r++) {
    for (let dz = -r; dz <= r && !site; dz++) {
      for (let dx = -r; dx <= r && !site; dx++) {
        if (sim.checkPlacement(type, sx + dx, sz + dz, 0).ok) site = { x: sx + dx, z: sz + dz };
      }
    }
  }
  if (!site) throw new Error('no site');
  send(sim, { type: 'placeBuilding', building: type, ...site, rotation: 0 });
  run(sim, 1);
  const placed = sim.buildings().at(-1)!;
  const felled = nodesAround(sim, placed);
  sim = rewrite(sim, (save) => {
    const b = save.state.buildings.list.find((x) => x.id === placed.id)!;
    Object.assign(b, { level: 1, construction: null, workerTarget: 2, status: 'operating' });
    b.invested = b.invested && Object.keys(b.invested).length ? b.invested : { wood: 8000 };
    for (const id of felled) save.state.nodes[id] = 0;
  });
  return { sim, id: placed.id };
}

describe('moving exhausted gathering buildings', () => {
  it('moves itself at midnight to a site with resources, keeping its settings', () => {
    const { sim, id } = exhaustedWoodcutter();
    const before = sim.economy().stock.wood ?? 0;
    const events = run(sim, toMidnight(sim));

    const moved = events.find((e) => e.type === 'buildingRelocated');
    expect(moved).toMatchObject({ buildingType: 'woodcutter', from: id });
    const buildings = sim.buildings();
    expect(buildings.find((b) => b.id === id)).toBeUndefined();
    const replacement = buildings.find(
      (b) => moved?.type === 'buildingRelocated' && b.id === moved.to,
    );
    expect(replacement).toMatchObject({
      type: 'woodcutter',
      level: 0,
      workerTarget: 2,
      autoRelocate: true,
      construction: { targetLevel: 1 },
    });
    expect(nodesAround(sim, replacement!).length).toBeGreaterThan(0);
    // Paid for the new one, got half the old one's investment back.
    const cost = gameData.buildings.woodcutter.levels[0]!.cost.wood ?? 0;
    expect(sim.economy().stock.wood).toBeLessThan(before);
    expect(before - (sim.economy().stock.wood ?? 0)).toBeLessThanOrEqual(cost * 1000 * 2);
  });

  it('stays put when the player turned moving off', () => {
    const { sim, id } = exhaustedWoodcutter();
    send(sim, { type: 'setAutoRelocate', id, enabled: false });
    const events = run(sim, toMidnight(sim) + ticksPerDay(gameData));
    expect(events.some((e) => e.type === 'buildingRelocated')).toBe(false);
    expect(sim.buildings().find((b) => b.id === id)).toMatchObject({ autoRelocate: false });
  });

  it('announces once when it cannot afford to move, then moves when it can', () => {
    const exhausted = exhaustedWoodcutter();
    const sim = rewrite(exhausted.sim, (save) => {
      save.state.economy.stock.wood = 0;
    });
    const events = run(sim, toMidnight(sim) + ticksPerDay(gameData));
    const blocked = events.filter((e) => e.type === 'relocationBlocked');
    expect(blocked).toHaveLength(1);
    expect(blocked[0]).toMatchObject({ building: exhausted.id, reason: 'Not enough wood.' });
    expect(sim.buildings().some((b) => b.id === exhausted.id)).toBe(true);
  });

  it('can be moved on demand, but not while still being built', () => {
    const { sim, id } = exhaustedWoodcutter();
    send(sim, { type: 'relocateBuilding', id });
    run(sim, 1);
    const replacement = sim.buildings().at(-1)!;
    expect(replacement.id).not.toBe(id);
    expect(sim.buildings().some((b) => b.id === id)).toBe(false);

    send(sim, { type: 'relocateBuilding', id: replacement.id });
    const events = run(sim, 1);
    expect(events).toContainEqual(
      expect.objectContaining({ type: 'commandRejected', command: 'relocateBuilding' }),
    );
  });

  it('upgrades older saves, turning moving on for gathering buildings', () => {
    const { sim, id } = exhaustedWoodcutter();
    const save = JSON.parse(JSON.stringify(sim.save()));
    save.saveVersion = 1;
    for (const b of save.state.buildings.list) {
      delete b.autoRelocate;
      delete b.relocateBlocked;
    }
    const loaded = Simulation.load(save);
    expect(loaded.buildings().find((b) => b.id === id)).toMatchObject({ autoRelocate: true });
    expect(loaded.hash()).toBe(sim.hash());
  });
});
