import type { World } from '@frontier/simulation';
import { tileNoise, type Rgb } from './palette';

/** Render chunk edge length in tiles. World sizes are multiples of this. */
export const CHUNK_SIZE = 32;

export interface ChunkGeometry {
  positions: Float32Array;
  normals: Float32Array;
  colors: Float32Array;
  indices: Uint32Array;
}

/**
 * Builds a chunk of terrain: four vertices per tile (so the fog of war can lift tile by
 * tile), two triangles per tile. Normals are shared by the tiles meeting at a corner, so
 * slopes light smoothly rather than in facets, and colours blend across tile edges.
 */
export function buildTerrainChunk(
  world: World,
  chunkX: number,
  chunkZ: number,
  palette: readonly Rgb[],
): ChunkGeometry {
  const tiles = CHUNK_SIZE * CHUNK_SIZE;
  const positions = new Float32Array(tiles * 12);
  const normals = new Float32Array(tiles * 12);
  const indices = new Uint32Array(tiles * 6);
  const row = world.size + 1;
  const hs = world.heightScale;
  const height = (cx: number, cz: number) =>
    (world.corners[
      Math.min(world.size, Math.max(0, cz)) * row + Math.min(world.size, Math.max(0, cx))
    ] as number) * hs;
  const normalAt = (cx: number, cz: number, out: Float32Array, at: number) => {
    const gx = (height(cx + 1, cz) - height(cx - 1, cz)) / 2;
    const gz = (height(cx, cz + 1) - height(cx, cz - 1)) / 2;
    const len = Math.hypot(gx, 1, gz);
    out[at] = -gx / len;
    out[at + 1] = 1 / len;
    out[at + 2] = -gz / len;
  };
  let v = 0;
  let t = 0;
  for (let lz = 0; lz < CHUNK_SIZE; lz++) {
    for (let lx = 0; lx < CHUNK_SIZE; lx++) {
      const x = chunkX * CHUNK_SIZE + lx;
      const z = chunkZ * CHUNK_SIZE + lz;
      const c = z * row + x;
      const h00 = (world.corners[c] as number) * hs;
      const h10 = (world.corners[c + 1] as number) * hs;
      const h01 = (world.corners[c + row] as number) * hs;
      const h11 = (world.corners[c + row + 1] as number) * hs;
      const base = v / 3;
      positions.set([x, h00, z, x + 1, h10, z, x, h01, z + 1, x + 1, h11, z + 1], v);
      normalAt(x, z, normals, v);
      normalAt(x + 1, z, normals, v + 3);
      normalAt(x, z + 1, normals, v + 6);
      normalAt(x + 1, z + 1, normals, v + 9);
      // Babylon's default (left-handed, clockwise front faces) winding, as in CreateGround.
      indices.set([base + 1, base + 3, base + 2, base, base + 1, base + 2], t);
      v += 12;
      t += 6;
    }
  }
  return {
    positions,
    normals,
    colors: terrainChunkColors(world, chunkX, chunkZ, palette),
    indices,
  };
}

/** Colour of land no one has explored yet. */
export const FOG_COLOR: Rgb = [0.085, 0.095, 0.115];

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

/**
 * Vertex colours for a chunk; recomputed when the season (palette) changes or the fog
 * of war lifts in or beside it. Without `explored`, everything is shown.
 */
export function terrainChunkColors(
  world: World,
  chunkX: number,
  chunkZ: number,
  palette: readonly Rgb[],
  explored?: Uint8Array,
): Float32Array {
  const colors = new Float32Array(CHUNK_SIZE * CHUNK_SIZE * 16);
  const row = world.size + 1;
  const n = world.size;
  // Shaded colour of each tile; a corner takes the average of the tiles meeting there, so
  // biomes fade into each other instead of meeting in a checkerboard of squares.
  const tileColor = (x: number, z: number): Rgb => {
    const i = z * n + x;
    const color = palette[world.biome[i] as number] ?? ([1, 0, 1] as Rgb);
    const c = z * row + x;
    const a = world.corners[c] as number;
    const b = world.corners[c + 1] as number;
    const d = world.corners[c + row] as number;
    const e = world.corners[c + row + 1] as number;
    const slope = Math.max(a, b, d, e) - Math.min(a, b, d, e);
    // Brighter highlands, darker steep faces, and a little natural variation.
    // Broad patches (a few tiles across) of lusher and drier ground.
    const patches = Math.sin(x * 0.31 + z * 0.13) * Math.sin(z * 0.27 - x * 0.09) * 0.07;
    const shade =
      0.95 +
      patches +
      tileNoise(x, z) * 0.06 +
      ((world.elevation[i] as number) - 0.4) * 0.15 -
      Math.min(slope * 4, 0.25);
    return [color[0] * shade, color[1] * shade, color[2] * shade];
  };
  const span = CHUNK_SIZE + 1;
  const cornerColors = new Float32Array(span * span * 3);
  for (let cz = 0; cz < span; cz++) {
    for (let cx = 0; cx < span; cx++) {
      const x = chunkX * CHUNK_SIZE + cx;
      const z = chunkZ * CHUNK_SIZE + cz;
      let r = 0;
      let g = 0;
      let b = 0;
      let count = 0;
      for (let tz = z - 1; tz <= z; tz++) {
        if (tz < 0 || tz >= n) continue;
        for (let tx = x - 1; tx <= x; tx++) {
          if (tx < 0 || tx >= n) continue;
          const col = tileColor(tx, tz);
          r += col[0];
          g += col[1];
          b += col[2];
          count++;
        }
      }
      // Fine speckle at the corners breaks up large flat areas of one colour.
      const speckle = 0.96 + tileNoise(x * 3 + 7, z * 5 + 11) * 0.08;
      const o = (cz * span + cx) * 3;
      cornerColors[o] = (r / Math.max(1, count)) * speckle;
      cornerColors[o + 1] = (g / Math.max(1, count)) * speckle;
      cornerColors[o + 2] = (b / Math.max(1, count)) * speckle;
    }
  }
  let o = 0;
  for (let lz = 0; lz < CHUNK_SIZE; lz++) {
    for (let lx = 0; lx < CHUNK_SIZE; lx++) {
      const x = chunkX * CHUNK_SIZE + lx;
      const z = chunkZ * CHUNK_SIZE + lz;
      for (let k = 0; k < 4; k++) {
        // Vertices in the order the geometry lays them out: (x,z) (x+1,z) (x,z+1) (x+1,z+1).
        const cx = lx + (k & 1);
        const cz = lz + (k >> 1);
        const f = explored ? cornerExplored(explored, world.size, x + (k & 1), z + (k >> 1)) : 1;
        const fog = 1 - f;
        const dim = 0.9 + tileNoise(x, z) * 0.2;
        const at = (cz * span + cx) * 3;
        colors[o++] = (cornerColors[at] as number) * f + FOG_COLOR[0] * dim * fog;
        colors[o++] = (cornerColors[at + 1] as number) * f + FOG_COLOR[1] * dim * fog;
        colors[o++] = (cornerColors[at + 2] as number) * f + FOG_COLOR[2] * dim * fog;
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
