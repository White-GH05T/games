import { gameData } from '@frontier/game-data';
import { Simulation, type Rotation } from '@frontier/simulation';
import { LOCAL_PLAYER_ID } from '@frontier/shared';
import { describe, expect, it } from 'vitest';
import { anchorAt, nextRotation, SettlementModel } from './placementModel';

function settledSim() {
  const sim = new Simulation({
    seed: 'client-placement',
    difficulty: 'normal',
    worldSize: 'small',
  });
  // Place a few buildings so occupancy matters.
  const { start } = sim.world;
  let seq = 1;
  for (const [type, dx, dz] of [
    ['shelter', 4, 0],
    ['shelter', -6, 0],
    ['forager', 0, 5],
  ] as const) {
    sim.enqueue({
      playerId: LOCAL_PLAYER_ID,
      seq: seq++,
      command: {
        type: 'placeBuilding',
        building: type,
        x: start.x + dx,
        z: start.z + dz,
        rotation: 0,
      },
    });
  }
  sim.processCommands();
  expect(sim.buildings().length).toBeGreaterThan(1);
  return sim;
}

describe('client settlement model', () => {
  it('knows the territory and refuses land outside it, as the simulation does', () => {
    const fresh = new Simulation({
      seed: 'client-territory',
      difficulty: 'easy',
      worldSize: 'small',
    });
    const save = fresh.save();
    const words = save.state.exploration.words.map(() => -1);
    const sim = Simulation.load({
      ...save,
      state: { ...save.state, exploration: { ...save.state.exploration, words } },
    });
    const model = new SettlementModel(sim.world, gameData, 'primitive');
    model.setExplored(new Uint8Array(sim.world.size * sim.world.size).fill(1));
    model.setBuildings(sim.buildings());
    model.updateNodes(sim.nodes());
    const { start } = sim.world;
    const claim = gameData.buildings.camp.levels[0]!.claim!;
    expect(model.territory.mask[start.z * sim.world.size + start.x]).toBe(1);
    const outside = model.check('watchfire', start.x + claim + 4, start.z, 0);
    expect(outside).toMatchObject({ ok: false, problem: 'outsideTerritory' });
    for (let x = start.x + claim - 4; x <= start.x + claim + 4; x++) {
      expect(model.check('watchfire', x, start.z, 0)).toEqual(
        sim.checkPlacement('watchfire', x, start.z, 0),
      );
    }
  });

  it('agrees with the simulation on every placement it previews', () => {
    const sim = settledSim();
    const model = new SettlementModel(sim.world, gameData, 'primitive');
    model.setBuildings(sim.buildings());
    model.updateNodes(sim.nodes());
    const { start } = sim.world;
    const outcomes = new Set<string>();
    for (const type of ['shelter', 'woodcutter', 'fishingHut', 'stockpileYard'] as const) {
      for (let z = start.z - 12; z <= start.z + 12; z += 3) {
        for (let x = start.x - 12; x <= start.x + 12; x += 3) {
          for (const rotation of [0, 1] as Rotation[]) {
            const result = model.check(type, x, z, rotation);
            expect(result).toEqual(sim.checkPlacement(type, x, z, rotation));
            outcomes.add(result.ok ? 'ok' : result.problem);
          }
        }
      }
    }
    expect(outcomes).toContain('ok');
    expect(outcomes).toContain('occupied');
    expect(outcomes.size).toBeGreaterThan(3);
  });

  it('marks exactly the tiles where pointing would place validly, graded by value', () => {
    const sim = settledSim();
    const model = new SettlementModel(sim.world, gameData, 'primitive');
    model.setBuildings(sim.buildings());
    const { start } = sim.world;
    const def = gameData.buildings.woodcutter;
    const tiles = model.suitableTiles('woodcutter', 0, start, 12);
    expect(tiles.length).toBeGreaterThan(10);
    const marked = new Set(tiles.map((t) => `${t.x},${t.z}`));
    for (let z = start.z - 12; z <= start.z + 12; z++) {
      for (let x = start.x - 12; x <= start.x + 12; x++) {
        if ((x - start.x) ** 2 + (z - start.z) ** 2 > 144) continue;
        const a = anchorAt(def, 0, x, z);
        expect(marked.has(`${x},${z}`)).toBe(sim.checkPlacement('woodcutter', a.x, a.z, 0).ok);
      }
    }
    // Woodcutters are graded by the trees in reach: the best spot is full strength.
    const strengths = tiles.map((t) => t.strength);
    expect(Math.max(...strengths)).toBe(1);
    expect(Math.min(...strengths)).toBeLessThan(1);
    // Buildings that gather nothing are simply allowed or not.
    expect(model.suitableTiles('shelter', 0, start, 8).every((t) => t.strength === 1)).toBe(true);
  });

  it('finds buildings by tile and outlines their footprint', () => {
    const sim = settledSim();
    const model = new SettlementModel(sim.world, gameData, 'primitive');
    model.setBuildings(sim.buildings());
    const camp = sim.buildings()[0]!;
    const tile = (camp.z + 2) * sim.world.size + camp.x + 2;
    expect(model.buildingAtTile(tile)?.type).toBe('camp');
    expect(model.rectOf(camp)).toEqual({ x: camp.x, z: camp.z, w: 5, d: 5 });
  });

  it('hides emptied nodes and nodes under buildings', () => {
    const sim = settledSim();
    const model = new SettlementModel(sim.world, gameData, 'primitive');
    const node = sim.world.nodes.find((n) => {
      const id = sim.world.nodeAt[n.z * sim.world.size + n.x];
      return id === n.id;
    })!;
    model.updateNodes({ [node.id]: 0 });
    expect(model.hiddenNodes().has(node.id)).toBe(true);
    expect(model.remaining(node.id)).toBe(0);
    model.updateNodes({ [node.id]: 1500 });
    expect(model.hiddenNodes().has(node.id)).toBe(false);

    // A building over a node hides it.
    model.setBuildings([
      { ...sim.buildings()[0]!, id: 99, type: 'shelter', x: node.x, z: node.z, rotation: 0 },
    ]);
    expect(model.hiddenNodes().has(node.id)).toBe(true);
  });

  it('centres footprints on the pointer and cycles rotation', () => {
    const shelter = gameData.buildings.shelter;
    const yard = gameData.buildings.stockpileYard;
    expect(anchorAt(shelter, 0, 10, 10)).toEqual({ x: 10, z: 10 });
    expect(anchorAt(yard, 0, 10, 10)).toEqual({ x: 9, z: 9 });
    expect([0, 1, 2, 3].map((r) => nextRotation(r as Rotation))).toEqual([1, 2, 3, 0]);
  });
});
