import { FJORD, type MapId, type Point } from './content';

/** The land of a mission: where the rock is, for flying into and for drawing. */

export interface Island {
  x: number;
  z: number;
  /** Where the shore is, roughly. */
  r: number;
  /** Height of the middle. */
  h: number;
  /** Flat-topped, for buildings. */
  flat: boolean;
  seed: number;
}

/** The carrier lies at the origin with its bow towards +z. */
export const CARRIER = {
  deckY: 11,
  /** Half the deck's width, and where it begins and ends. */
  halfWidth: 17,
  stern: -92,
  bow: 92,
  /** The island (its tower) on the right-hand side. */
  tower: { x: 13.2, z: 12, halfX: 4, halfZ: 15, top: 34 },
  /** Where the jet waits for the catapult, and where the wires are. */
  start: -6,
  wires: -52,
} as const;

/** Everything happens within this distance of the middle of the map. */
export const AREA = { x: 100, z: 1100, r: 2700, ceiling: 620 } as const;

const ISLANDS: Record<MapId, readonly Omit<Island, 'seed'>[]> = {
  open: [
    { x: -1350, z: 900, r: 330, h: 120, flat: false },
    { x: 1500, z: 2100, r: 420, h: 190, flat: false },
    { x: -900, z: 2700, r: 300, h: 90, flat: false },
  ],
  islands: [
    { x: 820, z: 1250, r: 330, h: 170, flat: false },
    { x: -330, z: 1980, r: 380, h: 210, flat: false },
    { x: -1150, z: 1050, r: 300, h: 120, flat: false },
    { x: 1250, z: 2250, r: 360, h: 150, flat: false },
    { x: 1450, z: 420, r: 230, h: 85, flat: false },
    { x: -1300, z: 2300, r: 260, h: 110, flat: false },
  ],
  harbour: [
    { x: -960, z: 1750, r: 430, h: 180, flat: false },
    { x: -330, z: 2420, r: 450, h: 160, flat: false },
    { x: 480, z: 2120, r: 300, h: 110, flat: false },
    { x: 1500, z: 900, r: 260, h: 90, flat: false },
  ],
  base: [
    { x: 450, z: 1700, r: 520, h: 34, flat: true },
    { x: 420, z: 2380, r: 330, h: 190, flat: false },
    { x: -800, z: 1500, r: 270, h: 120, flat: false },
    { x: 1450, z: 1300, r: 250, h: 100, flat: false },
  ],
  fjord: [{ x: 170, z: 2560, r: 270, h: 20, flat: true }],
};

/** Half the width of the valley floor, and how far out its walls reach full height. */
const VALLEY = 62;
const WALL = 150;
const FJORD_HEIGHT = 185;

function hash(x: number, y: number): number {
  let h = Math.imul(x, 374761393) + Math.imul(y, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}

/** Smooth random hills between 0 and 1. */
export function noise(x: number, y: number): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const fx = x - xi;
  const fy = y - yi;
  const u = fx * fx * (3 - 2 * fx);
  const v = fy * fy * (3 - 2 * fy);
  const a = hash(xi, yi);
  const b = hash(xi + 1, yi);
  const c = hash(xi, yi + 1);
  const d = hash(xi + 1, yi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

function hills(x: number, y: number): number {
  return (
    noise(x, y) * 0.55 + noise(x * 2.1 + 7, y * 2.1 + 3) * 0.3 + noise(x * 4.3, y * 4.3) * 0.15
  );
}

const smooth = (a: number, b: number, v: number) => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Distance from a point to the line through the fjord. */
export function fjordDistance(x: number, z: number, path: readonly Point[] = FJORD): number {
  let best = Infinity;
  for (let i = 0; i + 1 < path.length; i++) {
    const [ax, , az] = path[i]!;
    const [bx, , bz] = path[i + 1]!;
    const dx = bx - ax;
    const dz = bz - az;
    const t = Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)));
    best = Math.min(best, Math.hypot(x - ax - dx * t, z - az - dz * t));
  }
  return best;
}

export class World {
  readonly islands: readonly Island[];

  constructor(readonly map: MapId) {
    this.islands = ISLANDS[map].map((d, i) => ({ ...d, seed: i * 17 + map.length * 5 }));
  }

  /** Height of one island at a point; below 0 is under water. */
  static islandHeight(i: Island, x: number, z: number): number {
    const dx = x - i.x;
    const dz = z - i.z;
    const d = Math.hypot(dx, dz);
    if (d > i.r * 1.35) return -20;
    // Wobbly shoreline, then hills that fall away towards it.
    const shore = i.r * (0.78 + 0.34 * hills((x + i.seed * 91) / 210, (z - i.seed * 57) / 210));
    const t = 1 - d / shore;
    if (t <= 0) return Math.max(-20, t * 60);
    if (i.flat) return Math.min(i.h, t * 260) + hills(x / 60, z / 60) * 3 * Math.min(1, t * 4);
    const rough = hills((x + i.seed * 31) / 95, (z + i.seed * 13) / 95);
    return i.h * smooth(0, 1, t) * (0.45 + 1.05 * rough) + Math.min(6, t * 40);
  }

  /** Height of the fjord's walls. */
  static fjordHeight(x: number, z: number): number {
    if (z < 560 || z > 2260 || Math.abs(x - 20) > 780) return -20;
    const d = fjordDistance(x, z);
    const outer = 1 - smooth(330, 620, d);
    const ends = smooth(570, 740, z) * (1 - smooth(2060, 2240, z));
    const wall = smooth(VALLEY, WALL, d);
    const rough = hills(x / 80, z / 80);
    return -14 + (14 + FJORD_HEIGHT * (0.45 + 0.85 * rough)) * wall * outer * ends;
  }

  /** Height of the ground, or 0 on open water. */
  height(x: number, z: number): number {
    let h = 0;
    for (const i of this.islands) {
      if (Math.abs(x - i.x) > i.r * 1.35 || Math.abs(z - i.z) > i.r * 1.35) continue;
      h = Math.max(h, World.islandHeight(i, x, z));
    }
    if (this.map === 'fjord') h = Math.max(h, World.fjordHeight(x, z));
    return h;
  }
}
