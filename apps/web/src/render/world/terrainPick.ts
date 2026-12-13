import { terrainHeightAt, type World } from '@frontier/simulation';

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

/** Height of the visible surface (water or terrain) at a world position. */
export function surfaceHeightAt(world: World, x: number, z: number): number {
  const terrain = terrainHeightAt(world, x, z);
  const tx = Math.floor(x);
  const tz = Math.floor(z);
  if (tx < 0 || tz < 0 || tx >= world.size || tz >= world.size) return terrain;
  const water = world.waterSurface[tz * world.size + tx] as number;
  return water >= 0 ? Math.max(terrain, water * world.heightScale) : terrain;
}

/**
 * Intersects a ray with the visible surface by marching through the map's bounding box
 * and refining the first crossing by bisection. Returns the hit point or null.
 */
export function pickSurface(world: World, origin: Vec3, direction: Vec3, step = 0.25): Vec3 | null {
  const n = world.size;
  const maxY = world.heightScale + 1;
  // Clip the ray against the box [0, n] × [-1, maxY] × [0, n] (slab method).
  let tMin = 0;
  let tMax = Infinity;
  const axes: [number, number, number, number][] = [
    [origin.x, direction.x, 0, n],
    [origin.y, direction.y, -1, maxY],
    [origin.z, direction.z, 0, n],
  ];
  for (const [o, d, lo, hi] of axes) {
    if (Math.abs(d) < 1e-12) {
      if (o < lo || o > hi) return null;
      continue;
    }
    let t0 = (lo - o) / d;
    let t1 = (hi - o) / d;
    if (t0 > t1) [t0, t1] = [t1, t0];
    tMin = Math.max(tMin, t0);
    tMax = Math.min(tMax, t1);
    if (tMin > tMax) return null;
  }

  const len = Math.hypot(direction.x, direction.y, direction.z) || 1;
  const dt = step / len;
  const at = (t: number): Vec3 => ({
    x: origin.x + direction.x * t,
    y: origin.y + direction.y * t,
    z: origin.z + direction.z * t,
  });
  const above = (t: number): boolean => {
    const p = at(t);
    return p.y > surfaceHeightAt(world, p.x, p.z);
  };

  let prev = tMin;
  if (!above(prev)) return at(prev);
  for (let t = tMin + dt; t <= tMax + dt; t += dt) {
    const tc = Math.min(t, tMax);
    if (!above(tc)) {
      let lo = prev;
      let hi = tc;
      for (let k = 0; k < 16; k++) {
        const mid = (lo + hi) / 2;
        if (above(mid)) lo = mid;
        else hi = mid;
      }
      return at(hi);
    }
    prev = tc;
    if (tc === tMax) break;
  }
  return null;
}

/** Tile index under a ray, or null when the ray misses the map. */
export function pickTile(world: World, origin: Vec3, direction: Vec3): number | null {
  const hit = pickSurface(world, origin, direction);
  if (!hit) return null;
  const x = Math.min(world.size - 1, Math.max(0, Math.floor(hit.x)));
  const z = Math.min(world.size - 1, Math.max(0, Math.floor(hit.z)));
  return z * world.size + x;
}
