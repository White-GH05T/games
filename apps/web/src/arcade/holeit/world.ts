/**
 * Procedural worlds for Hole It. Every theme shares one layout: a grid of blocks with lanes
 * between them (roads, trails, sea channels, tablecloth stripes…). Each block becomes a zone
 * of the theme and is filled with things of every size for the black hole to eat.
 */

import { SPECS, pointsFor, type ObjectKind } from './kinds';
import type { ThemeId } from './themes';

export { SPECS, pointsFor, type ObjectKind } from './kinds';

export const ROAD = 80;
export const BLOCK = 340;
export const CELL = ROAD + BLOCK;
export const GRID = 8;
/** World edge length: lanes on both outer edges. */
export const WORLD = GRID * CELL + ROAD;
export const SIDEWALK = 16;

export interface Block {
  x: number;
  y: number;
  size: number;
  /** Zone of the block, named by its theme (park, downtown, meadow, reef…). */
  kind: string;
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
  /** Visual height for the 3D extrusion. */
  height: number;
  /** Radius of the smallest circle around the footprint; the hole must outgrow it. */
  r: number;
  color: string;
  points: number;
  /** Movers: traffic follows the lanes, wanderers stroll around their block. */
  vx: number;
  vy: number;
  wander: boolean;
}

export interface City {
  theme: ThemeId;
  size: number;
  blocks: Block[];
  /** The calm block the hole starts in, close to the middle of the map. */
  start: Block;
  /** Where the hole appears. */
  startPoint: { x: number; y: number };
  objects: CityObject[];
}

/** Small seeded PRNG (mulberry32) so a seed always builds the same world. */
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

type Rand = () => number;
type Zone = (dist: number, roll: number) => string;

/** Helpers that place things into a world being built. */
function makeBuilder(rand: Rand) {
  const objects: CityObject[] = [];
  let id = 0;
  const pick = <T>(list: readonly T[]): T => list[Math.floor(rand() * list.length)]!;

  const add = (
    kind: ObjectKind,
    x: number,
    y: number,
    rot = 0,
    v: { vx: number; vy: number } = { vx: 0, vy: 0 },
    wander = false,
  ) => {
    const s = SPECS[kind];
    const jitter = s.big ? 0.85 + rand() * 0.25 : 1;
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
      wander,
    });
  };

  const inner = (b: Block, margin: number) => ({
    x0: b.x + margin,
    y0: b.y + margin,
    x1: b.x + b.size - margin,
    y1: b.y + b.size - margin,
  });

  /** Drops `count` things at random spots in the block. */
  const scatter = (
    b: Block,
    kinds: ObjectKind | readonly ObjectKind[],
    count: number,
    margin = SIDEWALK + 10,
  ) => {
    const r = inner(b, margin);
    for (let i = 0; i < count; i++) {
      const kind = typeof kinds === 'string' ? kinds : pick(kinds);
      add(kind, r.x0 + rand() * (r.x1 - r.x0), r.y0 + rand() * (r.y1 - r.y0), rand() * Math.PI * 2);
    }
  };

  /** Things around a centre, at a distance between d0 and d1. */
  const ring = (
    cx: number,
    cy: number,
    kinds: ObjectKind | readonly ObjectKind[],
    count: number,
    d0: number,
    d1: number,
  ) => {
    for (let i = 0; i < count; i++) {
      const a = rand() * Math.PI * 2;
      const d = d0 + rand() * (d1 - d0);
      const kind = typeof kinds === 'string' ? kinds : pick(kinds);
      add(kind, cx + Math.cos(a) * d, cy + Math.sin(a) * d, rand() * Math.PI * 2);
    }
  };

  /** Creatures that stroll around the block and turn back at its edge. */
  const walkers = (
    b: Block,
    kinds: ObjectKind | readonly ObjectKind[],
    count: number,
    speed: readonly [number, number] = [12, 30],
  ) => {
    const r = inner(b, 8);
    for (let i = 0; i < count; i++) {
      const a = rand() * Math.PI * 2;
      const v = speed[0] + rand() * (speed[1] - speed[0]);
      const kind = typeof kinds === 'string' ? kinds : pick(kinds);
      add(
        kind,
        r.x0 + rand() * (r.x1 - r.x0),
        r.y0 + rand() * (r.y1 - r.y0),
        a,
        { vx: Math.cos(a) * v, vy: Math.sin(a) * v },
        true,
      );
    }
  };

  /** A grid of things across the block, each cell kept with probability `keep`. */
  const rows = (
    b: Block,
    kinds: ObjectKind | readonly ObjectKind[],
    cols: number,
    lines: number,
    keep = 1,
    margin = 34,
    rot = 0,
  ) => {
    const sx = (b.size - margin * 2) / Math.max(1, cols - 1);
    const sy = (b.size - margin * 2) / Math.max(1, lines - 1);
    for (let j = 0; j < lines; j++)
      for (let i = 0; i < cols; i++) {
        if (rand() > keep) continue;
        const kind = typeof kinds === 'string' ? kinds : pick(kinds);
        add(kind, b.x + margin + i * sx, b.y + margin + j * sy, rot);
      }
  };

  /** Lane traffic: things that travel along every lane and wrap round the map. */
  const traffic = (
    kinds: readonly (readonly [ObjectKind, number])[],
    perLane: readonly [number, number],
    speed: readonly [number, number],
  ) => {
    const total = kinds.reduce((sum, [, w]) => sum + w, 0);
    const choose = () => {
      let roll = rand() * total;
      for (const [k, w] of kinds) {
        roll -= w;
        if (roll <= 0) return k;
      }
      return kinds[0]![0];
    };
    for (let k = 0; k <= GRID; k++) {
      const laneCentre = k * CELL + ROAD / 2;
      for (const horizontal of [true, false]) {
        const n = perLane[0] + Math.floor(rand() * (perLane[1] - perLane[0] + 1));
        for (let i = 0; i < n; i++) {
          const kind = choose();
          const dir = rand() < 0.5 ? 1 : -1;
          // Keep to the right; anything too wide for half a lane takes the middle.
          const offset = SPECS[kind].h > 36 ? 0 : 18;
          const lane = horizontal ? laneCentre + dir * offset : laneCentre - dir * offset;
          const along = rand() * WORLD;
          const v = (speed[0] + rand() * (speed[1] - speed[0])) * dir;
          const big = SPECS[kind].w > 80 ? 0.6 : 1;
          if (horizontal) add(kind, along, lane, dir > 0 ? 0 : Math.PI, { vx: v * big, vy: 0 });
          else add(kind, lane, along, dir > 0 ? Math.PI / 2 : -Math.PI / 2, { vx: 0, vy: v * big });
        }
      }
    }
  };

  /** Small things lined up along the top and left edge of a block (street furniture). */
  const edges = (
    b: Block,
    always: ObjectKind | null,
    sometimes: readonly ObjectKind[],
    chance = 0.4,
  ) => {
    for (let t = 30; t < b.size; t += 70) {
      if (always) {
        add(always, b.x + t, b.y + 8);
        add(always, b.x + 8, b.y + t);
      }
      if (sometimes.length && rand() < chance) add(pick(sometimes), b.x + t + 20, b.y + b.size - 8);
      if (sometimes.length && rand() < chance) add(pick(sometimes), b.x + b.size - 8, b.y + t + 20);
    }
  };

  return { objects, rand, pick, add, scatter, ring, walkers, rows, traffic, edges };
}

type Builder = ReturnType<typeof makeBuilder>;

/** The block grid: zones by distance from the middle, plus a calm start block. */
function makeBlocks(rand: Rand, zone: Zone, startZone: string): { blocks: Block[]; start: Block } {
  const blocks: Block[] = [];
  const mid = (GRID - 1) / 2;
  for (let gy = 0; gy < GRID; gy++)
    for (let gx = 0; gx < GRID; gx++) {
      const dist = Math.hypot(gx - mid, gy - mid) / Math.hypot(mid, mid);
      blocks.push({
        x: ROAD + gx * CELL,
        y: ROAD + gy * CELL,
        size: BLOCK,
        kind: zone(dist, rand()),
      });
    }
  // Start in a calm block just off the centre, so the camera frames it on any screen.
  const centre = WORLD / 2;
  const byCentre = (b: Block) => Math.hypot(b.x + b.size / 2 - centre, b.y + b.size / 2 - centre);
  const start = blocks.slice().sort((a, b) => byCentre(a) - byCentre(b))[1] ?? blocks[0]!;
  start.kind = startZone;
  return { blocks, start };
}

// ── City ─────────────────────────────────────────────────────────────────────

const cityZone: Zone = (dist, roll) => {
  if (dist < 0.3) return roll < 0.75 ? 'downtown' : 'plaza';
  if (dist < 0.6)
    return roll < 0.45
      ? 'downtown'
      : roll < 0.65
        ? 'plaza'
        : roll < 0.8
          ? 'parking'
          : 'residential';
  return roll < 0.55 ? 'residential' : roll < 0.85 ? 'park' : 'parking';
};

function fillCity(B: Builder, b: Block) {
  const { add, rand, scatter, walkers } = B;
  const cx = b.x + b.size / 2;
  const cy = b.y + b.size / 2;
  B.edges(b, 'lamp', ['hydrant', 'bin', 'cone']);
  switch (b.kind) {
    case 'park': {
      add('fountain', cx, cy);
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
        add('bench', cx + Math.cos(a) * 60, cy + Math.sin(a) * 60, a + Math.PI / 2);
      }
      B.ring(cx, cy, 'tree', 14, 95, 155);
      scatter(b, 'bush', 10);
      walkers(b, 'person', 12);
      break;
    }
    case 'residential': {
      const n = 3;
      const step = (b.size - 40) / n;
      for (let i = 0; i < n; i++)
        for (let j = 0; j < n; j++) {
          const x = b.x + 20 + step * (i + 0.5);
          const y = b.y + 20 + step * (j + 0.5);
          if (rand() < 0.8) add('house', x, y, rand() < 0.5 ? 0 : Math.PI / 2);
          else add('tree', x, y);
          add('bush', x + step * 0.38, y + step * 0.38);
        }
      walkers(b, 'person', 5);
      break;
    }
    case 'downtown': {
      if (rand() < 0.45) {
        add('tower', cx, cy);
        add('kiosk', cx - 135, cy - 135);
        add('kiosk', cx + 135, cy + 135);
        add('tree', cx - 135, cy + 135);
        add('tree', cx + 135, cy - 135);
      } else {
        for (const [dx, dy] of CORNERS)
          add(rand() < 0.7 ? 'office' : 'shop', cx + dx * 82, cy + dy * 82);
      }
      walkers(b, 'person', 8);
      break;
    }
    case 'plaza': {
      add('fountain', cx, cy);
      for (const [dx, dy] of SIDES)
        add('shop', cx + dx * 105, cy + dy * 105, dx === 0 ? Math.PI / 2 : 0);
      add('kiosk', cx - 120, cy - 120);
      add('kiosk', cx + 120, cy + 120);
      scatter(b, 'bench', 4, 60);
      walkers(b, 'person', 14);
      break;
    }
    case 'parking':
    default: {
      for (let row = 0; row < 4; row++)
        for (let col = 0; col < 6; col++) {
          if (rand() < 0.3) continue;
          add(rand() < 0.85 ? 'car' : 'van', b.x + 50 + col * 48, b.y + 60 + row * 70, Math.PI / 2);
        }
      add('kiosk', cx, b.y + b.size - 40);
      walkers(b, 'person', 4);
      break;
    }
  }
}

const CORNERS = [
  [-1, -1],
  [1, -1],
  [-1, 1],
  [1, 1],
] as const;
const SIDES = [
  [-1, 0],
  [1, 0],
  [0, -1],
  [0, 1],
] as const;

// ── Forest ───────────────────────────────────────────────────────────────────

const forestZone: Zone = (dist, roll) => {
  if (dist < 0.3) return roll < 0.6 ? 'ancient' : 'grove';
  if (dist < 0.6) return roll < 0.45 ? 'grove' : roll < 0.7 ? 'camp' : 'rocks';
  return roll < 0.5 ? 'meadow' : roll < 0.8 ? 'grove' : 'rocks';
};

function fillForest(B: Builder, b: Block) {
  const { add, scatter, walkers, ring } = B;
  const cx = b.x + b.size / 2;
  const cy = b.y + b.size / 2;
  B.edges(b, null, ['flower', 'mushroom', 'rock', 'flower'], 0.7);
  switch (b.kind) {
    case 'meadow':
      scatter(b, 'flower', 40);
      scatter(b, ['bush', 'mushroom', 'stump'], 12);
      scatter(b, 'tree', 3, 50);
      walkers(b, 'rabbit', 8, [14, 32]);
      walkers(b, 'deer', 2, [10, 22]);
      break;
    case 'camp':
      add('cabin', cx + 70, cy - 60, Math.PI / 2);
      for (const [dx, dy] of [
        [-90, -90],
        [-100, 40],
        [10, 100],
      ] as const)
        add('tent', cx + dx, cy + dy, B.rand() * Math.PI);
      for (let i = 0; i < 3; i++) add('log', cx - 40 + i * 12, cy + 20 + i * 18, i * 1.1);
      scatter(b, ['stump', 'mushroom', 'flower'], 14);
      walkers(b, 'person', 6);
      walkers(b, 'rabbit', 3);
      break;
    case 'rocks':
      add('boulder', cx - 70, cy - 50, B.rand() * Math.PI);
      add('boulder', cx + 80, cy + 70, B.rand() * Math.PI);
      scatter(b, 'rock', 16);
      scatter(b, ['bush', 'mushroom'], 10);
      walkers(b, 'fox', 3, [18, 36]);
      break;
    case 'ancient':
      add('bigpine', cx, cy);
      ring(cx, cy, 'pine', 9, 110, 150);
      ring(cx, cy, 'mushroom', 14, 60, 150);
      walkers(b, 'bear', 3, [10, 20]);
      break;
    case 'grove':
    default:
      scatter(b, 'pine', 12, 34);
      scatter(b, 'tree', 4, 34);
      scatter(b, ['stump', 'log', 'mushroom', 'mushroom'], 14);
      walkers(b, 'deer', 2, [10, 22]);
      walkers(b, ['fox', 'rabbit'], 3, [14, 32]);
      break;
  }
}

// ── Sea ──────────────────────────────────────────────────────────────────────

const seaZone: Zone = (dist, roll) => {
  if (dist < 0.3) return roll < 0.6 ? 'port' : 'lagoon';
  if (dist < 0.6)
    return roll < 0.35 ? 'reef' : roll < 0.65 ? 'beach' : roll < 0.85 ? 'lagoon' : 'isle';
  return roll < 0.4 ? 'reef' : roll < 0.7 ? 'lagoon' : roll < 0.9 ? 'isle' : 'beach';
};

function fillSea(B: Builder, b: Block) {
  const { add, scatter, walkers, ring, rand } = B;
  const cx = b.x + b.size / 2;
  const cy = b.y + b.size / 2;
  switch (b.kind) {
    case 'beach':
      for (let i = 0; i < 6; i++) {
        const x = b.x + 60 + (i % 3) * 110;
        const y = b.y + 90 + Math.floor(i / 3) * 140;
        add('umbrella', x, y);
        add('surfboard', x + 24, y + 18, rand() * Math.PI);
      }
      scatter(b, ['shell', 'starfish', 'shell'], 22);
      scatter(b, 'palm', 3, 40);
      walkers(b, 'crab', 7, [10, 24]);
      walkers(b, 'person', 6);
      break;
    case 'reef':
      scatter(b, 'coral', 18);
      scatter(b, 'starfish', 8);
      walkers(b, 'fish', 14, [16, 38]);
      walkers(b, 'turtle', 2, [8, 16]);
      break;
    case 'isle':
      ring(cx, cy, 'palm', 7, 40, 110);
      add('hut', cx, cy);
      scatter(b, ['shell', 'starfish'], 10, 30);
      walkers(b, 'crab', 5, [10, 24]);
      walkers(b, 'fish', 5, [16, 38]);
      break;
    case 'port':
      add('lighthouse', cx - 90, cy - 90);
      add('hut', cx + 90, cy - 100);
      add('yacht', cx + 40, cy + 60, rand() < 0.5 ? 0 : Math.PI);
      for (let i = 0; i < 4; i++) add('boat', b.x + 60 + i * 70, b.y + b.size - 50, Math.PI / 2);
      scatter(b, ['buoy', 'shell'], 10);
      walkers(b, 'person', 5);
      break;
    case 'lagoon':
    default:
      scatter(b, 'buoy', 6);
      scatter(b, 'coral', 6);
      walkers(b, 'fish', 10, [16, 38]);
      walkers(b, 'turtle', 2, [8, 16]);
      walkers(b, 'dolphin', 2, [24, 40]);
      break;
  }
}

// ── Fruit picnic ─────────────────────────────────────────────────────────────

const fruitZone: Zone = (dist, roll) => {
  if (dist < 0.3) return roll < 0.5 ? 'basket' : 'melons';
  if (dist < 0.6)
    return roll < 0.3 ? 'orchard' : roll < 0.55 ? 'tropic' : roll < 0.8 ? 'citrus' : 'melons';
  return roll < 0.45 ? 'berries' : roll < 0.7 ? 'orchard' : 'citrus';
};

function fillFruit(B: Builder, b: Block) {
  const { add, scatter, walkers, ring, rows } = B;
  const cx = b.x + b.size / 2;
  const cy = b.y + b.size / 2;
  B.edges(b, null, ['blueberry', 'grape', 'cherry'], 0.7);
  switch (b.kind) {
    case 'berries':
      scatter(b, ['blueberry', 'grape', 'grape'], 30);
      scatter(b, ['strawberry', 'cherry'], 26);
      walkers(b, 'ladybug', 6, [10, 24]);
      break;
    case 'citrus':
      rows(b, ['lemon', 'orange', 'orange'], 6, 6, 0.85, 40);
      scatter(b, ['blueberry', 'cherry'], 10);
      walkers(b, 'ladybug', 3, [10, 24]);
      break;
    case 'orchard':
      rows(b, ['apple', 'apple', 'pear'], 5, 5, 0.85, 46);
      scatter(b, 'banana', 5);
      scatter(b, ['grape', 'strawberry'], 10);
      walkers(b, 'ladybug', 3, [10, 24]);
      break;
    case 'tropic':
      add('pineapple', cx - 60, cy - 60);
      add('pineapple', cx + 60, cy + 50);
      add('pineapple', cx + 70, cy - 80);
      scatter(b, 'coconut', 6, 40);
      scatter(b, 'banana', 7);
      scatter(b, 'juice', 3, 50);
      scatter(b, 'cherry', 8);
      break;
    case 'melons':
      add('watermelon', cx - 70, cy - 60, B.rand() * Math.PI);
      add('watermelon', cx + 70, cy + 70, B.rand() * Math.PI);
      ring(cx, cy, 'melon', 4, 100, 140);
      scatter(b, ['strawberry', 'blueberry'], 12);
      break;
    case 'basket':
    default:
      add('basket', cx, cy);
      ring(cx, cy, ['apple', 'orange', 'pear'], 8, 105, 150);
      ring(cx, cy, 'juice', 3, 120, 150);
      scatter(b, ['grape', 'cherry'], 10);
      break;
  }
}

// ── Farm ─────────────────────────────────────────────────────────────────────

const farmZone: Zone = (dist, roll) => {
  if (dist < 0.3) return roll < 0.5 ? 'barnyard' : 'mill';
  if (dist < 0.6)
    return roll < 0.3
      ? 'field'
      : roll < 0.5
        ? 'pasture'
        : roll < 0.7
          ? 'homestead'
          : roll < 0.88
            ? 'barnyard'
            : 'yard';
  return roll < 0.4 ? 'field' : roll < 0.65 ? 'pasture' : roll < 0.85 ? 'yard' : 'mill';
};

function fillFarm(B: Builder, b: Block) {
  const { add, scatter, walkers, rows, rand } = B;
  const cx = b.x + b.size / 2;
  const cy = b.y + b.size / 2;
  switch (b.kind) {
    case 'field':
      rows(b, 'corn', 9, 9, 0.9, 30);
      scatter(b, 'pumpkin', 5);
      add('scarecrow', cx, cy);
      break;
    case 'pasture': {
      for (let t = 30; t < b.size - 20; t += 46) {
        add('fence', b.x + t, b.y + 14);
        add('fence', b.x + t, b.y + b.size - 14);
        add('fence', b.x + 14, b.y + t, Math.PI / 2);
        add('fence', b.x + b.size - 14, b.y + t, Math.PI / 2);
      }
      walkers(b, 'cow', 4, [6, 14]);
      walkers(b, 'sheep', 6, [8, 16]);
      scatter(b, 'haybale', 3, 50);
      break;
    }
    case 'yard':
      walkers(b, 'chicken', 12, [12, 28]);
      walkers(b, 'pig', 4, [8, 16]);
      scatter(b, ['haybale', 'pumpkin'], 6);
      walkers(b, 'person', 3);
      break;
    case 'homestead':
      add('house', cx - 60, cy - 50, rand() < 0.5 ? 0 : Math.PI / 2);
      add('silo', cx + 95, cy + 90);
      scatter(b, 'tree', 6, 40);
      scatter(b, ['bush', 'pumpkin'], 8);
      walkers(b, 'chicken', 6, [12, 28]);
      walkers(b, 'person', 2);
      break;
    case 'mill':
      add('windmill', cx, cy);
      B.ring(cx, cy, 'haybale', 6, 100, 140);
      scatter(b, 'pumpkin', 6);
      walkers(b, 'sheep', 3, [8, 16]);
      break;
    case 'barnyard':
    default:
      add('barn', cx - 40, cy - 40);
      add('silo', cx + 110, cy - 90);
      add('tractor', cx + 80, cy + 100, Math.PI);
      scatter(b, 'haybale', 5, 40);
      walkers(b, ['chicken', 'pig'], 6, [10, 24]);
      break;
  }
}

// ── Candy land ───────────────────────────────────────────────────────────────

const candyZone: Zone = (dist, roll) => {
  if (dist < 0.3) return roll < 0.5 ? 'castle' : 'bakery';
  if (dist < 0.6)
    return roll < 0.3 ? 'village' : roll < 0.55 ? 'bakery' : roll < 0.8 ? 'lollies' : 'choco';
  return roll < 0.45 ? 'sweets' : roll < 0.75 ? 'lollies' : 'choco';
};

function fillCandy(B: Builder, b: Block) {
  const { add, scatter, walkers, ring, rows } = B;
  const cx = b.x + b.size / 2;
  const cy = b.y + b.size / 2;
  B.edges(b, 'candycane', ['gumdrop', 'candy'], 0.6);
  switch (b.kind) {
    case 'sweets':
      scatter(b, ['candy', 'gumdrop', 'candy'], 40);
      scatter(b, 'gumball', 8);
      walkers(b, 'gummy', 8, [12, 26]);
      break;
    case 'lollies':
      rows(b, 'lollipop', 6, 6, 0.8, 40);
      scatter(b, ['candy', 'gumdrop'], 14);
      walkers(b, 'gummy', 3, [12, 26]);
      break;
    case 'choco':
      rows(b, 'chocolate', 4, 5, 0.75, 60, Math.PI / 2);
      scatter(b, 'icecream', 6, 40);
      scatter(b, 'candy', 10);
      walkers(b, 'gummy', 3, [12, 26]);
      break;
    case 'village':
      for (const [dx, dy] of CORNERS) add('gingerhouse', cx + dx * 85, cy + dy * 85);
      scatter(b, ['gumdrop', 'candy'], 10);
      walkers(b, 'gummy', 8, [12, 26]);
      break;
    case 'castle':
      add('candytower', cx, cy);
      ring(cx, cy, ['cupcake', 'icecream'], 8, 120, 150);
      walkers(b, 'gummy', 5, [12, 26]);
      break;
    case 'bakery':
    default:
      add('cake', cx, cy);
      ring(cx, cy, ['cupcake', 'donut', 'cupcake'], 10, 85, 145);
      scatter(b, ['candy', 'gumdrop'], 10);
      walkers(b, 'gummy', 2, [12, 26]);
      break;
  }
}

// ── Desert ───────────────────────────────────────────────────────────────────

const desertZone: Zone = (dist, roll) => {
  if (dist < 0.3) return roll < 0.5 ? 'pyramids' : 'temple';
  if (dist < 0.6)
    return roll < 0.3 ? 'canyon' : roll < 0.55 ? 'oasis' : roll < 0.8 ? 'camp' : 'dunes';
  return roll < 0.5 ? 'dunes' : roll < 0.75 ? 'canyon' : 'oasis';
};

function fillDesert(B: Builder, b: Block) {
  const { add, scatter, walkers, ring, rand } = B;
  const cx = b.x + b.size / 2;
  const cy = b.y + b.size / 2;
  B.edges(b, null, ['rock', 'cactus', 'skull', 'pot'], 0.5);
  switch (b.kind) {
    case 'oasis':
      ring(cx, cy, 'palm', 9, 100, 145);
      add('well', cx + 120, cy - 120);
      scatter(b, ['pot', 'cactus'], 6, 30);
      walkers(b, 'camel', 3, [8, 16]);
      walkers(b, 'person', 3);
      break;
    case 'canyon':
      add('mesa', cx - 50, cy - 40, rand() * Math.PI);
      add('boulder', cx + 100, cy + 100);
      scatter(b, 'rock', 14);
      scatter(b, 'cactus', 4);
      walkers(b, 'scorpion', 4, [10, 22]);
      walkers(b, 'lizard', 3, [16, 34]);
      break;
    case 'camp':
      for (const [dx, dy] of [
        [-90, -80],
        [80, -90],
        [-70, 90],
      ] as const)
        add('tent', cx + dx, cy + dy, rand() * Math.PI);
      add('well', cx, cy);
      add('jeep', cx + 100, cy + 90, rand() * Math.PI);
      scatter(b, 'pot', 8);
      walkers(b, 'camel', 3, [8, 16]);
      walkers(b, 'person', 4);
      break;
    case 'pyramids':
      add('pyramid', cx, cy);
      for (const [dx, dy] of CORNERS) add('obelisk', cx + dx * 140, cy + dy * 140);
      walkers(b, 'camel', 2, [8, 16]);
      walkers(b, 'person', 3);
      break;
    case 'temple':
      add('sphinx', cx, cy + 30);
      add('obelisk', cx - 120, cy - 110);
      add('obelisk', cx + 120, cy - 110);
      scatter(b, 'pot', 8);
      walkers(b, 'person', 5);
      walkers(b, 'scorpion', 2, [10, 22]);
      break;
    case 'dunes':
    default:
      scatter(b, 'cactus', 8);
      scatter(b, ['rock', 'skull', 'tumbleweed'], 16);
      walkers(b, 'lizard', 5, [16, 34]);
      walkers(b, 'scorpion', 6, [10, 22]);
      break;
  }
}

// ── Snowland ─────────────────────────────────────────────────────────────────

const snowZone: Zone = (dist, roll) => {
  if (dist < 0.3) return roll < 0.5 ? 'lake' : 'village';
  if (dist < 0.6)
    return roll < 0.3 ? 'village' : roll < 0.55 ? 'igloos' : roll < 0.8 ? 'firs' : 'park';
  return roll < 0.45 ? 'firs' : roll < 0.7 ? 'igloos' : 'park';
};

function fillSnow(B: Builder, b: Block) {
  const { add, scatter, walkers, rand } = B;
  const cx = b.x + b.size / 2;
  const cy = b.y + b.size / 2;
  B.edges(b, null, ['snowball', 'snowball', 'gift', 'fir'], 0.5);
  switch (b.kind) {
    case 'village':
      for (const [dx, dy] of CORNERS)
        add('chalet', cx + dx * 85, cy + dy * 85, rand() < 0.5 ? 0 : Math.PI / 2);
      scatter(b, 'gift', 8);
      add('snowman', cx, cy);
      walkers(b, 'person', 6);
      walkers(b, 'reindeer', 2, [10, 22]);
      break;
    case 'igloos':
      for (const [dx, dy] of CORNERS)
        add('igloo', cx + dx * 80, cy + dy * 80, rand() * Math.PI * 2);
      scatter(b, ['snowball', 'snowman'], 10);
      walkers(b, 'penguin', 12, [8, 18]);
      break;
    case 'firs':
      scatter(b, 'fir', 14, 34);
      scatter(b, 'snowball', 8);
      walkers(b, 'reindeer', 4, [10, 22]);
      walkers(b, 'polarbear', 1, [8, 16]);
      break;
    case 'lake':
      add('iceberg', cx, cy, rand() * Math.PI);
      walkers(b, 'seal', 5, [6, 14]);
      walkers(b, 'penguin', 8, [8, 18]);
      walkers(b, 'polarbear', 2, [8, 16]);
      break;
    case 'park':
    default:
      scatter(b, 'snowman', 5, 40);
      scatter(b, 'snowball', 22);
      scatter(b, 'sled', 4);
      walkers(b, 'person', 6);
      walkers(b, 'penguin', 4, [8, 18]);
      break;
  }
}

// ── Space ────────────────────────────────────────────────────────────────────

const spaceZone: Zone = (dist, roll) => {
  if (dist < 0.3) return roll < 0.5 ? 'launch' : 'station';
  if (dist < 0.6)
    return roll < 0.3 ? 'base' : roll < 0.55 ? 'crystals' : roll < 0.8 ? 'aliens' : 'craters';
  return roll < 0.45 ? 'craters' : roll < 0.7 ? 'crystals' : 'aliens';
};

function fillSpace(B: Builder, b: Block) {
  const { add, scatter, walkers, ring } = B;
  const cx = b.x + b.size / 2;
  const cy = b.y + b.size / 2;
  B.edges(b, null, ['crystal', 'rock', 'meteor'], 0.5);
  switch (b.kind) {
    case 'crystals':
      scatter(b, 'crystal', 40);
      walkers(b, 'alien', 4, [12, 26]);
      break;
    case 'aliens':
      add('ufo', cx - 70, cy - 60);
      add('ufo', cx + 80, cy + 70);
      scatter(b, 'crystal', 8);
      walkers(b, 'alien', 12, [12, 26]);
      break;
    case 'base':
      add('dome', cx - 70, cy - 60);
      add('dome', cx + 80, cy + 70);
      add('dish', cx + 100, cy - 100);
      walkers(b, 'rover', 3, [10, 20]);
      walkers(b, 'astronaut', 6, [8, 18]);
      break;
    case 'launch':
      add('rocket', cx, cy);
      add('dish', cx - 120, cy + 120);
      add('dish', cx + 120, cy - 120);
      walkers(b, 'astronaut', 4, [8, 18]);
      walkers(b, 'rover', 2, [10, 20]);
      break;
    case 'station':
      add('station', cx, cy);
      ring(cx, cy, 'crystal', 8, 120, 150);
      walkers(b, 'astronaut', 4, [8, 18]);
      walkers(b, 'alien', 2, [12, 26]);
      break;
    case 'craters':
    default:
      scatter(b, 'rock', 12);
      scatter(b, ['crystal', 'meteor'], 12);
      add('boulder', cx + 90, cy - 90);
      walkers(b, 'astronaut', 4, [8, 18]);
      walkers(b, 'alien', 3, [12, 26]);
      break;
  }
}

// ── World ────────────────────────────────────────────────────────────────────

const WORLDS: Record<
  ThemeId,
  { zone: Zone; start: string; fill: (B: Builder, b: Block) => void; traffic: (B: Builder) => void }
> = {
  city: {
    zone: cityZone,
    start: 'park',
    fill: fillCity,
    traffic: (B) =>
      B.traffic(
        [
          ['car', 63],
          ['van', 25],
          ['bus', 12],
        ],
        [3, 5],
        [70, 120],
      ),
  },
  forest: {
    zone: forestZone,
    start: 'meadow',
    fill: fillForest,
    traffic: (B) =>
      B.traffic(
        [
          ['person', 3],
          ['deer', 1],
          ['rabbit', 1],
        ],
        [2, 4],
        [20, 40],
      ),
  },
  sea: {
    zone: seaZone,
    start: 'beach',
    fill: fillSea,
    traffic: (B) =>
      B.traffic(
        [
          ['boat', 40],
          ['dolphin', 20],
          ['yacht', 15],
          ['whale', 8],
          ['ship', 6],
        ],
        [2, 4],
        [45, 90],
      ),
  },
  fruit: {
    zone: fruitZone,
    start: 'berries',
    fill: fillFruit,
    traffic: (B) =>
      B.traffic(
        [
          ['ant', 5],
          ['ladybug', 1],
        ],
        [6, 9],
        [20, 40],
      ),
  },
  farm: {
    zone: farmZone,
    start: 'yard',
    fill: fillFarm,
    traffic: (B) =>
      B.traffic(
        [
          ['tractor', 3],
          ['person', 2],
          ['sheep', 1],
        ],
        [1, 3],
        [25, 55],
      ),
  },
  candy: {
    zone: candyZone,
    start: 'sweets',
    fill: fillCandy,
    traffic: (B) =>
      B.traffic(
        [
          ['gumball', 3],
          ['gummy', 1],
        ],
        [3, 5],
        [30, 60],
      ),
  },
  desert: {
    zone: desertZone,
    start: 'dunes',
    fill: fillDesert,
    traffic: (B) =>
      B.traffic(
        [
          ['jeep', 3],
          ['camel', 3],
          ['tumbleweed', 4],
        ],
        [2, 4],
        [30, 70],
      ),
  },
  snow: {
    zone: snowZone,
    start: 'park',
    fill: fillSnow,
    traffic: (B) =>
      B.traffic(
        [
          ['snowmobile', 4],
          ['sled', 3],
          ['penguin', 2],
          ['reindeer', 1],
        ],
        [2, 4],
        [25, 70],
      ),
  },
  space: {
    zone: spaceZone,
    start: 'craters',
    fill: fillSpace,
    traffic: (B) =>
      B.traffic(
        [
          ['ufo', 3],
          ['satellite', 2],
          ['meteor', 4],
        ],
        [2, 4],
        [40, 100],
      ),
  },
};

export function generateWorld(theme: ThemeId, seed = 1): City {
  const rand = makeRng(seed);
  const def = WORLDS[theme];
  const { blocks, start } = makeBlocks(rand, def.zone, def.start);
  const B = makeBuilder(rand);
  for (const b of blocks) def.fill(B, b);
  def.traffic(B);

  // Keep the start spot clear of anything the newborn hole could not eat yet.
  const startPoint =
    theme === 'city'
      ? { x: start.x + start.size / 2, y: start.y + start.size / 2 - 110 }
      : { x: start.x + start.size / 2, y: start.y + start.size / 2 };
  const objects = B.objects.filter(
    (o) => o.r < 20 || Math.hypot(o.x - startPoint.x, o.y - startPoint.y) > o.r + 50,
  );
  return { theme, size: WORLD, blocks, start, startPoint, objects };
}

export function generateCity(seed = 1): City {
  return generateWorld('city', seed);
}
