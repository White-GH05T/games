import {
  AGE_IDS,
  type AgeId,
  type BuildingId,
  type GameData,
  type ResourceId,
} from '@frontier/game-data';
import { footprintSize, remainingIn, type BuildingView, type World } from '@frontier/simulation';

/** A building type that can harvest a resource node. */
export interface Gatherer {
  type: BuildingId;
  name: string;
  /** Tiles from the building's centre it reaches. */
  radius: number;
  /** Not yet available in the settlement's age. */
  locked: boolean;
}

/** A standing building whose workers harvest this node. */
export interface Harvester {
  id: number;
  name: string;
  workers: number;
  workerTarget: number;
}

/** What the resource card shows for a node the player clicked. */
export interface ResourceCard {
  nodeId: number;
  name: string;
  resource: ResourceId;
  resourceName: string;
  /** Whole units left now. */
  remaining: number;
  /** Whole units it held when the world was made. */
  initial: number;
  /** Whether it grows back after harvesting (bushes, fish). */
  regrows: boolean;
  /** Building types that can gather it, ones already reaching it excluded. */
  gatherers: Gatherer[];
  /** Built gathering buildings that reach it. */
  harvesters: Harvester[];
}

/**
 * The resource node on a tile, how much is left in it, and how to collect it: which
 * buildings already reach it and which could be built nearby. Reaches are measured as the
 * simulation measures them, from the footprint's centre to the node tile's centre.
 */
export function resourceCard(
  world: World,
  data: GameData,
  buildings: readonly BuildingView[],
  harvested: Readonly<Record<number, number>>,
  age: AgeId,
  tile: number,
): ResourceCard | null {
  const nodeId = world.nodeAt[tile] as number;
  const node = nodeId >= 0 ? world.nodes[nodeId] : undefined;
  if (!node) return null;
  const kind = data.nodeKinds[node.kind];
  const tx = tile % world.size;
  const tz = Math.floor(tile / world.size);

  const harvesters: Harvester[] = [];
  const reaching = new Set<BuildingId>();
  for (const b of buildings) {
    const def = data.buildings[b.type];
    const production = def.levels[b.level - 1]?.production;
    if (production?.type !== 'gather' || !production.nodeKinds.includes(node.kind)) continue;
    const { w, d } = footprintSize(def, b.rotation);
    const dx = 2 * tx + 1 - (2 * b.x + w);
    const dz = 2 * tz + 1 - (2 * b.z + d);
    if (dx * dx + dz * dz > 4 * production.radius * production.radius) continue;
    reaching.add(b.type);
    harvesters.push({
      id: b.id,
      name: def.name,
      workers: b.workers,
      workerTarget: b.workerTarget,
    });
  }

  const gatherers: Gatherer[] = [];
  const ageIndex = AGE_IDS.indexOf(age);
  for (const def of Object.values(data.buildings)) {
    const production = def.levels[0]?.production;
    if (production?.type !== 'gather' || !production.nodeKinds.includes(node.kind)) continue;
    if (reaching.has(def.id)) continue;
    gatherers.push({
      type: def.id,
      name: def.name,
      radius: production.radius,
      locked: AGE_IDS.indexOf(def.unlockedInAge) > ageIndex,
    });
  }

  return {
    nodeId,
    name: kind.name,
    resource: kind.resource,
    resourceName: data.resources[kind.resource].name,
    remaining: Math.floor(remainingIn(world, harvested, nodeId) / 1000),
    initial: node.amount,
    regrows: (kind.regrowPerDay ?? 0) > 0,
    gatherers,
    harvesters,
  };
}
