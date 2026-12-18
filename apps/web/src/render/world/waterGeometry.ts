import type { World } from '@frontier/simulation';
import { CHUNK_SIZE } from './terrainGeometry';
import type { Rgb } from './palette';

/** Height of the water surface above its level, for z-fighting margin. */
export const WATER_OFFSET = 0.02;

const DEEP: Rgb = [0.07, 0.25, 0.4];
const SHALLOW: Rgb = [0.16, 0.5, 0.58];
const EDGE: Rgb = [0.45, 0.74, 0.74];
const FOAM: Rgb = [0.9, 0.96, 0.95];

export interface WaterGeometry {
  positions: Float32Array;
  colors: Float32Array;
  uvs: Float32Array;
  normals: Float32Array;
  indices: Uint32Array;
}

/** Water colour and opacity for a depth below the surface (world units, < 0 above it). */
export function waterShade(depth: number, rapids: number): [number, number, number, number] {
  let c: Rgb;
  let alpha: number;
  if (depth <= 0) {
    c = FOAM;
    alpha = 0.95;
  } else if (depth < 0.12) {
    const t = depth / 0.12;
    c = mixRgb(FOAM, EDGE, t);
    alpha = 0.9 - 0.15 * t;
  } else if (depth < 0.45) {
    const t = (depth - 0.12) / 0.33;
    c = mixRgb(EDGE, SHALLOW, t);
    alpha = 0.75 + 0.05 * t;
  } else {
    const t = Math.min(1, (depth - 0.45) / 0.8);
    c = mixRgb(SHALLOW, DEEP, t);
    alpha = 0.8 + 0.12 * t;
  }
  if (rapids > 0) {
    c = mixRgb(c, FOAM, Math.min(0.85, rapids));
    alpha = Math.max(alpha, 0.85);
  }
  return [c[0], c[1], c[2], alpha];
}

function mixRgb(a: Rgb, b: Rgb, t: number): Rgb {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

/**
 * Builds one chunk of water. The surface covers every water tile and spills one tile onto
 * the land around it, so the rising bank cuts the shoreline into the terrain's own
 * irregular shape instead of a staircase of squares. Heights are shared at corners, so
 * rivers slope smoothly downstream; colour follows the depth, foaming at the edge and
 * where the river drops quickly. Returns null when the chunk shows no water.
 */
export function buildWaterGeometry(
  world: World,
  cx: number,
  cz: number,
  explored: Uint8Array | null,
): WaterGeometry | null {
  const n = world.size;
  const row = n + 1;
  const hs = world.heightScale;
  const surface = world.waterSurface;
  const isWater = (x: number, z: number) =>
    x >= 0 && z >= 0 && x < n && z < n && (surface[z * n + x] as number) >= 0;

  // Local water level of each tile in (and one beyond) the chunk: its own surface, or for
  // land, the mean of the water beside it. NaN where there is no water near.
  const side = CHUNK_SIZE + 2;
  const level = new Float32Array(side * side).fill(Number.NaN);
  const x0 = cx * CHUNK_SIZE - 1;
  const z0 = cz * CHUNK_SIZE - 1;
  let any = false;
  for (let lz = 0; lz < side; lz++) {
    for (let lx = 0; lx < side; lx++) {
      const x = x0 + lx;
      const z = z0 + lz;
      if (x < 0 || z < 0 || x >= n || z >= n) continue;
      if (isWater(x, z)) {
        level[lz * side + lx] = (surface[z * n + x] as number) * hs;
        any = true;
        continue;
      }
      let sum = 0;
      let count = 0;
      for (let dz = -1; dz <= 1; dz++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (isWater(x + dx, z + dz)) {
            sum += (surface[(z + dz) * n + x + dx] as number) * hs;
            count++;
          }
        }
      }
      if (count > 0) level[lz * side + lx] = sum / count;
    }
  }
  if (!any) return null;

  // Corner levels: the mean of the levels of the tiles that meet there.
  const cside = CHUNK_SIZE + 1;
  const corner = new Float32Array(cside * cside).fill(Number.NaN);
  const rapids = new Float32Array(cside * cside);
  for (let lz = 0; lz < cside; lz++) {
    for (let lx = 0; lx < cside; lx++) {
      let sum = 0;
      let count = 0;
      let lo = Infinity;
      let hi = -Infinity;
      for (let dz = 0; dz <= 1; dz++) {
        for (let dx = 0; dx <= 1; dx++) {
          const v = level[(lz + dz) * side + lx + dx] as number;
          if (Number.isNaN(v)) continue;
          sum += v;
          count++;
          lo = Math.min(lo, v);
          hi = Math.max(hi, v);
        }
      }
      if (count === 0) continue;
      corner[lz * cside + lx] = sum / count;
      rapids[lz * cside + lx] = Math.max(0, (hi - lo - 0.12) * 2.5);
    }
  }

  const positions: number[] = [];
  const colors: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  for (let lz = 0; lz < CHUNK_SIZE; lz++) {
    for (let lx = 0; lx < CHUNK_SIZE; lx++) {
      const x = cx * CHUNK_SIZE + lx;
      const z = cz * CHUNK_SIZE + lz;
      if (Number.isNaN(level[(lz + 1) * side + lx + 1] as number)) continue;
      if (explored && explored[z * n + x] !== 1) continue;
      const b = positions.length / 3;
      for (const [dx, dz] of [
        [0, 0],
        [1, 0],
        [0, 1],
        [1, 1],
      ] as const) {
        const ci = (lz + dz) * cside + lx + dx;
        const y = corner[ci] as number;
        const ground = (world.corners[(z + dz) * row + x + dx] as number) * hs;
        positions.push(x + dx, y + WATER_OFFSET, z + dz);
        colors.push(...waterShade(y - ground, rapids[ci] as number));
        uvs.push((x + dx) / 6, (z + dz) / 6);
      }
      indices.push(b + 1, b + 3, b + 2, b, b + 1, b + 2);
    }
  }
  if (positions.length === 0) return null;
  const normals = new Float32Array(positions.length);
  for (let i = 1; i < normals.length; i += 3) normals[i] = 1;
  return {
    positions: Float32Array.from(positions),
    colors: Float32Array.from(colors),
    uvs: Float32Array.from(uvs),
    normals,
    indices: Uint32Array.from(indices),
  };
}
