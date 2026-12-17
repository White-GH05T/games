import type { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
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
const DARK_THATCH: Rgb = [0.6, 0.48, 0.27];
const PLANK: Rgb = [0.6, 0.44, 0.28];
const LIGHT_PLANK: Rgb = [0.7, 0.55, 0.36];
const DIRT: Rgb = [0.45, 0.35, 0.24];
const HIDE: Rgb = [0.78, 0.7, 0.55];
const CLAY: Rgb = [0.66, 0.42, 0.28];
const WATER: Rgb = [0.2, 0.42, 0.56];
const ROPE: Rgb = [0.82, 0.76, 0.6];
const BERRY: Rgb = [0.65, 0.15, 0.3];
const FISH: Rgb = [0.75, 0.82, 0.86];
const IRON: Rgb = [0.3, 0.3, 0.32];
const WARNING: Rgb = [1, 0.7, 0.2];
const DANGER: Rgb = [0.95, 0.3, 0.25];
const HERB: Rgb = [0.36, 0.55, 0.3];
const EMBER: Rgb = [1, 0.55, 0.15];
const LINEN: Rgb = [0.92, 0.9, 0.84];
const BANNER: Rgb = [0.95, 0.72, 0.3];
/** Roofs and walls that give each kind of building its own look from afar. */
const LOG: Rgb = [0.36, 0.24, 0.15];
const MOSS_ROOF: Rgb = [0.34, 0.42, 0.24];
const SLATE: Rgb = [0.36, 0.4, 0.46];
const FIELDSTONE: Rgb = [0.6, 0.58, 0.54];
const WICKER: Rgb = [0.66, 0.54, 0.34];
const LEAF_ROOF: Rgb = [0.38, 0.52, 0.26];
const WEATHERED: Rgb = [0.5, 0.5, 0.48];
const TAR_ROOF: Rgb = [0.24, 0.24, 0.26];
const TERRACOTTA: Rgb = [0.72, 0.36, 0.22];
const RED_TILE: Rgb = [0.6, 0.24, 0.18];
const BARN_RED: Rgb = [0.55, 0.2, 0.16];
const WHITEWASH: Rgb = [0.86, 0.84, 0.78];
const SAGE_ROOF: Rgb = [0.45, 0.55, 0.4];
const BLUE_ROOF: Rgb = [0.26, 0.34, 0.46];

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
  const slabColor = spec.level === 0 ? DIRT : [0.5, 0.42, 0.32];
  add(box(spec.width - 0.08, 0.3, spec.depth - 0.08), slabColor as Rgb, [0, -0.1, 0]);

  if (spec.level === 0) {
    constructionSite(add, spec.width, spec.depth, spec.site ?? 0);
  } else if (spec.type === 'field') {
    field(add, spec.level, spec.width, spec.depth, spec.crop ?? null);
  } else {
    structure(add, spec.type, spec.level, spec.width, spec.depth);
    if (spec.type === 'pen') sheep(add, spec.animals ?? 0, spec.width, spec.depth);
    if (spec.site !== null) scaffold(add, spec.width, spec.depth);
  }
  if (spec.marker) {
    add(ico(0.16, 0), spec.marker === 'danger' ? DANGER : WARNING, [0, 2.6, 0], {
      scale: [1, 1.7, 1],
    });
  }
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
 * A gabled roof (triangular prism) with its ridge along x, or along z with `alongZ`, whose
 * eaves are at `base[1]`.
 */
function gableRoof(
  add: Add,
  length: number,
  width: number,
  height: number,
  base: Vec3,
  color: Rgb,
  alongZ = false,
) {
  // A unit 3-sided cylinder lying on its side: apex at +r, base at -r/2, half-width 0.866r.
  add(cylinder(1, 1, 1, 3), color, [base[0], base[1] + height / 3, base[2]], {
    scale: [height / 1.5, length, width / 2 / 0.866],
    rotation: [0, alongZ ? Math.PI / 2 : 0, Math.PI / 2],
  });
}

/** Walls with a pyramid or gabled roof. */
function hut(
  add: Add,
  w: number,
  d: number,
  wallHeight: number,
  roofHeight: number,
  walls: Rgb,
  roof: Rgb,
  options: { at?: [number, number]; gable?: boolean; lift?: number } = {},
) {
  const [x, z] = options.at ?? [0, 0];
  const lift = options.lift ?? 0;
  add(box(w, wallHeight, d), walls, [x, lift + wallHeight / 2, z], { shade: 0.3 });
  // Timber corner posts and a sill frame the walls.
  for (const [cx, cz] of [
    [-w / 2, -d / 2],
    [w / 2, -d / 2],
    [-w / 2, d / 2],
    [w / 2, d / 2],
  ] as const) {
    add(box(0.07, wallHeight, 0.07), LOG, [x + cx, lift + wallHeight / 2, z + cz]);
  }
  add(box(w + 0.06, 0.06, d + 0.06), LOG, [x, lift + 0.03, z]);
  // A small window on the side.
  add(box(0.04, 0.16, 0.2), [0.16, 0.13, 0.1], [x + w / 2 + 0.01, lift + wallHeight * 0.6, z]);
  add(
    box(0.28, wallHeight * 0.65, 0.04),
    [0.2, 0.14, 0.1],
    [x, lift + wallHeight * 0.33, z + d / 2 + 0.01],
  );
  const y = lift + wallHeight;
  if (options.gable) {
    gableRoof(add, w + 0.2, d + 0.25, roofHeight, [x, y, z], roof);
  } else {
    pyramidRoof(add, w, d, [x, y, z], roofHeight, roof);
  }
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
        // Lean-to: a sloping hide roof on two tall and two short poles.
        post(add, -0.7, -0.6, 1.1);
        post(add, 0.7, -0.6, 1.1);
        post(add, -0.7, 0.6, 0.35);
        post(add, 0.7, 0.6, 0.35);
        add(box(1.7, 0.06, 1.55), HIDE, [0, 0.75, 0], { rotation: [0.52, 0, 0] });
        add(box(1.2, 0.08, 0.6), [0.55, 0.45, 0.3], [0, 0.05, -0.1]);
      } else {
        hut(add, 1.5, 1.4, 0.8, 0.8, CLAY, THATCH);
      }
      break;
    case 'woodcutter':
      hut(add, 1.1, 1.0, 0.7, 0.6, LOG, MOSS_ROOF, { at: [-0.35, -0.35], gable: true });
      logPile(add, 0.45, 0.45, 0.9, level >= 2 ? 3 : 2);
      add(cylinder(0.3, 0.36, 0.4, 7), BARK, [-0.5, 0.15, 0.6]);
      add(box(0.05, 0.4, 0.05), WOOD, [-0.45, 0.45, 0.6], { rotation: [0, 0, 0.5] });
      if (level >= 2) logPile(add, 0.55, -0.55, 0.7, 2);
      break;
    case 'quarry':
      hut(add, 0.9, 0.8, 0.6, 0.5, FIELDSTONE, SLATE, { at: [-0.45, -0.5] });
      for (const [x, z, s] of [
        [0.4, 0.4, 0.35],
        [0.7, 0.1, 0.28],
        [0.15, 0.7, 0.3],
        [0.6, 0.7, 0.25],
      ] as const) {
        add(box(s * 1.4, s, s), STONE, [x, s / 2, z], { rotation: [0, x * 2, 0] });
      }
      // Tripod hoist.
      for (let k = 0; k < 3; k++) {
        const a = (k / 3) * Math.PI * 2;
        add(
          cylinder(1.5, 0.06, 0.06, 4),
          WOOD,
          [0.4 + Math.cos(a) * 0.25, 0.7, -0.2 + Math.sin(a) * 0.25],
          {
            rotation: [Math.sin(a) * 0.3, 0, -Math.cos(a) * 0.3],
          },
        );
      }
      add(cylinder(0.6, 0.02, 0.02, 3), ROPE, [0.4, 1.05, -0.2]);
      if (level >= 2) add(box(0.5, 0.45, 0.5), DARK_STONE, [-0.55, 0.22, 0.55]);
      break;
    case 'forager':
      hut(add, 1.0, 1.0, 0.6, 0.7, WICKER, LEAF_ROOF, { at: [-0.4, -0.35] });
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
      hut(add, 1.1, 1.0, 0.6, 0.6, WEATHERED, TAR_ROOF, {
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
        barrel(add, -0.3, -0.2, 0.7);
        barrel(add, 0.45, 0.35, 0.5);
        add(disc(0.14, 8), WATER, [-0.3, 0.71, -0.2], { rotation: [Math.PI / 2, 0, 0] });
        // A hide funnel on poles.
        post(add, 0.6, -0.6, 1.1, 0.05);
        post(add, -0.6, 0.6, 1.1, 0.05);
        add(cylinder(0.3, 0.9, 0.15, 6), HIDE, [-0.3, 1.0, -0.2]);
      } else {
        add(cylinder(0.5, 1.1, 1.15, 10), STONE, [0, 0.25, 0]);
        add(disc(0.45, 10), WATER, [0, 0.45, 0], { rotation: [Math.PI / 2, 0, 0] });
        post(add, -0.5, 0, 1.4, 0.07);
        post(add, 0.5, 0, 1.4, 0.07);
        add(cylinder(1.1, 0.08, 0.08, 6), WOOD, [0, 1.15, 0], { rotation: [0, 0, Math.PI / 2] });
        gableRoof(add, 1.4, 1.3, 0.55, [0, 1.4, 0], DARK_THATCH);
        add(cylinder(0.25, 0.2, 0.18, 6), PLANK, [0, 0.8, 0]);
      }
      break;
    case 'clayDigger':
      add(disc(0.55, 9), [0.32, 0.22, 0.15], [0.3, 0.06, 0.3], { rotation: [Math.PI / 2, 0, 0] });
      add(ico(0.35, 0), CLAY, [-0.45, 0.12, 0.45], { scale: [1, 0.5, 1] });
      hut(add, 0.8, 0.7, 0.55, 0.45, CLAY, TERRACOTTA, { at: [-0.45, -0.5] });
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
      hut(add, 1.4, 1.0, 0.75, 0.6, FIELDSTONE, RED_TILE, { at: [0, -0.35], gable: true });
      add(box(0.35, 0.9, 0.35), STONE, [0.5, 1.2, -0.45]);
      add(box(0.7, 0.08, 0.35), LIGHT_PLANK, [-0.3, 0.45, 0.6]);
      post(add, -0.6, 0.5, 0.45, 0.05);
      post(add, 0, 0.5, 0.45, 0.05);
      add(box(0.3, 0.25, 0.22), IRON, [0.45, 0.13, 0.6]);
      crate(add, 0.85, 0.75, 0.25);
      break;
    case 'stockpileYard': {
      // Fence around the yard, gate on the front.
      const hx = w / 2 - 0.12;
      const hz = d / 2 - 0.12;
      const fence = level >= 2 ? LIGHT_PLANK : WOOD;
      add(box(w - 0.24, 0.06, 0.06), fence, [0, 0.45, -hz]);
      add(box(0.06, 0.06, d - 0.24), fence, [-hx, 0.45, 0]);
      add(box(0.06, 0.06, d - 0.24), fence, [hx, 0.45, 0]);
      add(box(w / 2 - 0.6, 0.06, 0.06), fence, [-(w / 4 + 0.15), 0.45, hz]);
      add(box(w / 2 - 0.6, 0.06, 0.06), fence, [w / 4 + 0.15, 0.45, hz]);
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
      for (const [x, z] of [
        [0.6, -0.6],
        [0.95, -0.25],
        [0.6, 0.1],
      ] as const) {
        crate(add, x, z);
      }
      add(ico(0.3, 0), STONE, [-0.5, 0.15, 0.6], { scale: [1, 0.6, 1] });
      add(ico(0.22, 0), DARK_STONE, [-0.15, 0.1, 0.75], { scale: [1, 0.6, 1] });
      if (level >= 2) {
        add(box(1.1, 0.06, 1.1), DARK_THATCH, [0.7, 1.15, -0.25], { rotation: [0.1, 0, 0] });
        post(add, 0.2, -0.75, 1.15, 0.05);
        post(add, 1.2, -0.75, 1.15, 0.05);
        post(add, 0.2, 0.25, 1.05, 0.05);
        post(add, 1.2, 0.25, 1.05, 0.05);
        barrel(add, 0.2, 0.7);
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
      hut(add, 1.7, 1.3, 0.85, 0.7, BARN_RED, TAR_ROOF, { gable: true });
      // Big double doors on the front.
      add(box(0.6, 0.6, 0.04), WHITEWASH, [0, 0.3, 0.67]);
      crate(add, 0.85, 0.82, 0.25);
      barrel(add, -0.75, 0.8, 0.35);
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
      // A lookout on four tall legs with a railing and a roof; the stone tower stands on
      // a stone base and rises higher.
      const base = level >= 2 ? 1.1 : 0;
      const top = level >= 2 ? 3.1 : 2.4;
      if (level >= 2) add(box(1.5, base, 1.5), STONE, [0, base / 2, 0]);
      for (const [x, z] of [
        [-0.6, -0.6],
        [0.6, -0.6],
        [-0.6, 0.6],
        [0.6, 0.6],
      ] as const) {
        post(add, x, z, top + 0.9, 0.12, BARK);
      }
      if (level < 2) {
        add(box(1.25, 0.06, 0.06), WOOD, [0, 0.9, -0.6], { rotation: [0, 0, 0.9] });
        add(box(1.25, 0.06, 0.06), WOOD, [0, 0.9, 0.6], { rotation: [0, 0, -0.9] });
      }
      add(box(1.5, 0.1, 1.5), PLANK, [0, top, 0]);
      for (const [x, z, sw, sd] of [
        [0, -0.72, 1.5, 0.06],
        [0, 0.72, 1.5, 0.06],
        [-0.72, 0, 0.06, 1.5],
        [0.72, 0, 0.06, 1.5],
      ] as const) {
        add(box(sw, 0.35, sd), LIGHT_PLANK, [x, top + 0.22, z]);
      }
      pyramidRoof(add, 1.5, 1.5, [0, top + 0.9, 0], 0.5, DARK_THATCH);
      // A ladder up one side.
      add(box(0.35, top, 0.05), WOOD, [0, top / 2, 0.8], { rotation: [-0.12, 0, 0] });
      break;
    }
    case 'guardhouse': {
      // A plank hut with a rack of spears and a straw target to drill against; the
      // barracks is a longer hall with a banner.
      if (level >= 2)
        hut(add, 1.9, 1.2, 0.85, 0.7, FIELDSTONE, BLUE_ROOF, { gable: true, at: [0, -0.35] });
      else hut(add, 1.2, 1.0, 0.75, 0.6, LOG, BLUE_ROOF, { at: [-0.35, -0.4] });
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
      hut(add, 1.1, 1.0, 0.65, 0.6, WICKER, SAGE_ROOF, { at: [-0.3, -0.3] });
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
      hut(add, 2.0, 1.5, 0.8, 0.75, WHITEWASH, SAGE_ROOF, { gable: true, at: [0, -0.3] });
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
