import { BIOME_IDS, type BiomeId } from '@frontier/game-data';
import type { World } from '@frontier/simulation';
import { tileNoise, type Rgb } from './palette';

/** Render chunk edge length in tiles. World sizes are multiples of this. */
export const CHUNK_SIZE = 32;

/** Vertices per tile: two triangles, each with its own corners so each keeps its facet. */
export const VERTICES_PER_TILE = 6;

/**
 * Corner of the tile (dx, dz) for each of a tile's six vertices. Triangles are wound
 * clockwise from above (Babylon's left-handed default, as in CreateGround) and split
 * along the (x+1, z)–(x, z+1) diagonal.
 */
const TRIANGLE_CORNERS: readonly (readonly [number, number])[] = [
  [1, 0],
  [1, 1],
  [0, 1],
  [0, 0],
  [1, 0],
  [0, 1],
];

export interface ChunkGeometry {
  positions: Float32Array;
  normals: Float32Array;
  colors: Float32Array;
  uvs: Float32Array;
  indices: Uint32Array;
}

/** World units per repeat of the ground detail texture. */
export const DETAIL_TILES = 5;

/**
 * Builds a chunk of low-poly terrain: two flat-shaded triangles per tile, so slopes catch
 * the light facet by facet, with colours blended smoothly from corner to corner.
 */
export function buildTerrainChunk(
  world: World,
  chunkX: number,
  chunkZ: number,
  palette: readonly Rgb[],
  explored?: Uint8Array,
  trodden?: Float32Array,
): ChunkGeometry {
  const tiles = CHUNK_SIZE * CHUNK_SIZE;
  const vertices = tiles * VERTICES_PER_TILE;
  const positions = new Float32Array(vertices * 3);
  const normals = new Float32Array(vertices * 3);
  const uvs = new Float32Array(vertices * 2);
  const indices = new Uint32Array(vertices);
  const row = world.size + 1;
  const hs = world.heightScale;
  let p = 0;
  let u = 0;
  for (let lz = 0; lz < CHUNK_SIZE; lz++) {
    for (let lx = 0; lx < CHUNK_SIZE; lx++) {
      const x = chunkX * CHUNK_SIZE + lx;
      const z = chunkZ * CHUNK_SIZE + lz;
      for (let tri = 0; tri < 2; tri++) {
        const base = p;
        for (let k = 0; k < 3; k++) {
          const [dx, dz] = TRIANGLE_CORNERS[tri * 3 + k] as readonly [number, number];
          const cx = x + dx;
          const cz = z + dz;
          positions[p] = cx;
          positions[p + 1] = (world.corners[cz * row + cx] as number) * hs;
          positions[p + 2] = cz;
          uvs[u++] = cx / DETAIL_TILES;
          uvs[u++] = cz / DETAIL_TILES;
          p += 3;
        }
        // Facet normal: cross product of the triangle's edges, pointing up.
        const ax = positions[base + 3]! - positions[base]!;
        const ay = positions[base + 4]! - positions[base + 1]!;
        const az = positions[base + 5]! - positions[base + 2]!;
        const bx = positions[base + 6]! - positions[base]!;
        const by = positions[base + 7]! - positions[base + 1]!;
        const bz = positions[base + 8]! - positions[base + 2]!;
        let nx = ay * bz - az * by;
        let ny = az * bx - ax * bz;
        let nz = ax * by - ay * bx;
        if (ny < 0) {
          nx = -nx;
          ny = -ny;
          nz = -nz;
        }
        const len = Math.hypot(nx, ny, nz) || 1;
        for (let k = 0; k < 3; k++) {
          normals[base + k * 3] = nx / len;
          normals[base + k * 3 + 1] = ny / len;
          normals[base + k * 3 + 2] = nz / len;
        }
      }
    }
  }
  for (let i = 0; i < vertices; i++) indices[i] = i;
  return {
    positions,
    normals,
    colors: terrainChunkColors(world, chunkX, chunkZ, palette, explored, trodden),
    uvs,
    indices,
  };
}

/** Colour of land no one has explored yet: a cool mist over a faint hint of the land. */
export const FOG_COLOR: Rgb = [0.13, 0.155, 0.16];

/**
 * How much of a tile corner is explored, 0–1: the share of the (up to four) tiles that
 * meet there. Blending by corner gives the fog a soft edge one tile wide.
 */
export function cornerExplored(explored: Uint8Array, size: number, x: number, z: number): number {
  let seen = 0;
  let total = 0;
  for (let tz = z - 1; tz <= z; tz++) {
    if (tz < 0 || tz >= size) continue;
    for (let tx = x - 1; tx <= x; tx++) {
      if (tx < 0 || tx >= size) continue;
      total++;
      seen += explored[tz * size + tx] as number;
    }
  }
  return total === 0 ? 0 : seen / total;
}

const BIOME_INDEX = Object.fromEntries(BIOME_IDS.map((id, i) => [id, i])) as Record<
  BiomeId,
  number
>;
const GRASSY = new Set<number>(
  (['grassland', 'meadow', 'marsh', 'forest', 'pineForest'] as const).map((b) => BIOME_INDEX[b]),
);
const WATER = new Set<number>([BIOME_INDEX.lake, BIOME_INDEX.river]);
const FOREST = new Set<number>([BIOME_INDEX.forest, BIOME_INDEX.pineForest]);

/** Ground under water: dark, silty, a little green. */
const RIVER_BED: Rgb = [0.24, 0.27, 0.2];
/** Wet earth along the water's edge. */
const WET_BANK: Rgb = [0.42, 0.37, 0.25];
/** Bare rock on steep faces and cliffs. */
const ROCK: Rgb = [0.47, 0.47, 0.43];
/** Trodden earth of paths and yards. */
const DIRT: Rgb = [0.6, 0.47, 0.3];
const DIRT_DARK: Rgb = [0.5, 0.38, 0.24];
const GRASS_GRADE: Rgb = [0.36, 0.48, 0.22];
/** Sun-dried patches in open grass. */
const DRY_GRASS: Rgb = [0.6, 0.62, 0.32];
/** Leaf litter and shade on the forest floor. */
const FOREST_FLOOR: Rgb = [0.3, 0.38, 0.22];

/** Smooth value noise in [0, 1) over a lattice `scale` tiles apart. */
export function valueNoise(x: number, z: number, scale: number, salt = 0): number {
  const fx = x / scale;
  const fz = z / scale;
  const ix = Math.floor(fx);
  const iz = Math.floor(fz);
  const tx = fx - ix;
  const tz = fz - iz;
  const sx = tx * tx * (3 - 2 * tx);
  const sz = tz * tz * (3 - 2 * tz);
  const o = salt * 7919;
  const a = tileNoise(ix + o, iz);
  const b = tileNoise(ix + 1 + o, iz);
  const c = tileNoise(ix + o, iz + 1);
  const d = tileNoise(ix + 1 + o, iz + 1);
  return (a + (b - a) * sx) * (1 - sz) + (c + (d - c) * sx) * sz;
}

type Rgb3 = [number, number, number];

const lerp = (out: Rgb3, c: Rgb, t: number) => {
  out[0] += (c[0] - out[0]) * t;
  out[1] += (c[1] - out[1]) * t;
  out[2] += (c[2] - out[2]) * t;
};

/**
 * Colour of the ground at a tile corner (fully explored): the blend of the biomes that
 * meet there, varied by large soft patches, rock on steep ground, wet banks by the water
 * and bare earth where the settlement walks.
 */
export function cornerColor(
  world: World,
  palette: readonly Rgb[],
  x: number,
  z: number,
  trodden?: Float32Array,
): [number, number, number] {
  const n = world.size;
  const row = n + 1;
  const hs = world.heightScale;
  const out: Rgb3 = [0, 0, 0];
  let count = 0;
  let water = 0;
  let grassy = 0;
  let forest = 0;
  let maxRise = 0;
  for (let tz = z - 1; tz <= z; tz++) {
    if (tz < 0 || tz >= n) continue;
    for (let tx = x - 1; tx <= x; tx++) {
      if (tx < 0 || tx >= n) continue;
      const b = world.biome[tz * n + tx] as number;
      const c = WATER.has(b) ? RIVER_BED : (palette[b] ?? ([1, 0, 1] as Rgb));
      out[0] += c[0];
      out[1] += c[1];
      out[2] += c[2];
      count++;
      if (WATER.has(b)) water++;
      if (GRASSY.has(b)) grassy++;
      if (FOREST.has(b)) forest++;
      const k = tz * row + tx;
      const h0 = world.corners[k] as number;
      const h1 = world.corners[k + 1] as number;
      const h2 = world.corners[k + row] as number;
      const h3 = world.corners[k + row + 1] as number;
      const rise = (Math.max(h0, h1, h2, h3) - Math.min(h0, h1, h2, h3)) * hs;
      if (rise > maxRise) maxRise = rise;
    }
  }
  out[0] /= count;
  out[1] /= count;
  out[2] /= count;

  const grass = grassy / count;
  // Open grass is authored bright for the minimap; on the ground it is muted towards a
  // deeper olive so the buildings and paths stand out against it.
  if (grass > 0) lerp(out, GRASS_GRADE, 0.3 * grass);
  // Large soft patches: lush hollows, sun-dried rises.
  const patch = valueNoise(x, z, 9, 1);
  const detail = valueNoise(x, z, 3, 2);
  if (grass > 0) {
    lerp(out, DRY_GRASS, Math.max(0, patch - 0.55) * 0.55 * grass);
    if (forest > 0) lerp(out, FOREST_FLOOR, 0.25 * (forest / count));
  }
  const shade = 0.9 + patch * 0.12 + detail * 0.08 + (tileNoise(x, z) - 0.5) * 0.04;
  out[0] *= shade;
  out[1] *= shade;
  out[2] *= shade;

  // Steep faces show bare rock, cliffs most of all; banks carved by water stay earthy.
  const rock = water > 0 ? 0 : Math.min(1, Math.max(0, (maxRise - 0.6) / 0.9));
  if (rock > 0) lerp(out, ROCK, rock * 0.85);
  // The ring of land where water meets it is darker, wet earth.
  if (water > 0 && water < count) lerp(out, WET_BANK, 0.45);

  const worn = trodden ? (trodden[z * row + x] as number) : 0;
  if (worn > 0 && water === 0) {
    lerp(out, detail > 0.5 ? DIRT : DIRT_DARK, Math.min(1, worn * (0.85 + detail * 0.2)));
  }
  return out;
}

/** Ground colour of unexplored land with the given (explored) colour beneath the mist. */
export function fogged(color: readonly number[], x: number, z: number): Rgb {
  const lum = (color[0]! + color[1]! + color[2]!) / 3;
  const dim = 0.85 + valueNoise(x, z, 6, 5) * 0.3;
  return [
    (FOG_COLOR[0] + lum * 0.22) * dim,
    (FOG_COLOR[1] + lum * 0.24) * dim,
    (FOG_COLOR[2] + lum * 0.22) * dim,
  ];
}

/**
 * Vertex colours for a chunk; recomputed when the season (palette) changes, the fog of
 * war lifts in or beside it, or the settlement's paths change. Without `explored`,
 * everything is shown.
 */
export function terrainChunkColors(
  world: World,
  chunkX: number,
  chunkZ: number,
  palette: readonly Rgb[],
  explored?: Uint8Array,
  trodden?: Float32Array,
): Float32Array {
  const side = CHUNK_SIZE + 1;
  // Each corner's colour once, then copied to every vertex that uses it.
  const grid = new Float32Array(side * side * 3);
  for (let lz = 0; lz < side; lz++) {
    for (let lx = 0; lx < side; lx++) {
      const x = chunkX * CHUNK_SIZE + lx;
      const z = chunkZ * CHUNK_SIZE + lz;
      let c: readonly number[] = cornerColor(world, palette, x, z, trodden);
      if (explored) {
        const f = cornerExplored(explored, world.size, x, z);
        if (f < 1) {
          const fog = fogged(c, x, z);
          c = [
            fog[0] + (c[0]! - fog[0]) * f,
            fog[1] + (c[1]! - fog[1]) * f,
            fog[2] + (c[2]! - fog[2]) * f,
          ];
        }
      }
      grid.set(c, (lz * side + lx) * 3);
    }
  }
  const colors = new Float32Array(CHUNK_SIZE * CHUNK_SIZE * VERTICES_PER_TILE * 4);
  let o = 0;
  for (let lz = 0; lz < CHUNK_SIZE; lz++) {
    for (let lx = 0; lx < CHUNK_SIZE; lx++) {
      for (const [dx, dz] of TRIANGLE_CORNERS) {
        const g = ((lz + dz) * side + lx + dx) * 3;
        colors[o++] = grid[g]!;
        colors[o++] = grid[g + 1]!;
        colors[o++] = grid[g + 2]!;
        colors[o++] = 1;
      }
    }
  }
  return colors;
}

/**
 * Builds the vertical "diorama" skirt around the map edge, from the terrain edge down to
 * `bottom`, so the world reads as a solid block rather than a floating sheet.
 */
export function buildSkirt(
  world: World,
  bottom: number,
): { positions: Float32Array; indices: Uint32Array } {
  const n = world.size;
  const row = n + 1;
  const hs = world.heightScale;
  const positions: number[] = [];
  const indices: number[] = [];
  const edge = (points: [number, number][], flip: boolean) => {
    for (let k = 0; k < points.length - 1; k++) {
      const [x0, z0] = points[k] as [number, number];
      const [x1, z1] = points[k + 1] as [number, number];
      const h0 = (world.corners[z0 * row + x0] as number) * hs;
      const h1 = (world.corners[z1 * row + x1] as number) * hs;
      const b = positions.length / 3;
      positions.push(x0, h0, z0, x1, h1, z1, x0, bottom, z0, x1, bottom, z1);
      if (flip) indices.push(b, b + 2, b + 1, b + 1, b + 2, b + 3);
      else indices.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
    }
  };
  const south: [number, number][] = [];
  const north: [number, number][] = [];
  const west: [number, number][] = [];
  const east: [number, number][] = [];
  for (let k = 0; k <= n; k++) {
    south.push([k, 0]);
    north.push([k, n]);
    west.push([0, k]);
    east.push([n, k]);
  }
  edge(south, false);
  edge(north, true);
  edge(west, true);
  edge(east, false);
  return { positions: Float32Array.from(positions), indices: Uint32Array.from(indices) };
}
