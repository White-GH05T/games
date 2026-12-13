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
 * Builds a chunk of flat-shaded terrain: four vertices per tile so every tile has its own
 * colour and facet normal (the low-poly look), two triangles per tile.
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
      // Facet normal from the tile's average gradient.
      const gx = (h10 - h00 + h11 - h01) / 2;
      const gz = (h01 - h00 + h11 - h10) / 2;
      const len = Math.hypot(gx, 1, gz);
      for (let k = 0; k < 4; k++) normals.set([-gx / len, 1 / len, -gz / len], v + k * 3);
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

/** Vertex colours for a chunk; recomputed when the season (palette) changes. */
export function terrainChunkColors(
  world: World,
  chunkX: number,
  chunkZ: number,
  palette: readonly Rgb[],
): Float32Array {
  const colors = new Float32Array(CHUNK_SIZE * CHUNK_SIZE * 16);
  const row = world.size + 1;
  let o = 0;
  for (let lz = 0; lz < CHUNK_SIZE; lz++) {
    for (let lx = 0; lx < CHUNK_SIZE; lx++) {
      const x = chunkX * CHUNK_SIZE + lx;
      const z = chunkZ * CHUNK_SIZE + lz;
      const i = z * world.size + x;
      const color = palette[world.biome[i] as number] ?? ([1, 0, 1] as Rgb);
      const c = z * row + x;
      const slope =
        Math.max(
          world.corners[c] as number,
          world.corners[c + 1] as number,
          world.corners[c + row] as number,
          world.corners[c + row + 1] as number,
        ) -
        Math.min(
          world.corners[c] as number,
          world.corners[c + 1] as number,
          world.corners[c + row] as number,
          world.corners[c + row + 1] as number,
        );
      // Subtle per-tile variation, brighter highlands, darker steep faces.
      const shade =
        0.94 +
        tileNoise(x, z) * 0.1 +
        ((world.elevation[i] as number) - 0.4) * 0.15 -
        Math.min(slope * 4, 0.25);
      for (let k = 0; k < 4; k++) {
        colors[o++] = color[0] * shade;
        colors[o++] = color[1] * shade;
        colors[o++] = color[2] * shade;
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
