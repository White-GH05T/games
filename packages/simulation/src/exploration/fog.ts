import type { GameData } from '@frontier/game-data';
import { footprintSize, levelDef, type Building } from '../buildings/buildings.js';
import type { SimEvent } from '../events.js';
import { positionAt } from '../survivors/routes.js';
import type { Survivor } from '../survivors/survivors.js';
import type { World } from '../world/world.js';

/**
 * The fog of war: which tiles the settlement has seen. Kept as a bitset of 32-bit words
 * (tile `i` is bit `i & 31` of word `i >> 5`) so it stays small in saves and snapshots.
 * Once seen, a tile stays explored.
 */
export interface ExplorationState {
  /** Explored bits; empty until the simulation first reveals the start (old saves too). */
  words: number[];
  /** Explored tiles in total. */
  count: number;
  /** Building layout last revealed around (see `layoutKey`). */
  layout: string;
}

export const createExplorationState = (): ExplorationState => ({
  words: [],
  count: 0,
  layout: '',
});

/** Whether tile `index` has been explored, from a bitset of words. */
export const exploredIn = (words: readonly number[], index: number): boolean =>
  (((words[index >> 5] ?? 0) >>> (index & 31)) & 1) === 1;

export const isExplored = (state: ExplorationState, index: number): boolean =>
  exploredIn(state.words, index);

/** Receives the indices of tiles explored for the first time. */
export type RevealSink = (tiles: readonly number[]) => void;

/**
 * Marks every tile whose centre lies within `radius` tiles of (x, z) (tile coordinates,
 * fractions allowed) as explored. Returns the tiles that were new.
 */
export function revealDisc(
  state: ExplorationState,
  world: World,
  x: number,
  z: number,
  radius: number,
): number[] {
  const n = world.size;
  if (state.words.length === 0) state.words = new Array<number>(Math.ceil((n * n) / 32)).fill(0);
  const fresh: number[] = [];
  const r2 = radius * radius;
  const x0 = Math.max(0, Math.floor(x - radius));
  const x1 = Math.min(n - 1, Math.floor(x + radius));
  const z0 = Math.max(0, Math.floor(z - radius));
  const z1 = Math.min(n - 1, Math.floor(z + radius));
  for (let tz = z0; tz <= z1; tz++) {
    const dz = tz + 0.5 - z;
    for (let tx = x0; tx <= x1; tx++) {
      const dx = tx + 0.5 - x;
      if (dx * dx + dz * dz > r2) continue;
      const i = tz * n + tx;
      const w = i >> 5;
      const bit = 1 << (i & 31);
      const word = state.words[w] as number;
      if ((word & bit) !== 0) continue;
      state.words[w] = word | bit;
      fresh.push(i);
    }
  }
  state.count += fresh.length;
  return fresh;
}

/** How far a building sees, from the centre of its footprint. */
export function buildingSight(
  building: Pick<Building, 'type' | 'x' | 'z' | 'rotation' | 'level'>,
  data: GameData,
): { x: number; z: number; r: number } {
  const def = data.buildings[building.type];
  const { w, d } = footprintSize(def, building.rotation);
  // A site still going up sees as far as its first level will.
  const level = levelDef(def, Math.max(1, building.level));
  const sight = level?.sight ?? data.exploration.buildingSight;
  return { x: building.x + w / 2, z: building.z + d / 2, r: sight + Math.max(w, d) / 2 };
}

/** Where a survivor is at `tick`, in tile coordinates. */
export function survivorTile(s: Survivor, tick: number): { x: number; z: number } {
  const at = s.route ? positionAt(s.route, tick) : { x: s.x, z: s.z };
  return { x: at.x / 1000, z: at.z / 1000 };
}

/** Changes when buildings are added, removed, upgraded or finished. */
export const layoutKey = (buildings: readonly Building[]): string =>
  buildings.map((b) => `${b.id}.${b.level}`).join(',');

/**
 * Points of interest by tile, so newly explored tiles can report what they hold. Built
 * once per world.
 */
const poiTiles = new WeakMap<World, Map<number, number>>();

function poisByTile(world: World): Map<number, number> {
  let map = poiTiles.get(world);
  if (!map) {
    map = new Map(world.pois.map((p) => [p.z * world.size + p.x, p.id]));
    poiTiles.set(world, map);
  }
  return map;
}

/** Events for points of interest among newly explored tiles. */
export function sightings(world: World, tiles: readonly number[], tick: number): SimEvent[] {
  const pois = poisByTile(world);
  const events: SimEvent[] = [];
  for (const i of tiles) {
    const id = pois.get(i);
    if (id === undefined) continue;
    const poi = world.pois[id];
    if (poi)
      events.push({ type: 'poiSighted', tick, poi: poi.id, kind: poi.kind, x: poi.x, z: poi.z });
  }
  return events;
}
