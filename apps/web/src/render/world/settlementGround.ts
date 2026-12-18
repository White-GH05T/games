/**
 * Trodden ground around the settlement: bare earth in front of every building and dirt
 * tracks linking them, like the worn paths of a real camp. Render-only and derived from
 * where buildings stand, so it needs no saving and is the same on every client.
 */

/** A building's footprint as the ground sees it. */
export interface GroundSite {
  x: number;
  z: number;
  w: number;
  d: number;
  /** Camps get a wide yard; fields keep their soil; walls get no paths at all. */
  kind: 'camp' | 'building' | 'field' | 'wall';
}

/** Longest track drawn between two buildings, in tiles. */
const MAX_TRACK = 48;
/** Half-width of a track, in tiles. */
const TRACK_RADIUS = 0.85;

const smooth = (t: number): number => {
  const c = Math.min(1, Math.max(0, t));
  return c * c * (3 - 2 * c);
};

function hash(a: number, b: number): number {
  let h = Math.imul(a | 0, 374761393) ^ Math.imul(b | 0, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/**
 * How worn the ground is at every tile corner, 0 (untouched) to 1 (bare earth), as a
 * `(size + 1)²` grid laid out like `World.corners`.
 */
export function settlementGround(size: number, sites: readonly GroundSite[]): Float32Array {
  const row = size + 1;
  const mask = new Float32Array(row * row);
  const stamp = (cx: number, cz: number, radius: number, strength: number) => {
    const x0 = Math.max(0, Math.floor(cx - radius));
    const x1 = Math.min(size, Math.ceil(cx + radius));
    const z0 = Math.max(0, Math.floor(cz - radius));
    const z1 = Math.min(size, Math.ceil(cz + radius));
    for (let z = z0; z <= z1; z++) {
      for (let x = x0; x <= x1; x++) {
        const d = Math.hypot(x - cx, z - cz);
        if (d >= radius) continue;
        const v = strength * smooth(1.2 * (1 - d / radius));
        const i = z * row + x;
        if (v > (mask[i] as number)) mask[i] = v;
      }
    }
  };

  // Yards: bare earth around each building, widest at the camp.
  for (const site of sites) {
    if (site.kind === 'wall' || site.kind === 'field') continue;
    if (site.kind === 'camp') {
      stamp(site.x + site.w / 2, site.z + site.d / 2, Math.max(site.w, site.d) / 2 + 1.8, 0.95);
      continue;
    }
    const x0 = Math.max(0, site.x - 1);
    const x1 = Math.min(size, site.x + site.w + 1);
    const z0 = Math.max(0, site.z - 1);
    const z1 = Math.min(size, site.z + site.d + 1);
    for (let z = z0; z <= z1; z++) {
      for (let x = x0; x <= x1; x++) {
        const dx = Math.max(site.x - x, 0, x - (site.x + site.w));
        const dz = Math.max(site.z - z, 0, z - (site.z + site.d));
        const v = 0.75 * smooth(1 - Math.hypot(dx, dz) / 1.3);
        const i = z * row + x;
        if (v > (mask[i] as number)) mask[i] = v;
      }
    }
  }

  // Tracks: a minimum spanning tree over the buildings, so every one is reachable by the
  // shortest total length of path, each track gently curved.
  const nodes = sites
    .filter((s) => s.kind !== 'wall')
    .map((s) => ({ x: s.x + s.w / 2, z: s.z + s.d / 2 }));
  if (nodes.length < 2) return mask;
  const inTree = new Uint8Array(nodes.length);
  const best = new Float64Array(nodes.length).fill(Infinity);
  const from = new Int32Array(nodes.length).fill(-1);
  best[0] = 0;
  for (let k = 0; k < nodes.length; k++) {
    let next = -1;
    for (let i = 0; i < nodes.length; i++) {
      if (!inTree[i] && (next < 0 || (best[i] as number) < (best[next] as number))) next = i;
    }
    if (next < 0) break;
    inTree[next] = 1;
    const parent = from[next] as number;
    if (parent >= 0) track(nodes[parent]!, nodes[next]!, stamp);
    const n = nodes[next]!;
    for (let i = 0; i < nodes.length; i++) {
      if (inTree[i]) continue;
      const d = Math.hypot(nodes[i]!.x - n.x, nodes[i]!.z - n.z);
      if (d < (best[i] as number)) {
        best[i] = d;
        from[i] = next;
      }
    }
  }
  return mask;
}

function track(
  a: { x: number; z: number },
  b: { x: number; z: number },
  stamp: (x: number, z: number, r: number, s: number) => void,
): void {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const length = Math.hypot(dx, dz);
  if (length < 0.5 || length > MAX_TRACK) return;
  const px = -dz / length;
  const pz = dx / length;
  const seed = hash(Math.round(a.x * 7 + b.x * 13), Math.round(a.z * 11 + b.z * 17));
  const bend = (seed - 0.5) * 2 * Math.min(1.8, length * 0.12);
  const wiggle = (hash(Math.round(seed * 1e6), 3) - 0.5) * Math.min(0.6, length * 0.04);
  const steps = Math.ceil(length / 0.4);
  for (let k = 0; k <= steps; k++) {
    const t = k / steps;
    const off = Math.sin(Math.PI * t) * bend + Math.sin(Math.PI * 2 * t) * wiggle;
    stamp(a.x + dx * t + px * off, a.z + dz * t + pz * off, TRACK_RADIUS, 0.85);
  }
}

/** A stable key for a set of sites: the ground only changes when this does. */
export const groundKey = (sites: readonly GroundSite[]): string =>
  sites.map((s) => `${s.kind[0]}${s.x},${s.z},${s.w},${s.d}`).join(';');
