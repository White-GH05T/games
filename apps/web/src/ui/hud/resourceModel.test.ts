import { gameData } from '@frontier/game-data';
import { generateWorld, type BuildingView } from '@frontier/simulation';
import { describe, expect, it } from 'vitest';
import { resourceCard } from './resourceModel';

const world = generateWorld({ seed: 'resource-card', size: 'small', data: gameData });

const woodcutter = gameData.buildings.woodcutter;
const woodKinds = (() => {
  const production = woodcutter.levels[0]?.production;
  return production?.type === 'gather' ? production.nodeKinds : [];
})();
const treeId = world.nodes.findIndex((n) => woodKinds.includes(n.kind));
const tree = world.nodes[treeId]!;
const treeTile = tree.z * world.size + tree.x;

const hut = (x: number, z: number): BuildingView => ({
  id: 7,
  type: 'woodcutter',
  x,
  z,
  rotation: 0,
  level: 1,
  construction: null,
  workers: 1,
  workerTarget: 2,
  builders: 0,
  health: 100,
  maxHealth: 100,
  status: 'operating',
});

describe('resource card', () => {
  it('is empty for a tile without a resource', () => {
    const bare = world.nodeAt.findIndex((n) => n < 0);
    expect(resourceCard(world, gameData, [], {}, 'primitive', bare)).toBeNull();
  });

  it('shows what is left in a node and offers a building that gathers it', () => {
    const card = resourceCard(world, gameData, [], {}, 'primitive', treeTile)!;
    expect(card.nodeId).toBe(treeId);
    expect(card.resource).toBe('wood');
    expect(card.remaining).toBe(tree.amount);
    expect(card.initial).toBe(tree.amount);
    expect(card.harvesters).toEqual([]);
    expect(card.gatherers.map((g) => g.type)).toContain('woodcutter');

    const harvested = { [treeId]: 2500 };
    expect(resourceCard(world, gameData, [], harvested, 'primitive', treeTile)!.remaining).toBe(2);
  });

  it('lists buildings already in reach, measured as the simulation measures it', () => {
    const near = hut(tree.x, tree.z + 1);
    const card = resourceCard(world, gameData, [near], {}, 'primitive', treeTile)!;
    expect(card.harvesters).toEqual([
      { id: 7, name: woodcutter.name, workers: 1, workerTarget: 2 },
    ]);
    expect(card.gatherers.map((g) => g.type)).not.toContain('woodcutter');

    const production = woodcutter.levels[0]!.production!;
    const radius = production.type === 'gather' ? production.radius : 0;
    const far = hut(tree.x + radius + 3, tree.z);
    expect(resourceCard(world, gameData, [far], {}, 'primitive', treeTile)!.harvesters).toEqual([]);
  });
});
