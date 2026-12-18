import { Matrix } from '@babylonjs/core/Maths/math.vector';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { BuildingId } from '@frontier/game-data';
import type { BuildingStatus } from '@frontier/simulation';
import {
  BARK,
  DARK_STONE,
  STONE,
  WOOD,
  box,
  cylinder,
  disc,
  ico,
  mergeParts,
  type Part,
} from './models';
import type { Rgb } from './palette';

/*
 * Procedural low-poly building models. Each is built around its footprint's centre at the
 * local origin, unrotated (width along x, depth along z), with y = 0 at ground level. The
 * view rotates and places the mesh.
 */

type Vec3 = [number, number, number];

const THATCH: Rgb = [0.74, 0.62, 0.36];
/** Weathered wooden shingles, the usual roof. */
const DARK_THATCH: Rgb = [0.5, 0.31, 0.19];
/** Painted slate-teal roofs on the settlement's important buildings. */
const ROOF_TEAL: Rgb = [0.2, 0.4, 0.43];
const ROOF_BLUE: Rgb = [0.25, 0.34, 0.45];
const PLANK: Rgb = [0.56, 0.39, 0.24];
const LIGHT_PLANK: Rgb = [0.7, 0.55, 0.36];
const LOG_END: Rgb = [0.72, 0.58, 0.38];
const DARK_WOOD: Rgb = [0.3, 0.2, 0.12];
const FOUNDATION: Rgb = [0.5, 0.49, 0.46];
const WINDOW: Rgb = [0.1, 0.09, 0.08];
const CANVAS: Rgb = [0.86, 0.81, 0.69];
const SACK: Rgb = [0.78, 0.68, 0.48];
const FLAG: Rgb = [0.8, 0.2, 0.16];
const DIRT: Rgb = [0.5, 0.39, 0.26];
const HIDE: Rgb = [0.78, 0.7, 0.55];
const CLAY: Rgb = [0.66, 0.42, 0.28];
const WATER: Rgb = [0.2, 0.42, 0.56];
const ROPE: Rgb = [0.82, 0.76, 0.6];
const BERRY: Rgb = [0.65, 0.15, 0.3];
const FISH: Rgb = [0.75, 0.82, 0.86];
const IRON: Rgb = [0.3, 0.3, 0.32];
const DANGER: Rgb = [0.95, 0.3, 0.25];
const HERB: Rgb = [0.36, 0.55, 0.3];
const EMBER: Rgb = [1, 0.55, 0.15];
const LINEN: Rgb = [0.92, 0.9, 0.84];
const BANNER: Rgb = [0.95, 0.72, 0.3];

/** Visual stage of a construction site, from its progress. */
export type SiteStage = 0 | 1 | 2;

export const siteStage = (progress: number, required: number): SiteStage =>
  Math.min(2, Math.floor((progress / Math.max(1, required)) * 3)) as SiteStage;

/** Statuses that show a marker above the building. */
export function statusMarker(status: BuildingStatus): 'warning' | 'danger' | null {
  switch (status) {
    case 'waitingForBuilders':
    case 'noWorkers':
    case 'missingInputs':
    case 'storageFull':
      return 'warning';
    case 'exhausted':
    case 'empty':
      return 'danger';
    default:
      return null;
  }
}

export interface BuildingModelSpec {
  type: BuildingId;
  /** Footprint before rotation. */
  width: number;
  depth: number;
  /** Completed level (0 = not yet built). */
  level: number;
  /** Present while a site or upgrade is under construction. */
  site: SiteStage | null;
  marker: 'warning' | 'danger' | null;
  /** Crop fields: what stands in the rows (null when fallow). */
  crop?: CropLook | null;
  /** Livestock pens: animals to draw. */
  animals?: number;
}

/** How a field's crop looks: its colour and height (0–1), in coarse steps. */
export interface CropLook {
  color: Rgb;
  /** 0 (just planted) to 1 (ripe), quantized so models are rebuilt a few times per crop. */
  height: number;
}

/** A stable key: two specs with the same key produce the same model. */
export const modelKey = (s: BuildingModelSpec): string =>
  `${s.type}|${s.width}x${s.depth}|${s.level}|${s.site ?? '-'}|${s.marker ?? '-'}|${
    s.crop ? `${s.crop.color.map((c) => c.toFixed(2)).join(',')}:${s.crop.height}` : '-'
  }|${s.animals ?? '-'}`;

/** A crop's look from its colours and growth (permille); five visual steps. */
export function cropLook(young: Rgb, ripe: Rgb, growth: number, isRipe: boolean): CropLook {
  const height = isRipe ? 1 : Math.max(0.2, Math.round((growth / 1000) * 4) / 5);
  const t = isRipe ? 1 : Math.max(0, height - 0.6) / 0.4;
  return {
    color: [0, 1, 2].map((i) => young[i]! + (ripe[i]! - young[i]!) * t) as unknown as Rgb,
    height,
  };
}

export function buildingModel(spec: BuildingModelSpec): VertexData {
  const parts: Part[] = [];
  const add = (data: VertexData, color: Rgb, at: Vec3, extra: Partial<Part> = {}) =>
    parts.push({ data, color, at, ...extra });

  // Every building sits on a slab that hides small differences in ground height.
  const slabColor = spec.level === 0 ? DIRT : ([0.52, 0.42, 0.29] as Rgb);
  add(box(spec.width - 0.08, 0.3, spec.depth - 0.08), slabColor, [0, -0.1, 0]);

  if (spec.level === 0) {
    constructionSite(add, spec.width, spec.depth, spec.site ?? 0);
  } else if (spec.type === 'field') {
    field(add, spec.level, spec.width, spec.depth, spec.crop ?? null);
  } else {
    structure(add, spec.type, spec.level, spec.width, spec.depth);
    if (spec.type === 'pen') sheep(add, spec.animals ?? 0, spec.width, spec.depth);
    if (spec.site !== null) scaffold(add, spec.width, spec.depth);
  }
  // Status markers are drawn as floating icons (see IconsView), not in the model.
  return mergeParts(parts);
}

type Add = (data: VertexData, color: Rgb, at: Vec3, extra?: Partial<Part>) => void;

/** A post of the given height standing on the ground. */
const post = (add: Add, x: number, z: number, height: number, width = 0.1, color = WOOD) =>
  add(cylinder(height, width, width * 1.2, 5), color, [x, height / 2, z]);

/** A square or rectangular pyramid roof whose eaves are at `base`. */
function pyramidRoof(add: Add, w: number, d: number, base: Vec3, height: number, color: Rgb) {
  // A 4-sided cylinder is a diamond; turned 45° it is a square of side diameter/√2.
  const size = Math.SQRT2 * 1.12;
  add(cylinder(height, 0, 1, 4), color, [base[0], base[1] + height / 2, base[2]], {
    scale: [w * size, 1, d * size],
    rotation: [0, Math.PI / 4, 0],
  });
}

/**
 * A triangular prism: ridge along x (length `l`), base `w` wide on y = 0, apex `h` above
 * the middle. Faces are separate so they shade flat.
 */
function prism(l: number, w: number, h: number): VertexData {
  const x0 = -l / 2;
  const x1 = l / 2;
  const z0 = -w / 2;
  const z1 = w / 2;
  const positions: number[] = [];
  const normals: number[] = [];
  const indices: number[] = [];
  const face = (pts: number[][], n: [number, number, number]) => {
    const b = positions.length / 3;
    for (const pt of pts) {
      positions.push(...(pt as [number, number, number]));
      normals.push(...n);
    }
    for (let k = 1; k < pts.length - 1; k++) indices.push(b, b + k, b + k + 1);
  };
  const slope = Math.hypot(h, w / 2);
  face(
    [
      [x0, 0, z0],
      [x0, h, 0],
      [x0, 0, z1],
    ],
    [-1, 0, 0],
  );
  face(
    [
      [x1, 0, z0],
      [x1, 0, z1],
      [x1, h, 0],
    ],
    [1, 0, 0],
  );
  face(
    [
      [x0, 0, z1],
      [x0, h, 0],
      [x1, h, 0],
      [x1, 0, z1],
    ],
    [0, w / 2 / slope, h / slope],
  );
  face(
    [
      [x0, 0, z0],
      [x1, 0, z0],
      [x1, h, 0],
      [x0, h, 0],
    ],
    [0, w / 2 / slope, -h / slope],
  );
  face(
    [
      [x0, 0, z0],
      [x0, 0, z1],
      [x1, 0, z1],
      [x1, 0, z0],
    ],
    [0, -1, 0],
  );
  const vd = new VertexData();
  vd.positions = positions;
  vd.normals = normals;
  vd.indices = indices;
  return vd;
}

/** An `add` that places everything it is given at (x, y, z), turned by `ry`. */
function placed(add: Add, x: number, z: number, ry = 0, y = 0): Add {
  const group = Matrix.RotationY(ry).multiply(Matrix.Translation(x, y, z));
  return (data, color, at, extra = {}) =>
    add(data, color, at, { ...extra, post: extra.post ? extra.post.multiply(group) : group });
}

/**
 * Two roof planes with an overhang, shingle courses and a ridge beam, over walls `d`
 * deep whose tops are at `top`; the ridge runs along x, `h` above the eaves.
 */
function shingledRoof(add: Add, w: number, d: number, top: number, h: number, color: Rgb) {
  const ov = 0.13;
  const half = d / 2 + ov;
  const a = Math.atan2(h, d / 2);
  const length = half / Math.cos(a);
  const t = 0.07;
  const course: Rgb = [color[0] * 0.78, color[1] * 0.78, color[2] * 0.78];
  for (const side of [1, -1]) {
    const cz = (side * half) / 2;
    const cy = top + h - (half / 2) * Math.tan(a) + t / 2 / Math.cos(a);
    add(box(w + ov * 2, t, length), color, [0, cy, cz], { rotation: [side * a, 0, 0] });
    for (const f of [0.35, 0.7]) {
      add(
        box(w + ov * 2 + 0.01, 0.025, 0.05),
        course,
        [0, top + h - half * f * Math.tan(a) + t / Math.cos(a), side * half * f],
        { rotation: [side * a, 0, 0] },
      );
    }
  }
  add(box(w + ov * 2 + 0.04, 0.09, 0.09), DARK_WOOD, [0, top + h + 0.04, 0]);
}

interface HouseOptions {
  /** Footprint of the walls (x by z) and their height. */
  w: number;
  d: number;
  wall: number;
  /** Height of the roof above the eaves. */
  roof: number;
  walls: Rgb;
  roofColor: Rgb;
  /** Ridge along x (gabled) or a hipped pyramid roof. */
  gable?: boolean;
  chimney?: boolean;
  /** Raise the floor (stilts or a plinth). */
  lift?: number;
  /** Door on the +z face, centred unless offset. */
  doorAt?: number;
  windows?: boolean;
}

/**
 * A cabin: stone footing, log or plank walls with banding and corner posts, a framed door
 * on its front (+z) face, shuttered windows and a shingled roof.
 */
function house(add: Add, o: HouseOptions) {
  const lift = o.lift ?? 0;
  const base = lift + 0.12;
  const { w, d, wall } = o;
  // Stone footing.
  if (lift === 0) add(box(w + 0.14, 0.16, d + 0.14), FOUNDATION, [0, 0.06, 0]);
  // Walls, banded like stacked logs, with darker crossed log ends at the corners.
  add(box(w, wall, d), o.walls, [0, base + wall / 2, 0]);
  const band: Rgb = [o.walls[0] * 0.8, o.walls[1] * 0.8, o.walls[2] * 0.8];
  for (let y = base + 0.14; y < base + wall - 0.05; y += 0.17) {
    add(box(w + 0.025, 0.03, d + 0.025), band, [0, y, 0]);
  }
  for (const [x, z] of [
    [-w / 2, -d / 2],
    [w / 2, -d / 2],
    [-w / 2, d / 2],
    [w / 2, d / 2],
  ] as const) {
    add(box(0.11, wall + 0.04, 0.11), DARK_WOOD, [x, base + wall / 2, z]);
  }
  const top = base + wall;
  // Door with a lighter frame and a step.
  const doorX = o.doorAt ?? 0;
  const doorH = Math.min(wall * 0.78, 0.55);
  add(box(0.36, doorH + 0.05, 0.03), LIGHT_PLANK, [doorX, base + doorH / 2, d / 2 + 0.012]);
  add(box(0.27, doorH, 0.035), DARK_WOOD, [doorX, base + doorH / 2 - 0.01, d / 2 + 0.02]);
  if (lift === 0) add(box(0.4, 0.06, 0.16), FOUNDATION, [doorX, 0.08, d / 2 + 0.1]);
  // Windows on the ends and, on long walls, beside the door.
  if (o.windows !== false) {
    const wy = base + wall * 0.58;
    for (const side of [-1, 1]) {
      add(box(0.03, 0.24, 0.3), LIGHT_PLANK, [side * (w / 2 + 0.012), wy, 0]);
      add(box(0.035, 0.17, 0.22), WINDOW, [side * (w / 2 + 0.02), wy, 0]);
    }
    if (w >= 1.3) {
      const wx = doorX + (doorX > 0 ? -1 : 1) * Math.min(0.5, w / 2 - 0.3);
      add(box(0.3, 0.24, 0.03), LIGHT_PLANK, [wx, wy, d / 2 + 0.012]);
      add(box(0.22, 0.17, 0.035), WINDOW, [wx, wy, d / 2 + 0.02]);
    }
  }
  if (o.gable !== false) {
    add(prism(w - 0.02, d, o.roof), o.walls, [0, top, 0]);
    shingledRoof(add, w, d, top, o.roof, o.roofColor);
  } else {
    pyramidRoof(add, w, d, [0, top, 0], o.roof, o.roofColor);
  }
  if (o.chimney) {
    add(box(0.22, o.roof + 0.45, 0.22), FOUNDATION, [
      w / 2 - 0.28,
      top + (o.roof + 0.45) / 2,
      -d / 4,
    ]);
    add(box(0.26, 0.06, 0.26), DARK_STONE, [w / 2 - 0.28, top + o.roof + 0.47, -d / 4]);
  }
}

/** Walls with a pyramid or gabled roof: a cabin placed at `at`, its door facing +z. */
function hut(
  add: Add,
  w: number,
  d: number,
  wallHeight: number,
  roofHeight: number,
  walls: Rgb,
  roof: Rgb,
  options: { at?: [number, number]; gable?: boolean; lift?: number; chimney?: boolean } = {},
) {
  const [x, z] = options.at ?? [0, 0];
  house(placed(add, x, z), {
    w,
    d,
    wall: wallHeight,
    roof: roofHeight,
    walls,
    roofColor: roof,
    gable: options.gable ?? true,
    lift: options.lift ?? 0,
    chimney: options.chimney ?? false,
  });
}

/** An axe: a handle with an iron head, lying at an angle or stuck in a block. */
function axe(add: Add, x: number, y: number, z: number, tilt = 0.5) {
  add(box(0.035, 0.38, 0.035), LIGHT_PLANK, [x, y + 0.19, z], { rotation: [0, 0, tilt] });
  add(box(0.03, 0.09, 0.13), IRON, [x - Math.sin(tilt) * 0.17, y + 0.34, z], {
    rotation: [0, 0, tilt],
  });
}

/** A few filled sacks. */
function sacks(add: Add, x: number, z: number, count = 3) {
  for (let k = 0; k < count; k++) {
    add(ico(0.13, 1), SACK, [x + (k % 2) * 0.2, 0.11 + Math.floor(k / 2) * 0.15, z + k * 0.08], {
      scale: [1, 1.1, 0.85],
    });
  }
}

/** A flag on a pole: the settlement's red banner, as seen across the valley. */
function flag(add: Add, x: number, z: number, height: number, color: Rgb = FLAG) {
  add(cylinder(height, 0.035, 0.05, 5), DARK_WOOD, [x, height / 2, z]);
  add(box(0.02, 0.26, 0.42), color, [x, height - 0.18, z + 0.22]);
}

/** A pile of logs lying along x. */
function logPile(add: Add, x: number, z: number, length: number, rows: number) {
  for (let row = 0; row < rows; row++) {
    const count = rows - row + 1;
    for (let k = 0; k < count; k++) {
      add(
        cylinder(length, 0.18, 0.18, 6),
        BARK,
        [x, 0.1 + row * 0.15, z + (k - (count - 1) / 2) * 0.18],
        {
          rotation: [0, 0, Math.PI / 2],
        },
      );
    }
  }
}

function crate(add: Add, x: number, z: number, size = 0.35, color = LIGHT_PLANK) {
  add(box(size, size, size), color, [x, size / 2, z]);
}

function barrel(add: Add, x: number, z: number, height = 0.45, color = PLANK) {
  add(cylinder(height, 0.32, 0.3, 8), color, [x, height / 2, z]);
}

function constructionSite(add: Add, w: number, d: number, stage: SiteStage) {
  const hx = w / 2 - 0.2;
  const hz = d / 2 - 0.2;
  const height = 0.5 + stage * 0.45;
  for (const [x, z] of [
    [-hx, -hz],
    [hx, -hz],
    [-hx, hz],
    [hx, hz],
  ] as const) {
    post(add, x, z, height, 0.09, LIGHT_PLANK);
  }
  if (stage >= 1) {
    add(box(w - 0.4, 0.07, 0.07), LIGHT_PLANK, [0, height, -hz]);
    add(box(w - 0.4, 0.07, 0.07), LIGHT_PLANK, [0, height, hz]);
    add(box(0.07, 0.07, d - 0.4), LIGHT_PLANK, [-hx, height, 0]);
    add(box(0.07, 0.07, d - 0.4), LIGHT_PLANK, [hx, height, 0]);
  }
  if (stage >= 2) {
    // Half-built walls on two sides.
    add(box(w - 0.4, height * 0.6, 0.06), PLANK, [0, height * 0.3, -hz]);
    add(box(0.06, height * 0.6, d - 0.4), PLANK, [-hx, height * 0.3, 0]);
  }
  // Materials waiting to be used.
  for (let k = 0; k < 3 - stage; k++) {
    add(box(0.9, 0.06, 0.16), PLANK, [
      w / 2 - 0.65,
      0.08 + k * 0.07,
      -d / 2 + 0.35 + (k % 2) * 0.02,
    ]);
  }
  add(ico(0.14, 0), STONE, [-w / 2 + 0.4, 0.07, d / 2 - 0.4]);
  // Footing stones laid out along the walls to come.
  for (let i = 0; i < 4; i++) {
    const t = -1 + (2 * i + 1) / 4;
    add(box(0.18, 0.1, 0.14), FOUNDATION, [t * hx, 0.05, -hz]);
    add(box(0.14, 0.1, 0.18), FOUNDATION, [-hx, 0.05, t * hz]);
  }
  // A sawhorse and a mallet left on site.
  add(box(0.4, 0.04, 0.05), WOOD, [w / 2 - 0.45, 0.28, d / 2 - 0.35]);
  for (const x of [w / 2 - 0.6, w / 2 - 0.3]) {
    add(box(0.04, 0.3, 0.04), WOOD, [x, 0.14, d / 2 - 0.3], { rotation: [0.3, 0, 0] });
  }
  add(box(0.035, 0.3, 0.035), LIGHT_PLANK, [0, 0.03, d / 2 - 0.5], {
    rotation: [Math.PI / 2, 0.8, 0],
  });
}

/** Poles around a building being upgraded. */
function scaffold(add: Add, w: number, d: number) {
  const hx = w / 2 + 0.02;
  const hz = d / 2 + 0.02;
  for (const [x, z] of [
    [-hx, -hz],
    [hx, -hz],
    [-hx, hz],
    [hx, hz],
  ] as const) {
    post(add, x, z, 2, 0.06, LIGHT_PLANK);
  }
  add(box(w + 0.1, 0.05, 0.05), LIGHT_PLANK, [0, 1.4, -hz]);
  add(box(0.05, 0.05, d + 0.1), LIGHT_PLANK, [hx, 1.4, 0]);
}

function structure(add: Add, type: BuildingId, level: number, w: number, d: number) {
  switch (type) {
    case 'camp':
      // The camp is drawn by the world view (it predates the building system).
      break;
    case 'shelter':
      if (level === 1) {
        // Lean-to: a pitched hide-and-bark roof on a log frame, a bedroll and a few logs.
        post(add, -0.7, -0.55, 1.15, 0.1, BARK);
        post(add, 0.7, -0.55, 1.15, 0.1, BARK);
        post(add, -0.7, 0.55, 0.4, 0.09, BARK);
        post(add, 0.7, 0.55, 0.4, 0.09, BARK);
        add(cylinder(1.6, 0.09, 0.09, 6), BARK, [0, 1.12, -0.55], {
          rotation: [0, 0, Math.PI / 2],
        });
        add(box(1.75, 0.07, 1.45), HIDE, [0, 0.8, 0.02], { rotation: [0.5, 0, 0] });
        for (const x of [-0.5, 0, 0.5]) {
          add(box(0.06, 0.04, 1.45), DARK_WOOD, [x, 0.84, 0.0], { rotation: [0.5, 0, 0] });
        }
        add(box(0.08, 0.6, 1.2), [0.62, 0.5, 0.33], [-0.72, 0.45, -0.05], {
          rotation: [0.5, 0, 0],
        });
        add(box(1.1, 0.07, 0.5), [0.55, 0.32, 0.24], [0.05, 0.05, -0.15]);
        add(cylinder(0.3, 0.12, 0.12, 6), CANVAS, [0.45, 0.1, -0.15], {
          rotation: [0, 0, Math.PI / 2],
        });
        logPile(add, 0.55, 0.75, 0.5, 1);
      } else {
        house(add, {
          w: 1.45,
          d: 1.25,
          wall: 0.75,
          roof: 0.6,
          walls: PLANK,
          roofColor: ROOF_TEAL,
          chimney: true,
        });
        add(box(0.5, 0.06, 0.08), DARK_WOOD, [0.45, 0.45, 0.66]);
        barrel(add, -0.75, 0.78, 0.35);
      }
      break;
    case 'woodcutter':
      hut(add, 1.15, 0.95, 0.7, 0.5, PLANK, DARK_THATCH, { at: [-0.32, -0.4] });
      logPile(add, 0.42, 0.5, 0.95, level >= 2 ? 3 : 2);
      // Chopping block with an axe in it, and split firewood beside it.
      add(cylinder(0.28, 0.34, 0.38, 8), BARK, [-0.55, 0.14, 0.62]);
      add(disc(0.17, 8), LOG_END, [-0.55, 0.285, 0.62], { rotation: [Math.PI / 2, 0, 0] });
      axe(add, -0.5, 0.26, 0.62, 0.45);
      for (let k = 0; k < 4; k++) {
        add(
          box(0.07, 0.07, 0.3),
          LOG_END,
          [-0.15 + (k % 2) * 0.09, 0.04 + Math.floor(k / 2) * 0.07, 0.8],
          {
            rotation: [0, 0.3, 0],
          },
        );
      }
      // Sawhorse.
      for (const x of [0.62, 0.9]) {
        add(box(0.04, 0.36, 0.04), WOOD, [x, 0.17, -0.55], { rotation: [0.35, 0, 0] });
        add(box(0.04, 0.36, 0.04), WOOD, [x, 0.17, -0.75], { rotation: [-0.35, 0, 0] });
      }
      add(box(0.36, 0.04, 0.05), WOOD, [0.76, 0.32, -0.65]);
      if (level >= 2) logPile(add, 0.55, -0.15, 0.7, 2);
      break;
    case 'quarry':
      hut(add, 0.95, 0.8, 0.6, 0.45, PLANK, ROOF_BLUE, { at: [-0.45, -0.52] });
      // Cut blocks, stacked and loose.
      for (const [x, z, sx, y] of [
        [0.35, 0.45, 0.34, 0],
        [0.7, 0.45, 0.3, 0],
        [0.52, 0.45, 0.3, 0.3],
        [0.75, 0.1, 0.26, 0],
        [0.2, 0.8, 0.28, 0],
      ] as const) {
        add(box(sx * 1.3, sx * 0.9, sx), STONE, [x, y + (sx * 0.9) / 2, z], {
          rotation: [0, x * 1.5, 0],
        });
      }
      // Rubble and a pick.
      for (const [x, z] of [
        [-0.55, 0.55],
        [-0.35, 0.75],
        [-0.7, 0.8],
      ] as const) {
        add(ico(0.12, 0), DARK_STONE, [x, 0.06, z], { scale: [1, 0.6, 1] });
      }
      add(box(0.035, 0.4, 0.035), LIGHT_PLANK, [-0.2, 0.06, 0.4], {
        rotation: [Math.PI / 2, 0.6, 0],
      });
      add(box(0.3, 0.04, 0.04), IRON, [-0.31, 0.06, 0.56], { rotation: [0, 0.6, 0] });
      // A tripod hoist with a hanging block.
      for (let k = 0; k < 3; k++) {
        const a = (k / 3) * Math.PI * 2;
        add(
          cylinder(1.6, 0.05, 0.06, 5),
          WOOD,
          [0.45 + Math.cos(a) * 0.25, 0.75, -0.2 + Math.sin(a) * 0.25],
          {
            rotation: [Math.sin(a) * 0.3, 0, -Math.cos(a) * 0.3],
          },
        );
      }
      add(cylinder(0.55, 0.02, 0.02, 3), ROPE, [0.45, 1.15, -0.2]);
      add(box(0.22, 0.16, 0.18), STONE, [0.45, 0.82, -0.2]);
      if (level >= 2) add(box(0.5, 0.45, 0.5), DARK_STONE, [-0.6, 0.22, 0.2]);
      break;
    case 'forager':
      hut(add, 1.0, 1.0, 0.6, 0.7, PLANK, THATCH, { at: [-0.4, -0.35] });
      for (const [x, z] of [
        [0.45, 0.5],
        [0.75, 0.2],
        [0.15, 0.75],
      ] as const) {
        add(cylinder(0.25, 0.34, 0.26, 7), THATCH, [x, 0.13, z]);
        add(ico(0.1, 0), BERRY, [x, 0.26, z]);
      }
      // Drying rack.
      post(add, 0.3, -0.7, 0.7, 0.05);
      post(add, 0.85, -0.7, 0.7, 0.05);
      add(box(0.6, 0.04, 0.04), WOOD, [0.57, 0.65, -0.7]);
      if (level >= 2) hut(add, 0.7, 0.6, 0.45, 0.45, PLANK, THATCH, { at: [0.55, -0.25] });
      break;
    case 'fishingHut':
      hut(add, 1.1, 1.0, 0.6, 0.6, PLANK, DARK_THATCH, {
        at: [-0.3, -0.3],
        lift: 0.25,
        gable: true,
      });
      for (const [x, z] of [
        [-0.75, -0.7],
        [0.15, -0.7],
        [-0.75, 0.1],
        [0.15, 0.1],
      ] as const) {
        post(add, x, z, 0.3, 0.08);
      }
      // Net on a frame.
      post(add, 0.45, 0.4, 0.8, 0.05);
      post(add, 0.85, 0.75, 0.8, 0.05);
      add(box(0.55, 0.5, 0.02), ROPE, [0.65, 0.5, 0.57], { rotation: [0, -0.7, 0] });
      add(ico(0.08, 0), FISH, [0.4, 0.1, 0.8], { scale: [1.8, 0.4, 0.8] });
      barrel(add, -0.65, 0.65, 0.4);
      break;
    case 'waterCollector':
      if (level === 1) {
        // Rain barrels under a hide funnel, and a bucket.
        barrel(add, -0.3, -0.2, 0.7);
        barrel(add, 0.45, 0.35, 0.5);
        barrel(add, 0.55, -0.35, 0.45);
        add(disc(0.14, 8), WATER, [-0.3, 0.71, -0.2], { rotation: [Math.PI / 2, 0, 0] });
        add(disc(0.12, 8), WATER, [0.45, 0.51, 0.35], { rotation: [Math.PI / 2, 0, 0] });
        post(add, 0.25, -0.75, 1.2, 0.05, BARK);
        post(add, -0.85, 0.3, 1.2, 0.05, BARK);
        post(add, -0.75, -0.75, 1.2, 0.05, BARK);
        add(cylinder(0.3, 1.0, 0.15, 7), HIDE, [-0.3, 1.05, -0.2]);
        add(cylinder(0.14, 0.12, 0.1, 6), PLANK, [-0.6, 0.07, 0.55]);
      } else {
        // A stone well with a roofed windlass and a bucket on the rim.
        add(cylinder(0.55, 1.05, 1.1, 10), STONE, [0, 0.27, 0]);
        add(cylinder(0.08, 1.12, 1.12, 10), FOUNDATION, [0, 0.57, 0]);
        add(disc(0.44, 10), WATER, [0, 0.48, 0], { rotation: [Math.PI / 2, 0, 0] });
        post(add, -0.52, 0, 1.45, 0.08, DARK_WOOD);
        post(add, 0.52, 0, 1.45, 0.08, DARK_WOOD);
        add(cylinder(1.05, 0.09, 0.09, 6), WOOD, [0, 1.1, 0], { rotation: [0, 0, Math.PI / 2] });
        add(cylinder(0.5, 0.015, 0.015, 3), ROPE, [0, 0.85, 0]);
        add(cylinder(0.14, 0.13, 0.11, 6), PLANK, [0, 0.62, 0]);
        shingledRoof(add, 1.2, 0.9, 1.45, 0.42, ROOF_TEAL);
        add(cylinder(0.16, 0.13, 0.11, 6), PLANK, [0.65, 0.65, 0.3]);
      }
      break;
    case 'clayDigger':
      add(disc(0.55, 9), [0.32, 0.22, 0.15], [0.3, 0.06, 0.3], { rotation: [Math.PI / 2, 0, 0] });
      add(ico(0.35, 0), CLAY, [-0.45, 0.12, 0.45], { scale: [1, 0.5, 1] });
      hut(add, 0.8, 0.7, 0.55, 0.45, PLANK, DARK_THATCH, { at: [-0.45, -0.5] });
      for (let k = 0; k < 4; k++) {
        add(box(0.22, 0.12, 0.16), CLAY, [
          0.35 + (k % 2) * 0.25,
          0.06 + Math.floor(k / 2) * 0.12,
          -0.55,
        ]);
      }
      add(box(0.05, 0.6, 0.05), WOOD, [0.65, 0.3, 0.75], { rotation: [0.3, 0, 0.2] });
      break;
    case 'toolWorkshop':
      // A workshop with a forge chimney, an anvil, a workbench and a grindstone.
      house(placed(add, -0.1, -0.35), {
        w: 1.45,
        d: 1.0,
        wall: 0.75,
        roof: 0.55,
        walls: PLANK,
        roofColor: ROOF_TEAL,
        chimney: true,
      });
      add(cylinder(0.25, 0.12, 0.16, 6), DARK_WOOD, [0.55, 0.12, 0.55]);
      add(box(0.3, 0.1, 0.13), IRON, [0.55, 0.3, 0.55]);
      add(box(0.1, 0.06, 0.1), IRON, [0.72, 0.31, 0.55]);
      add(box(0.75, 0.06, 0.32), LIGHT_PLANK, [-0.35, 0.42, 0.62]);
      for (const x of [-0.65, -0.05]) post(add, x, 0.62, 0.4, 0.05, DARK_WOOD);
      add(box(0.18, 0.1, 0.12), IRON, [-0.5, 0.5, 0.6]);
      axe(add, -0.2, 0.42, 0.62, 1.4);
      add(cylinder(0.08, 0.34, 0.34, 10), STONE, [0.85, 0.3, 0.05], {
        rotation: [Math.PI / 2, 0, 0],
      });
      post(add, 0.85, -0.05, 0.3, 0.04, DARK_WOOD);
      post(add, 0.85, 0.15, 0.3, 0.04, DARK_WOOD);
      crate(add, 0.85, 0.8, 0.25);
      break;
    case 'stockpileYard': {
      // A fenced yard of logs, stone, crates, barrels and sacks; the gate on the front.
      const hx = w / 2 - 0.12;
      const hz = d / 2 - 0.12;
      const fence = level >= 2 ? LIGHT_PLANK : WOOD;
      for (const y of [0.22, 0.45]) {
        add(box(w - 0.24, 0.05, 0.05), fence, [0, y, -hz]);
        add(box(0.05, 0.05, d - 0.24), fence, [-hx, y, 0]);
        add(box(0.05, 0.05, d - 0.24), fence, [hx, y, 0]);
        add(box(w / 2 - 0.6, 0.05, 0.05), fence, [-(w / 4 + 0.15), y, hz]);
        add(box(w / 2 - 0.6, 0.05, 0.05), fence, [w / 4 + 0.15, y, hz]);
      }
      for (const [x, z] of [
        [-hx, -hz],
        [hx, -hz],
        [-hx, hz],
        [hx, hz],
        [-0.45, hz],
        [0.45, hz],
        [0, -hz],
        [-hx, 0],
        [hx, 0],
      ] as const) {
        post(add, x, z, 0.6, 0.07, fence);
      }
      logPile(add, -0.5, -0.55, 1.1, level >= 2 ? 3 : 2);
      for (const [x, z, y] of [
        [0.55, -0.65, 0],
        [0.95, -0.6, 0],
        [0.75, -0.62, 0.35],
        [0.95, -0.2, 0],
      ] as const) {
        add(box(0.35, 0.35, 0.35), LIGHT_PLANK, [x, y + 0.175, z]);
        add(box(0.36, 0.04, 0.36), PLANK, [x, y + 0.2, z]);
      }
      barrel(add, 0.55, 0.15, 0.42);
      barrel(add, 0.9, 0.35, 0.42);
      sacks(add, -0.95, 0.35);
      add(ico(0.3, 0), STONE, [-0.4, 0.15, 0.55], { scale: [1, 0.6, 1] });
      add(ico(0.22, 0), DARK_STONE, [-0.1, 0.1, 0.72], { scale: [1, 0.6, 1] });
      if (level >= 2) {
        // A roofed rack along the back fence.
        for (const x of [0.2, 1.2]) {
          post(add, x, -0.85, 1.15, 0.06, DARK_WOOD);
          post(add, x, 0.05, 0.95, 0.06, DARK_WOOD);
        }
        add(box(1.2, 0.07, 1.15), ROOF_TEAL, [0.7, 1.08, -0.4], { rotation: [-0.2, 0, 0] });
      }
      break;
    }
    case 'granary':
      // Raised on stilts against damp and pests, with a conical thatch roof.
      for (const [x, z] of [
        [-0.55, -0.55],
        [0.55, -0.55],
        [-0.55, 0.55],
        [0.55, 0.55],
      ] as const) {
        post(add, x, z, 0.4, 0.1);
      }
      add(cylinder(0.75, 1.3, 1.3, 10), CLAY, [0, 0.4 + 0.375, 0]);
      add(cylinder(0.8, 0, 1.7, 10), THATCH, [0, 1.15 + 0.4, 0]);
      add(box(0.06, 0.5, 0.3), WOOD, [0.45, 0.25, 0.8], { rotation: [0.5, 0, 0] });
      break;
    case 'cistern':
      add(cylinder(0.8, 1.6, 1.7, 12), STONE, [0, 0.4, 0]);
      add(cylinder(0.08, 1.7, 1.7, 12), DARK_STONE, [0, 0.82, 0]);
      add(disc(0.72, 12), WATER, [0, 0.76, 0], { rotation: [Math.PI / 2, 0, 0] });
      add(cylinder(0.5, 0.12, 0.12, 6), WOOD, [0.75, 1.0, 0.4], { rotation: [0.6, 0, 0] });
      break;
    case 'storehouse':
      // A long hall with wide double doors, crates and barrels waiting outside.
      house(add, { w: 1.75, d: 1.3, wall: 0.85, roof: 0.65, walls: PLANK, roofColor: ROOF_TEAL });
      add(box(0.5, 0.6, 0.04), DARK_WOOD, [0, 0.42, 0.67]);
      add(box(0.02, 0.6, 0.045), LIGHT_PLANK, [0, 0.42, 0.69]);
      crate(add, 0.82, 0.85, 0.28);
      crate(add, 0.55, 0.88, 0.22);
      barrel(add, -0.8, 0.85, 0.38);
      sacks(add, -0.45, 0.85, 2);
      break;
    case 'pen': {
      // A rail fence with a small shelter in one corner.
      const hx = w / 2 - 0.12;
      const hz = d / 2 - 0.12;
      for (const y of [0.25, 0.45]) {
        add(box(w - 0.24, 0.05, 0.05), WOOD, [0, y, -hz]);
        add(box(w - 0.24, 0.05, 0.05), WOOD, [0, y, hz]);
        add(box(0.05, 0.05, d - 0.24), WOOD, [-hx, y, 0]);
        add(box(0.05, 0.05, d - 0.24), WOOD, [hx, y, 0]);
      }
      for (let i = 0; i <= 3; i++) {
        const t = -1 + (2 * i) / 3;
        post(add, t * hx, -hz, 0.55, 0.06);
        post(add, t * hx, hz, 0.55, 0.06);
        post(add, -hx, t * hz, 0.55, 0.06);
        post(add, hx, t * hz, 0.55, 0.06);
      }
      const shed = level >= 2 ? 1.3 : 0.9;
      add(
        box(shed, 0.06, shed * 0.8),
        DARK_THATCH,
        [hx - shed / 2 - 0.05, 0.75, -hz + shed * 0.4],
        {
          rotation: [0.15, 0, 0],
        },
      );
      post(add, hx - 0.1, -hz + 0.05, 0.75, 0.05);
      post(add, hx - shed, -hz + 0.05, 0.75, 0.05);
      post(add, hx - 0.1, -hz + shed * 0.8, 0.65, 0.05);
      post(add, hx - shed, -hz + shed * 0.8, 0.65, 0.05);
      add(box(0.5, 0.12, 0.2), PLANK, [-hx + 0.4, 0.06, hz - 0.3]); // feeding trough
      break;
    }
    case 'watchfire': {
      // A ring of stones around a fire on a raised hearth; the beacon adds a tall tripod.
      add(cylinder(0.2, 0.42, 0.45, 8), STONE, [0, 0.1, 0]);
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2;
        add(box(0.06, 0.06, 0.4), WOOD, [Math.cos(a) * 0.08, 0.26, Math.sin(a) * 0.08], {
          rotation: [0, a, 0.4],
        });
      }
      add(ico(0.13, 0), EMBER, [0, 0.33, 0], { scale: [1, 1.6, 1] });
      if (level >= 2) {
        for (let i = 0; i < 3; i++) {
          const a = (i / 3) * Math.PI * 2;
          post(add, Math.cos(a) * 0.32, Math.sin(a) * 0.32, 1.2, 0.04);
        }
        add(cylinder(0.15, 0.2, 0.15, 6), DARK_STONE, [0, 1.2, 0]);
        add(ico(0.1, 0), EMBER, [0, 1.35, 0], { scale: [1, 1.5, 1] });
      }
      break;
    }
    case 'outpost': {
      // A lookout platform on four poles with a banner and a small fire; the stockade
      // rings it with pointed stakes and raises the lookout.
      const tall = level >= 2 ? 1.9 : 1.35;
      const at = level >= 2 ? 0 : -0.25;
      for (const [x, z] of [
        [at - 0.3, at - 0.3],
        [at + 0.3, at - 0.3],
        [at - 0.3, at + 0.3],
        [at + 0.3, at + 0.3],
      ] as const) {
        post(add, x, z, tall, 0.06);
      }
      add(box(0.8, 0.07, 0.8), PLANK, [at, tall, at]);
      pyramidRoof(add, 0.75, 0.75, [at, tall + 0.4, at], 0.3, DARK_THATCH);
      post(add, at - 0.3, at - 0.3, tall + 0.4, 0.05);
      post(add, at + 0.3, at + 0.3, tall + 0.4, 0.05);
      post(add, at - 0.3, at + 0.3, tall + 0.4, 0.05);
      post(add, at + 0.3, at - 0.3, tall + 0.4, 0.05);
      // A banner on a pole, in the border's gold.
      post(add, 0.7, -0.7, tall + 0.9, 0.035);
      add(box(0.04, 0.32, 0.5), BANNER, [0.7, tall + 0.7, -0.45]);
      // A fire ring.
      add(cylinder(0.1, 0.25, 0.28, 7), STONE, [0.55, 0.05, 0.55]);
      add(ico(0.1, 0), EMBER, [0.55, 0.16, 0.55], { scale: [1, 1.5, 1] });
      if (level >= 2) {
        const edge = w / 2 - 0.08;
        for (let i = 0; i < 9; i++) {
          const t = -edge + (2 * edge * i) / 8;
          for (const [x, z] of [
            [t, -edge],
            [t, edge],
            [-edge, t],
            [edge, t],
          ] as const) {
            if (Math.abs(x) < 0.2 && z === edge) continue; // the gate
            add(cylinder(0.75, 0, 0.09, 5), BARK, [x, 0.8, z]);
            add(cylinder(0.6, 0.09, 0.09, 5), BARK, [x, 0.3, z]);
          }
        }
      } else {
        crate(add, -0.6, 0.6, 0.3);
      }
      break;
    }
    case 'palisade':
      if (level >= 2) {
        // A block of dressed stone with a crenellated top.
        add(box(0.98, 0.85, 0.98), STONE, [0, 0.425, 0]);
        for (const [x, z] of [
          [-0.33, -0.33],
          [0.33, -0.33],
          [-0.33, 0.33],
          [0.33, 0.33],
        ] as const) {
          add(box(0.28, 0.2, 0.28), DARK_STONE, [x, 0.95, z]);
        }
      } else {
        // Sharpened stakes packed across the whole tile, so neighbours join into a wall.
        for (const x of [-0.33, 0, 0.33]) {
          for (const z of [-0.33, 0, 0.33]) {
            const h = 0.75 + ((x + z) * 7 + 3) * 0.015;
            add(cylinder(h, 0.12, 0.12, 5), BARK, [x, h / 2, z]);
            add(cylinder(0.22, 0, 0.12, 5), BARK, [x, h + 0.11, z]);
          }
        }
        add(box(0.98, 0.06, 0.06), ROPE, [0, 0.45, 0]);
      }
      break;
    case 'gate': {
      // Two heavy posts and a lintel framing a pair of plank doors (across x).
      post(add, -0.42, 0, 1.15, 0.16, BARK);
      post(add, 0.42, 0, 1.15, 0.16, BARK);
      add(box(1.0, 0.12, 0.18), WOOD, [0, 1.1, 0]);
      for (const x of [-0.19, 0.19]) add(box(0.36, 0.85, 0.07), PLANK, [x, 0.47, 0]);
      if (level >= 2) {
        for (const y of [0.2, 0.47, 0.74]) add(box(0.8, 0.06, 0.1), IRON, [0, y, 0]);
      } else {
        add(box(0.75, 0.06, 0.09), WOOD, [0, 0.47, 0], { rotation: [0, 0, 0.75] });
      }
      break;
    }
    case 'watchtower': {
      // A lookout on four braced legs with a railing, a roof, a ladder and the red banner;
      // the stone tower stands on a stone base and rises higher.
      const base = level >= 2 ? 1.1 : 0;
      const top = level >= 2 ? 3.1 : 2.4;
      if (level >= 2) {
        add(box(1.5, base, 1.5), STONE, [0, base / 2, 0]);
        add(box(1.56, 0.1, 1.56), FOUNDATION, [0, base, 0]);
      }
      for (const [x, z] of [
        [-0.6, -0.6],
        [0.6, -0.6],
        [-0.6, 0.6],
        [0.6, 0.6],
      ] as const) {
        post(add, x, z, top + 0.9, 0.13, BARK);
      }
      // Cross bracing on every side.
      const span = top - base;
      const len = Math.hypot(1.2, span * 0.55);
      const tilt = Math.atan2(span * 0.55, 1.2);
      for (const [rx, rz, alongX] of [
        [0, -0.6, true],
        [0, 0.6, true],
        [-0.6, 0, false],
        [0.6, 0, false],
      ] as const) {
        for (const sign of [1, -1]) {
          if (alongX) {
            add(box(len, 0.06, 0.06), WOOD, [rx, base + span * 0.32, rz], {
              rotation: [0, 0, sign * tilt],
            });
          } else {
            add(box(0.06, 0.06, len), WOOD, [rx, base + span * 0.32, rz], {
              rotation: [sign * tilt, 0, 0],
            });
          }
        }
      }
      add(box(1.6, 0.1, 1.6), PLANK, [0, top, 0]);
      for (const [x, z, sw, sd] of [
        [0, -0.75, 1.6, 0.06],
        [0, 0.75, 1.6, 0.06],
        [-0.75, 0, 0.06, 1.6],
        [0.75, 0, 0.06, 1.6],
      ] as const) {
        add(box(sw, 0.06, sd), LIGHT_PLANK, [x, top + 0.38, z]);
        add(box(sw, 0.06, sd), LIGHT_PLANK, [x, top + 0.18, z]);
      }
      pyramidRoof(add, 1.55, 1.55, [0, top + 0.9, 0], 0.55, ROOF_TEAL);
      flag(add, 0, 0, top + 2.0);
      // A ladder up the front.
      for (const x of [-0.15, 0.15]) {
        add(box(0.04, top, 0.04), WOOD, [x, top / 2, 0.82]);
      }
      for (let y = 0.25; y < top; y += 0.25) {
        add(box(0.32, 0.03, 0.03), LIGHT_PLANK, [0, y, 0.82]);
      }
      break;
    }
    case 'guardhouse': {
      // A plank hut with a rack of spears and a straw target to drill against; the
      // barracks is a longer hall with a banner.
      if (level >= 2)
        hut(add, 1.9, 1.2, 0.85, 0.65, PLANK, ROOF_TEAL, { gable: true, at: [0, -0.35] });
      else hut(add, 1.2, 1.0, 0.75, 0.6, PLANK, DARK_THATCH, { at: [-0.35, -0.4] });
      // Spear rack.
      add(box(0.6, 0.06, 0.06), WOOD, [0.55, 0.45, -0.55]);
      for (const x of [0.35, 0.5, 0.65, 0.8]) {
        add(cylinder(0.9, 0.03, 0.03, 4), WOOD, [x, 0.45, -0.5], { rotation: [0.15, 0, 0] });
        add(cylinder(0.1, 0, 0.05, 4), IRON, [x, 0.95, -0.43]);
      }
      // Straw target on a post.
      post(add, -0.45, 0.55, 0.55, 0.06);
      add(cylinder(0.08, 0.36, 0.36, 10), THATCH, [-0.45, 0.6, 0.55], {
        rotation: [Math.PI / 2, 0, 0],
      });
      add(cylinder(0.09, 0.12, 0.12, 8), DANGER, [-0.45, 0.6, 0.55], {
        rotation: [Math.PI / 2, 0, 0],
      });
      if (level >= 2) {
        post(add, 0.8, 0.8, 1.5, 0.04);
        add(box(0.04, 0.3, 0.45), DANGER, [0.8, 1.3, 0.6]);
      }
      break;
    }
    case 'herbalist':
      // A small hut with bundles of herbs drying under the eaves and a bed of plants.
      hut(add, 1.1, 1.0, 0.65, 0.6, PLANK, THATCH, { at: [-0.3, -0.3] });
      for (const x of [-0.6, -0.35, -0.1]) {
        add(box(0.08, 0.22, 0.08), HERB, [x, 0.55, 0.25]);
      }
      add(box(0.9, 0.08, 0.5), SOIL, [0.3, 0.04, 0.6]);
      for (const [x, z] of [
        [0.0, 0.5],
        [0.3, 0.7],
        [0.6, 0.5],
        [0.45, 0.45],
      ] as const) {
        add(ico(0.1, 0), HERB, [x, 0.14, z]);
      }
      if (level >= 2) {
        barrel(add, 0.6, -0.55, 0.35);
        crate(add, 0.25, -0.6, 0.25);
      }
      break;
    case 'healer': {
      // A long hall of clay and thatch with a white cloth over the door; the infirmary
      // adds a wing.
      hut(add, 2.0, 1.4, 0.8, 0.7, CLAY, ROOF_BLUE, { gable: true, at: [0, -0.3], chimney: true });
      add(box(0.5, 0.55, 0.04), LINEN, [0, 0.3, 0.47]);
      add(cylinder(0.08, 0.35, 0.35, 8), DARK_STONE, [0.9, 0.04, 0.95]);
      add(cylinder(0.35, 0.04, 0.04, 4), WOOD, [0.9, 0.2, 0.95]);
      if (level >= 2) hut(add, 1.0, 1.0, 0.7, 0.55, CLAY, DARK_THATCH, { at: [-0.9, 0.85] });
      else crate(add, -0.9, 0.9, 0.3);
      break;
    }
  }
}

const SOIL: Rgb = [0.36, 0.26, 0.17];
const FURROW: Rgb = [0.3, 0.21, 0.13];
const WOOL: Rgb = [0.92, 0.9, 0.84];
const SHEEP_FACE: Rgb = [0.2, 0.18, 0.17];

/** Tilled rows, with the crop standing in them; a ditch along one side when irrigated. */
function field(add: Add, level: number, w: number, d: number, crop: CropLook | null) {
  add(box(w - 0.12, 0.06, d - 0.12), SOIL, [0, 0.06, 0]);
  const rows = Math.round(w * 2);
  const pitch = (w - 0.4) / rows;
  for (let i = 0; i < rows; i++) {
    const x = -w / 2 + 0.2 + pitch * (i + 0.5);
    add(box(pitch * 0.35, 0.04, d - 0.35), FURROW, [x, 0.1, 0]);
    if (!crop) continue;
    const h = 0.12 + 0.5 * crop.height;
    // Clumps along the row; alternate rows offset for a natural look.
    const clumps = Math.round(d * 2);
    for (let j = 0; j < clumps; j++) {
      const z = -d / 2 + 0.25 + ((d - 0.5) * (j + (i % 2) * 0.5)) / clumps;
      add(box(pitch * 0.55, h, 0.22), crop.color, [x, 0.1 + h / 2, z]);
    }
  }
  if (level >= 2) {
    add(box(0.18, 0.05, d - 0.2), WATER, [-w / 2 + 0.12, 0.08, 0]);
    add(box(w - 0.2, 0.05, 0.18), WATER, [0, 0.08, -d / 2 + 0.12]);
  }
  // Low post-and-rail fence on two sides, and a scarecrow in the corner.
  const hx = w / 2 - 0.04;
  const hz = d / 2 - 0.04;
  for (let i = 0; i <= Math.round(w); i++) {
    const x = -hx + (2 * hx * i) / Math.round(w);
    post(add, x, hz, 0.32, 0.05, BARK);
  }
  for (let i = 0; i <= Math.round(d); i++) {
    const z = -hz + (2 * hz * i) / Math.round(d);
    post(add, hx, z, 0.32, 0.05, BARK);
  }
  add(box(w - 0.08, 0.035, 0.035), WOOD, [0, 0.25, hz]);
  add(box(0.035, 0.035, d - 0.08), WOOD, [hx, 0.25, 0]);
  const sx = -w / 2 + 0.35;
  const sz = d / 2 - 0.35;
  post(add, sx, sz, 0.85, 0.04, DARK_WOOD);
  add(box(0.5, 0.04, 0.04), DARK_WOOD, [sx, 0.62, sz]);
  add(box(0.2, 0.26, 0.12), [0.55, 0.32, 0.22], [sx, 0.58, sz]);
  add(ico(0.08, 1), THATCH, [sx, 0.8, sz]);
  add(cylinder(0.08, 0.04, 0.2, 6), [0.45, 0.35, 0.2], [sx, 0.88, sz]);
}

/** Up to a dozen sheep milling about a pen, in a fixed scatter. */
function sheep(add: Add, count: number, w: number, d: number) {
  const spots: [number, number, number][] = [
    [-0.6, 0.3, 0.4],
    [0.2, 0.6, 2.1],
    [-0.1, -0.2, 1.2],
    [0.55, 0.15, 3.6],
    [-0.75, -0.45, 5.2],
    [0.1, 0.95, 0.9],
    [-0.4, 0.85, 2.8],
    [0.75, 0.75, 4.4],
    [-0.9, 0.65, 0.2],
    [0.35, -0.55, 1.7],
    [-0.35, -0.75, 3.1],
    [0.9, -0.15, 5.8],
  ];
  const scale = Math.min(w, d) / 3;
  for (const [x, z, heading] of spots.slice(0, Math.min(count, spots.length))) {
    const px = x * scale;
    const pz = z * scale;
    add(box(0.34, 0.2, 0.2), WOOL, [px, 0.26, pz], { rotation: [0, heading, 0] });
    const hx = px + Math.cos(heading) * 0.2;
    const hz = pz - Math.sin(heading) * 0.2;
    add(box(0.1, 0.1, 0.09), SHEEP_FACE, [hx, 0.33, hz], { rotation: [0, heading, 0] });
    for (const [lx, lz] of [
      [0.1, 0.06],
      [-0.1, 0.06],
      [0.1, -0.06],
      [-0.1, -0.06],
    ] as const) {
      const c = Math.cos(heading);
      const sn = Math.sin(heading);
      add(box(0.04, 0.16, 0.04), SHEEP_FACE, [px + lx * c + lz * sn, 0.08, pz - lx * sn + lz * c]);
    }
  }
}
