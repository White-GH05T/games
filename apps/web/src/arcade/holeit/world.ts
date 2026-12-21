/**
 * Procedural city for Hole It: a grid of blocks separated by roads, filled with things
 * of every size for the black hole to eat — from traffic cones to towers.
 */

export const ROAD = 80;
export const BLOCK = 340;
export const CELL = ROAD + BLOCK;
export const GRID = 8;
/** World edge length: roads on both outer edges. */
export const WORLD = GRID * CELL + ROAD;
export const SIDEWALK = 16;

export type ObjectKind =
  | 'person'
  | 'cone'
  | 'hydrant'
  | 'bin'
  | 'lamp'
  | 'bench'
  | 'bush'
  | 'tree'
  | 'car'
  | 'van'
  | 'bus'
  | 'fountain'
  | 'kiosk'
  | 'house'
  | 'shop'
  | 'office'
  | 'tower';

export type BlockKind = 'park' | 'residential' | 'downtown' | 'plaza' | 'parking';

export interface Block {
  x: number;
  y: number;
  size: number;
  kind: BlockKind;
}

export interface CityObject {
  id: number;
  kind: ObjectKind;
  x: number;
  y: number;
  /** Footprint (axis-aligned before rotation). */
  w: number;
  h: number;
  /** Rotation of the footprint, radians. */
  rot: number;
  /** Visual height for the pseudo-3D extrusion. */
  height: number;
  /** Radius of the smallest circle around the footprint; the hole must outgrow it. */
  r: number;
  color: string;
  points: number;
  /** Movers: cars drive along roads, people stroll. */
  vx: number;
  vy: number;
}

export interface City {
  size: number;
  blocks: Block[];
  /** The park the hole starts in, close to the middle of the city. */
  start: Block;
  objects: CityObject[];
}

/** Small seeded PRNG (mulberry32) so a seed always builds the same city. */
export function makeRng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const SPECS: Record<ObjectKind, { w: number; h: number; height: number; colors: string[] }> = {
  person: {
    w: 8,
    h: 8,
    height: 10,
    colors: ['#e86f5a', '#4f8fd6', '#f2c14e', '#7fc07a', '#c77dd8'],
  },
  cone: { w: 9, h: 9, height: 9, colors: ['#ff8a2b'] },
  hydrant: { w: 10, h: 10, height: 10, colors: ['#d8423a'] },
  bin: { w: 12, h: 12, height: 12, colors: ['#4c6b54', '#5a6470'] },
  lamp: { w: 10, h: 10, height: 34, colors: ['#3b434c'] },
  bench: { w: 28, h: 10, height: 8, colors: ['#9a6a3f'] },
  bush: { w: 20, h: 20, height: 12, colors: ['#4f8f45', '#5c9e4c'] },
  tree: { w: 34, h: 34, height: 30, colors: ['#3f8a46', '#4d9a4a', '#2f7a43'] },
  car: {
    w: 40,
    h: 20,
    height: 14,
    colors: ['#d94a3d', '#3d7fd9', '#f0c93a', '#eeeeee', '#2c2f36', '#3fae7a'],
  },
  van: { w: 54, h: 24, height: 20, colors: ['#f4f1ea', '#7d8ea3', '#d98a3d'] },
  bus: { w: 92, h: 28, height: 26, colors: ['#f0b429', '#3e7bd1'] },
  fountain: { w: 60, h: 60, height: 10, colors: ['#9fb5c4'] },
  kiosk: { w: 40, h: 34, height: 26, colors: ['#d9714a', '#4aa3d9', '#e5c15a'] },
  house: {
    w: 86,
    h: 72,
    height: 44,
    colors: ['#e0b38a', '#cfd6dd', '#e6d2a8', '#b9c9a7', '#d7a7a1'],
  },
  shop: { w: 120, h: 90, height: 56, colors: ['#c9b49a', '#a8b6c6', '#d6c08f'] },
  office: { w: 150, h: 140, height: 120, colors: ['#8fa3b8', '#a0a9b3', '#7f97a9', '#b5a898'] },
  tower: { w: 210, h: 200, height: 220, colors: ['#6f8aa3', '#8794a8', '#5f7890'] },
};

/** Score for eating something: grows with its footprint. */
export function pointsFor(kind: ObjectKind): number {
  const s = SPECS[kind];
  return Math.max(1, Math.round((s.w * s.h) / 60));
}

export function generateCity(seed = 1): City {
  const rand = makeRng(seed);
  const pick = <T>(list: readonly T[]): T => list[Math.floor(rand() * list.length)]!;
  const objects: CityObject[] = [];
  let id = 0;

  const add = (
    kind: ObjectKind,
    x: number,
    y: number,
    rot = 0,
    v: { vx: number; vy: number } = { vx: 0, vy: 0 },
  ) => {
    const s = SPECS[kind];
    const jitter =
      kind === 'office' || kind === 'tower' || kind === 'house' || kind === 'shop'
        ? 0.85 + rand() * 0.25
        : 1;
    const w = s.w * jitter;
    const h = s.h * jitter;
    objects.push({
      id: id++,
      kind,
      x,
      y,
      w,
      h,
      rot,
      height: s.height * (0.8 + rand() * 0.45),
      r: Math.hypot(w, h) / 2,
      color: pick(s.colors),
      points: pointsFor(kind),
      vx: v.vx,
      vy: v.vy,
    });
  };

  // Blocks: the centre is downtown, the edges calmer.
  const blocks: Block[] = [];
  const mid = (GRID - 1) / 2;
  for (let gy = 0; gy < GRID; gy++) {
    for (let gx = 0; gx < GRID; gx++) {
      const dist = Math.hypot(gx - mid, gy - mid) / Math.hypot(mid, mid);
      const roll = rand();
      let kind: BlockKind;
      if (dist < 0.3) kind = roll < 0.75 ? 'downtown' : 'plaza';
      else if (dist < 0.6)
        kind =
          roll < 0.45 ? 'downtown' : roll < 0.65 ? 'plaza' : roll < 0.8 ? 'parking' : 'residential';
      else kind = roll < 0.55 ? 'residential' : roll < 0.85 ? 'park' : 'parking';
      blocks.push({ x: ROAD + gx * CELL, y: ROAD + gy * CELL, size: BLOCK, kind });
    }
  }
  // The hole starts in a park just off the centre, so the camera can frame it on any screen.
  const centre = WORLD / 2;
  const byCentre = (b: Block) => Math.hypot(b.x + b.size / 2 - centre, b.y + b.size / 2 - centre);
  const start =
    blocks.filter((b) => b.kind !== 'downtown').sort((a, b) => byCentre(a) - byCentre(b))[0] ??
    blocks[0]!;
  start.kind = 'park';

  const inner = (b: Block, margin: number) => ({
    x0: b.x + margin,
    y0: b.y + margin,
    x1: b.x + b.size - margin,
    y1: b.y + b.size - margin,
  });
  const scatter = (b: Block, kind: ObjectKind, count: number, margin = SIDEWALK + 10) => {
    const r = inner(b, margin);
    for (let i = 0; i < count; i++) {
      add(kind, r.x0 + rand() * (r.x1 - r.x0), r.y0 + rand() * (r.y1 - r.y0), rand() * Math.PI * 2);
    }
  };
  const walkers = (b: Block, count: number) => {
    const r = inner(b, 8);
    for (let i = 0; i < count; i++) {
      const a = rand() * Math.PI * 2;
      const speed = 12 + rand() * 18;
      add('person', r.x0 + rand() * (r.x1 - r.x0), r.y0 + rand() * (r.y1 - r.y0), a, {
        vx: Math.cos(a) * speed,
        vy: Math.sin(a) * speed,
      });
    }
  };

  for (const b of blocks) {
    const cx = b.x + b.size / 2;
    const cy = b.y + b.size / 2;
    // Street furniture along the sidewalk.
    for (let t = 30; t < b.size; t += 70) {
      add('lamp', b.x + t, b.y + 8);
      add('lamp', b.x + 8, b.y + t);
      if (rand() < 0.4)
        add(pick(['hydrant', 'bin', 'cone'] as const), b.x + t + 20, b.y + b.size - 8);
      if (rand() < 0.4)
        add(pick(['hydrant', 'bin', 'cone'] as const), b.x + b.size - 8, b.y + t + 20);
    }
    switch (b.kind) {
      case 'park': {
        add('fountain', cx, cy);
        for (let i = 0; i < 4; i++) {
          const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
          add('bench', cx + Math.cos(a) * 60, cy + Math.sin(a) * 60, a + Math.PI / 2);
        }
        for (let i = 0; i < 14; i++) {
          const a = rand() * Math.PI * 2;
          const d = 95 + rand() * 60;
          add('tree', cx + Math.cos(a) * d, cy + Math.sin(a) * d);
        }
        scatter(b, 'bush', 10);
        walkers(b, 12);
        break;
      }
      case 'residential': {
        const n = 3;
        const step = (b.size - 40) / n;
        for (let i = 0; i < n; i++) {
          for (let j = 0; j < n; j++) {
            const x = b.x + 20 + step * (i + 0.5);
            const y = b.y + 20 + step * (j + 0.5);
            if (rand() < 0.8) add('house', x, y, rand() < 0.5 ? 0 : Math.PI / 2);
            else add('tree', x, y);
            add('bush', x + step * 0.38, y + step * 0.38);
          }
        }
        walkers(b, 5);
        break;
      }
      case 'downtown': {
        if (rand() < 0.45) {
          add('tower', cx, cy);
          for (const [dx, dy] of [
            [-1, -1],
            [1, 1],
          ] as const) {
            add('kiosk', cx + dx * 135, cy + dy * 135);
          }
          add('tree', cx - 135, cy + 135);
          add('tree', cx + 135, cy - 135);
        } else {
          for (const [dx, dy] of [
            [-1, -1],
            [1, -1],
            [-1, 1],
            [1, 1],
          ] as const) {
            add(rand() < 0.7 ? 'office' : 'shop', cx + dx * 82, cy + dy * 82);
          }
        }
        walkers(b, 8);
        break;
      }
      case 'plaza': {
        add('fountain', cx, cy);
        for (const [dx, dy] of [
          [-1, 0],
          [1, 0],
          [0, -1],
          [0, 1],
        ] as const) {
          add('shop', cx + dx * 105, cy + dy * 105, dx === 0 ? Math.PI / 2 : 0);
        }
        add('kiosk', cx - 120, cy - 120);
        add('kiosk', cx + 120, cy + 120);
        scatter(b, 'bench', 4, 60);
        walkers(b, 14);
        break;
      }
      case 'parking': {
        for (let row = 0; row < 4; row++) {
          for (let col = 0; col < 6; col++) {
            if (rand() < 0.3) continue;
            const x = b.x + 50 + col * 48;
            const y = b.y + 60 + row * 70;
            add(rand() < 0.85 ? 'car' : 'van', x, y, Math.PI / 2);
          }
        }
        add('kiosk', cx, b.y + b.size - 40);
        walkers(b, 4);
        break;
      }
    }
  }

  // Traffic on every road, driving on the right.
  for (let k = 0; k <= GRID; k++) {
    const roadCentre = k * CELL + ROAD / 2;
    for (const horizontal of [true, false]) {
      const cars = 3 + Math.floor(rand() * 3);
      for (let i = 0; i < cars; i++) {
        const dir = rand() < 0.5 ? 1 : -1;
        // Right-hand traffic: east-bound keeps south, south-bound keeps west.
        const lane = horizontal ? roadCentre + dir * 18 : roadCentre - dir * 18;
        const along = rand() * WORLD;
        const kind: ObjectKind = rand() < 0.12 ? 'bus' : rand() < 0.25 ? 'van' : 'car';
        const speed = (kind === 'bus' ? 55 : 70 + rand() * 50) * dir;
        if (horizontal) add(kind, along, lane, dir > 0 ? 0 : Math.PI, { vx: speed, vy: 0 });
        else add(kind, lane, along, dir > 0 ? Math.PI / 2 : -Math.PI / 2, { vx: 0, vy: speed });
      }
    }
  }

  return { size: WORLD, blocks, start, objects };
}
