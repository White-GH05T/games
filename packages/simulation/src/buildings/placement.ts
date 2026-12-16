import {
  BUILDING_IDS,
  type AgeId,
  AGE_IDS,
  type BuildingId,
  type GameData,
} from '@frontier/game-data';
import { toMilli } from '../economy/economy.js';
import { biomeAt, inBounds, type World } from '../world/world.js';
import { footprintSize, levelDef, type Rotation } from './buildings.js';

export type PlacementProblem =
  | 'unknownBuilding'
  | 'notBuildable'
  | 'locked'
  | 'outOfBounds'
  | 'unexplored'
  | 'outsideTerritory'
  | 'terrain'
  | 'uneven'
  | 'occupied'
  | 'blocked'
  | 'pointOfInterest'
  | 'noWater'
  | 'noNodes'
  | 'poorSoil';

export type PlacementResult =
  | { readonly ok: true }
  | { readonly ok: false; readonly problem: PlacementProblem; readonly reason: string };

export interface PlacementContext {
  readonly world: World;
  readonly data: GameData;
  readonly age: AgeId;
  /** Building id per tile, 0 = free (see `buildOccupancy`). */
  readonly occupancy: Int32Array;
  /** Milli-units left in a resource node. */
  readonly nodeRemaining: (nodeId: number) => number;
  /** Whether a tile has been explored; everything counts as explored when absent. */
  readonly explored?: (tile: number) => boolean;
  /** Whether a tile is the settlement's land; everything counts as claimed when absent. */
  readonly claimed?: (tile: number) => boolean;
}

/**
 * Milli-units left in a node, given the amounts of harvested nodes (as kept by the
 * simulation and sent to clients). Untouched nodes still hold their generated amount.
 */
export function remainingIn(
  world: World,
  harvested: Readonly<Record<number, number>>,
  nodeId: number,
): number {
  const left = harvested[nodeId];
  if (left !== undefined) return left;
  const node = world.nodes[nodeId];
  return node ? toMilli(node.amount) : 0;
}

const fail = (problem: PlacementProblem, reason: string): PlacementResult => ({
  ok: false,
  problem,
  reason,
});

/**
 * Twice the squared distance from a footprint's centre to a tile's centre, in doubled
 * coordinates so that everything stays an exact integer.
 */
export function doubledDistanceSq(
  x: number,
  z: number,
  w: number,
  d: number,
  tx: number,
  tz: number,
): number {
  const dx = 2 * tx + 1 - (2 * x + w);
  const dz = 2 * tz + 1 - (2 * z + d);
  return dx * dx + dz * dz;
}

/**
 * Node ids of the given kinds with something left, within `radius` tiles of a footprint's
 * centre, nearest first (ties by id). Shared by placement and production.
 */
export function nodesInRange(
  world: World,
  nodeKinds: readonly string[],
  radius: number,
  x: number,
  z: number,
  w: number,
  d: number,
  nodeRemaining: (nodeId: number) => number,
): number[] {
  const found: { id: number; dist: number }[] = [];
  const limit = 4 * radius * radius;
  const x0 = Math.max(0, Math.floor(x + w / 2 - radius - 1));
  const z0 = Math.max(0, Math.floor(z + d / 2 - radius - 1));
  const x1 = Math.min(world.size - 1, Math.ceil(x + w / 2 + radius));
  const z1 = Math.min(world.size - 1, Math.ceil(z + d / 2 + radius));
  for (let tz = z0; tz <= z1; tz++) {
    for (let tx = x0; tx <= x1; tx++) {
      const nodeId = world.nodeAt[tz * world.size + tx] as number;
      if (nodeId < 0) continue;
      const node = world.nodes[nodeId];
      if (!node || !nodeKinds.includes(node.kind) || nodeRemaining(nodeId) <= 0) continue;
      const dist = doubledDistanceSq(x, z, w, d, tx, tz);
      if (dist <= limit) found.push({ id: nodeId, dist });
    }
  }
  found.sort((a, b) => a.dist - b.dist || a.id - b.id);
  return found.map((f) => f.id);
}

/**
 * Whether a building may be placed with its footprint's top-left tile at (x, z). The
 * simulation decides; clients run the same check to preview placement. Affordability is
 * checked separately when the order is given.
 */
export function checkPlacement(
  ctx: PlacementContext,
  type: string,
  x: number,
  z: number,
  rotation: Rotation,
): PlacementResult {
  const { world, data } = ctx;
  if (!(BUILDING_IDS as readonly string[]).includes(type)) {
    return fail('unknownBuilding', `There is no building called "${type}".`);
  }
  const def = data.buildings[type as BuildingId];
  if (!def.buildable) return fail('notBuildable', `${def.name} cannot be built.`);
  if (AGE_IDS.indexOf(def.unlockedInAge) > AGE_IDS.indexOf(ctx.age)) {
    return fail('locked', `${def.name} is not available yet.`);
  }
  const { w, d } = footprintSize(def, rotation);
  if (!inBounds(world, x, z) || !inBounds(world, x + w - 1, z + d - 1)) {
    return fail('outOfBounds', 'That is off the edge of the map.');
  }

  let lo = Infinity;
  let hi = -Infinity;
  const row = world.size + 1;
  for (let cz = z; cz <= z + d; cz++) {
    for (let cx = x; cx <= x + w; cx++) {
      const h = world.corners[cz * row + cx] as number;
      if (h < lo) lo = h;
      if (h > hi) hi = h;
    }
  }

  for (let tz = z; tz < z + d; tz++) {
    for (let tx = x; tx < x + w; tx++) {
      const i = tz * world.size + tx;
      if (ctx.explored && !ctx.explored(i)) {
        return fail('unexplored', 'No one has explored this land yet.');
      }
      if (ctx.claimed && !ctx.claimed(i)) {
        return fail(
          'outsideTerritory',
          'This land is outside your territory. Build an outpost near here to claim it.',
        );
      }
      if (ctx.occupancy[i] !== 0) return fail('occupied', 'Another building is in the way.');
      if (world.buildable[i] !== 1) {
        const biome = data.biomes[biomeAt(world, tx, tz)];
        return fail(
          'terrain',
          biome.buildable
            ? 'The ground is too steep here.'
            : `You cannot build on ${biome.name.toLowerCase()}.`,
        );
      }
      const nodeId = world.nodeAt[i] as number;
      const node = nodeId >= 0 ? world.nodes[nodeId] : undefined;
      if (node && data.nodeKinds[node.kind].blocking && ctx.nodeRemaining(nodeId) > 0) {
        return fail('blocked', `${data.nodeKinds[node.kind].name} in the way.`);
      }
    }
  }
  if (hi - lo > data.construction.maxFootprintRise) {
    return fail('uneven', 'The ground is too uneven for this building.');
  }

  for (const poi of world.pois) {
    const r2 = 4 * poi.radius * poi.radius;
    for (let tz = z; tz < z + d; tz++) {
      for (let tx = x; tx < x + w; tx++) {
        const dx = 2 * (tx - poi.x);
        const dz = 2 * (tz - poi.z);
        if (dx * dx + dz * dz <= r2) {
          return fail(
            'pointOfInterest',
            `Too close to the ${data.poiKinds[poi.kind].name.toLowerCase()}.`,
          );
        }
      }
    }
  }

  const nearWater = def.placement.nearWater;
  if (nearWater !== undefined && !waterWithin(ctx, x, z, w, d, nearWater)) {
    return fail('noWater', `Must be within ${nearWater} tiles of a river or lake.`);
  }

  const production = levelDef(def, 1)?.production;
  if (production?.type === 'farm') {
    const fertility = averageFertility(world, x, z, w, d);
    if (fertility < data.farming.minFertility) {
      return fail(
        'poorSoil',
        `The soil here is too poor to farm (${Math.round(fertility)} of the ${data.farming.minFertility} needed).`,
      );
    }
  }
  if (production?.type === 'gather') {
    const nodes = nodesInRange(
      world,
      production.nodeKinds,
      production.radius,
      x,
      z,
      w,
      d,
      ctx.nodeRemaining,
    );
    if (nodes.length === 0) {
      const names = production.nodeKinds.map((k) => data.nodeKinds[k].name.toLowerCase());
      return fail('noNodes', `No ${names.join(' or ')} within ${production.radius} tiles.`);
    }
  }
  return { ok: true };
}

/** Whether a river or lake lies within `distance` tiles of a footprint. */
export function waterWithin(
  ctx: Pick<PlacementContext, 'world' | 'data'>,
  x: number,
  z: number,
  w: number,
  d: number,
  distance: number,
): boolean {
  const { world, data } = ctx;
  for (
    let tz = Math.max(0, z - distance);
    tz <= Math.min(world.size - 1, z + d - 1 + distance);
    tz++
  ) {
    for (
      let tx = Math.max(0, x - distance);
      tx <= Math.min(world.size - 1, x + w - 1 + distance);
      tx++
    ) {
      if (data.biomes[biomeAt(world, tx, tz)].water) return true;
    }
  }
  return false;
}

/** Mean soil fertility (0–100) over a footprint. */
export function averageFertility(world: World, x: number, z: number, w: number, d: number): number {
  let total = 0;
  for (let tz = z; tz < z + d; tz++) {
    for (let tx = x; tx < x + w; tx++) total += world.fertility[tz * world.size + tx] as number;
  }
  return total / (w * d);
}

/**
 * How good a valid site is for its building: units left in the nodes a gathering building
 * would reach, soil fertility (with the irrigation bonus) for fields, otherwise 1. Used
 * to pick relocation sites and to shade the placement overlay.
 */
export function siteValue(
  ctx: PlacementContext,
  type: BuildingId,
  x: number,
  z: number,
  rotation: Rotation,
): number {
  const def = ctx.data.buildings[type];
  const production = def.levels[0]?.production;
  const { w, d } = footprintSize(def, rotation);
  if (production?.type === 'gather') {
    const nodes = nodesInRange(
      ctx.world,
      production.nodeKinds,
      production.radius,
      x,
      z,
      w,
      d,
      ctx.nodeRemaining,
    );
    let total = 0;
    for (const id of nodes) total += ctx.nodeRemaining(id);
    return Math.floor(total / 1000);
  }
  if (production?.type === 'farm') {
    const fertility = averageFertility(ctx.world, x, z, w, d);
    const irrigated = waterWithin(ctx, x, z, w, d, production.irrigationRadius);
    return Math.round(fertility * (irrigated ? production.irrigatedGrowth : 1));
  }
  return 1;
}

/**
 * The best valid site for a building within `radius` tiles of `centre`: the most value
 * (see `siteValue`) for the walk, ties broken by position. Deterministic; null if none.
 */
export function bestSite(
  ctx: PlacementContext,
  type: BuildingId,
  rotation: Rotation,
  centre: { readonly x: number; readonly z: number },
  radius: number,
): { x: number; z: number; value: number } | null {
  let best: { x: number; z: number; value: number; score: number } | null = null;
  const { w, d } = footprintSize(ctx.data.buildings[type], rotation);
  for (let z = Math.max(0, centre.z - radius); z <= centre.z + radius; z++) {
    for (let x = Math.max(0, centre.x - radius); x <= centre.x + radius; x++) {
      const distance = Math.sqrt(doubledDistanceSq(x, z, w, d, centre.x, centre.z)) / 2;
      if (distance > radius || !checkPlacement(ctx, type, x, z, rotation).ok) continue;
      const value = siteValue(ctx, type, x, z, rotation);
      const score = value / (10 + distance);
      if (!best || score > best.score) best = { x, z, value, score };
    }
  }
  return best && { x: best.x, z: best.z, value: best.value };
}
