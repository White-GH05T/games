import { BIOME_IDS, type GameData } from '@frontier/game-data';
import { footprintSize, type Placed } from '../buildings/buildings.js';
import type { World } from '../world/world.js';
import type { Route } from './routes.js';

/** Cost of an orthogonal step onto flat grass; a diagonal step costs 1.4 times as much. */
export const BASE_STEP = 10;

/**
 * Walking costs per tile, derived from terrain and the building layout (never stored in
 * the state, so it needs no saving). 0 means impassable: water, and the footprints of
 * buildings that are not open to walk through.
 */
export class NavGrid {
  readonly size: number;
  readonly cost: Uint8Array;
  readonly layout: string;
  /**
   * Tiles that are walkable at a price but still block diagonal steps past their corners
   * (walls raiders may break through); absent for ordinary grids.
   */
  readonly solid: Uint8Array | null;

  constructor(base: Uint8Array, size: number, layout: string, solid: Uint8Array | null = null) {
    this.size = size;
    this.cost = base;
    this.layout = layout;
    this.solid = solid;
  }

  passable(index: number): boolean {
    return (this.cost[index] as number) > 0;
  }
}

/** Terrain costs: biome movement cost, times `obstacleCost` on tiles with trees or rocks. */
export function terrainCosts(world: World, data: GameData): Uint8Array {
  const n = world.size;
  const cost = new Uint8Array(n * n);
  for (let i = 0; i < n * n; i++) {
    const biome = data.biomes[BIOME_IDS[world.biome[i] as number] as (typeof BIOME_IDS)[number]];
    if (!biome.passable) continue;
    let c = biome.movementCost * BASE_STEP;
    const nodeId = world.nodeAt[i] as number;
    const node = nodeId >= 0 ? world.nodes[nodeId] : undefined;
    if (node && data.nodeKinds[node.kind].blocking) c *= data.survivors.obstacleCost;
    cost[i] = Math.min(255, Math.max(1, Math.round(c)));
  }
  return cost;
}

export function buildNavGrid(
  world: World,
  data: GameData,
  terrain: Uint8Array,
  buildings: readonly Placed[],
  /** Identifies the layout, so the grid can be reused until it changes. */
  layout: string,
): NavGrid {
  const n = world.size;
  const cost = terrain.slice();
  for (const b of buildings) {
    const def = data.buildings[b.type];
    if (def.walkable) continue;
    const { w, d } = footprintSize(def, b.rotation);
    for (let z = Math.max(0, b.z); z < Math.min(n, b.z + d); z++) {
      for (let x = Math.max(0, b.x); x < Math.min(n, b.x + w); x++) cost[z * n + x] = 0;
    }
  }
  return new NavGrid(cost, n, layout);
}

/** Tiles a walk may end on: a rectangle, inclusive. */
export interface GoalRect {
  readonly x0: number;
  readonly z0: number;
  readonly x1: number;
  readonly z1: number;
}

export interface PathResult {
  /** Tile indices from the start tile to a goal tile, or null if none was reachable. */
  readonly path: number[] | null;
  /** Nodes expanded, counted against the per-tick budget. */
  readonly expanded: number;
}

const NEIGHBOURS = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
  [1, 1],
  [1, -1],
  [-1, 1],
  [-1, -1],
] as const;

/**
 * Min-heap of (priority, index) pairs. Priorities are captured when pushed, so a node can
 * be queued again with a better cost (stale entries are skipped when popped). Ties go to
 * the lower index, keeping searches deterministic.
 */
class OpenList {
  private keys: number[] = [];
  private items: number[] = [];

  get size(): number {
    return this.items.length;
  }

  clear(): void {
    this.keys.length = 0;
    this.items.length = 0;
  }

  private less(a: number, b: number): boolean {
    const ka = this.keys[a] as number;
    const kb = this.keys[b] as number;
    return ka < kb || (ka === kb && (this.items[a] as number) < (this.items[b] as number));
  }

  private swap(a: number, b: number): void {
    const { keys, items } = this;
    [keys[a], keys[b]] = [keys[b] as number, keys[a] as number];
    [items[a], items[b]] = [items[b] as number, items[a] as number];
  }

  push(index: number, priority: number): void {
    this.keys.push(priority);
    this.items.push(index);
    let i = this.items.length - 1;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (!this.less(i, parent)) break;
      this.swap(i, parent);
      i = parent;
    }
  }

  pop(): number {
    const top = this.items[0] as number;
    const last = this.items.length - 1;
    this.swap(0, last);
    this.keys.pop();
    this.items.pop();
    let i = 0;
    for (;;) {
      const l = i * 2 + 1;
      const r = l + 1;
      let smallest = i;
      if (l < this.items.length && this.less(l, smallest)) smallest = l;
      if (r < this.items.length && this.less(r, smallest)) smallest = r;
      if (smallest === i) break;
      this.swap(i, smallest);
      i = smallest;
    }
    return top;
  }
}

/**
 * Reusable A* search over a grid. Scratch arrays are allocated once per grid size and
 * reset lazily with a search stamp, so a search costs only the nodes it touches.
 */
export class Pathfinder {
  private size = 0;
  private stamp = 0;
  private seen = new Uint32Array(0);
  private closed = new Uint32Array(0);
  private g = new Float64Array(0);
  private parent = new Int32Array(0);
  private readonly open = new OpenList();

  private ensure(size: number): void {
    if (size === this.size) return;
    const cells = size * size;
    this.size = size;
    this.stamp = 0;
    this.seen = new Uint32Array(cells);
    this.closed = new Uint32Array(cells);
    this.g = new Float64Array(cells);
    this.parent = new Int32Array(cells);
  }

  /**
   * Cheapest path from `start` to any passable tile in `goal`. The start tile may itself
   * be impassable (a survivor standing in a new building's footprint walks out of it).
   * Diagonal steps may not cut corners. Gives up after `maxNodes` expansions.
   */
  find(grid: NavGrid, start: number, goal: GoalRect, maxNodes: number): PathResult {
    this.ensure(grid.size);
    this.stamp++;
    const n = grid.size;
    const { cost, solid } = grid;
    const blocks = (i: number): boolean => cost[i] === 0 || (solid !== null && solid[i] === 1);
    const { seen, closed, g, parent, open } = this;
    const stamp = this.stamp;
    const heuristic = (index: number): number => {
      const x = index % n;
      const z = (index - x) / n;
      const dx = Math.max(goal.x0 - x, 0, x - goal.x1);
      const dz = Math.max(goal.z0 - z, 0, z - goal.z1);
      return BASE_STEP * (dx + dz) - 6 * Math.min(dx, dz);
    };
    const inGoal = (index: number): boolean => {
      const x = index % n;
      const z = (index - x) / n;
      return x >= goal.x0 && x <= goal.x1 && z >= goal.z0 && z <= goal.z1;
    };
    open.clear();
    seen[start] = stamp;
    g[start] = 0;
    parent[start] = -1;
    open.push(start, heuristic(start));
    let expanded = 0;
    while (open.size > 0) {
      const current = open.pop();
      if (closed[current] === stamp) continue;
      closed[current] = stamp;
      if (inGoal(current) && (current === start ? grid.passable(current) : true)) {
        const path: number[] = [];
        for (let i = current; i !== -1; i = parent[i] as number) path.push(i);
        return { path: path.reverse(), expanded };
      }
      if (++expanded > maxNodes) break;
      const cx = current % n;
      const cz = (current - cx) / n;
      for (const [dx, dz] of NEIGHBOURS) {
        const nx = cx + dx;
        const nz = cz + dz;
        if (nx < 0 || nz < 0 || nx >= n || nz >= n) continue;
        const next = nz * n + nx;
        const c = cost[next] as number;
        if (c === 0 || closed[next] === stamp) continue;
        const diagonal = dx !== 0 && dz !== 0;
        if (diagonal && (blocks(cz * n + nx) || blocks(nz * n + cx))) continue;
        const tentative = (g[current] as number) + (diagonal ? c * 1.4 : c);
        if (seen[next] === stamp && tentative >= (g[next] as number)) continue;
        seen[next] = stamp;
        g[next] = tentative;
        parent[next] = current;
        open.push(next, tentative + heuristic(next));
      }
    }
    return { path: null, expanded };
  }
}

/**
 * Turns a tile path into a timed route from `from` (milli-tiles): through tile centres
 * (straight runs over equal ground merged), ending at `spot`, or at the last tile's centre
 * shifted by `offset`. Each step takes longer on rough ground, in proportion to the tile's
 * walking cost. Returns no route when the walk takes no time, with where it ends.
 */
export function timedRoute(
  from: { x: number; z: number },
  path: readonly number[],
  spot: { x: number; z: number } | null,
  grid: NavGrid,
  tick: number,
  tilesPerHour: number,
  offset: { dx: number; dz: number },
  data: GameData,
): { route: Route | null; end: { x: number; z: number } } {
  const n = grid.size;
  const ticksPerHour = 3600 / data.timing.gameSecondsPerTick;
  const speed = (tilesPerHour * 1000) / ticksPerHour;
  const points = [from.x, from.z];
  const times = [0];
  let lastDir = '';
  let lastCost = -1;
  const add = (x: number, z: number, cost: number, dir: string): void => {
    const px = points[points.length - 2] as number;
    const pz = points[points.length - 1] as number;
    const dist = Math.sqrt((x - px) ** 2 + (z - pz) ** 2);
    const dt = Math.round((dist * Math.max(cost, BASE_STEP) * 1000) / (BASE_STEP * speed));
    const elapsed = (times[times.length - 1] as number) + dt;
    if (dir !== '' && dir === lastDir && cost === lastCost && points.length > 2) {
      points[points.length - 2] = x;
      points[points.length - 1] = z;
      times[times.length - 1] = elapsed;
    } else {
      points.push(x, z);
      times.push(elapsed);
    }
    lastDir = dir;
    lastCost = cost;
  };
  for (let i = 1; i < path.length; i++) {
    const tile = path[i] as number;
    const prev = path[i - 1] as number;
    const x = tile % n;
    const z = (tile - x) / n;
    const dir = `${x - (prev % n)},${z - Math.floor(prev / n)}`;
    add(x * 1000 + 500, z * 1000 + 500, grid.cost[tile] as number, dir);
  }
  const last = path[path.length - 1] as number;
  const lastCostHere = grid.cost[last] as number;
  const end = spot ?? {
    x: (last % n) * 1000 + 500 + offset.dx,
    z: Math.floor(last / n) * 1000 + 500 + offset.dz,
  };
  add(end.x, end.z, lastCostHere, '');
  const total = times[times.length - 1] as number;
  if (total === 0) return { route: null, end };
  return {
    route: { start: tick, points, times, arrive: tick + Math.ceil(total / 1000) },
    end,
  };
}
