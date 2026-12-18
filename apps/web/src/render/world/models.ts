import { Matrix, Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { CreateBoxVertexData } from '@babylonjs/core/Meshes/Builders/boxBuilder';
import { CreateCylinderVertexData } from '@babylonjs/core/Meshes/Builders/cylinderBuilder';
import { CreateDiscVertexData } from '@babylonjs/core/Meshes/Builders/discBuilder';
import { CreateIcoSphereVertexData } from '@babylonjs/core/Meshes/Builders/icoSphereBuilder';
import type { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { NodeKindId, PoiKindId } from '@frontier/game-data';
import type { Rgb } from './palette';

/*
 * Procedural low-poly models built from primitives with baked vertex colours. No external
 * assets: everything is generated at load time and shared through instancing.
 */

export interface Part {
  data: VertexData;
  color: Rgb;
  /** Scale, Y rotation (radians) and translation applied to the primitive. */
  scale?: [number, number, number];
  rotation?: [number, number, number];
  at?: [number, number, number];
  /** Applied after the part's own transform: places a whole group of parts. */
  post?: Matrix;
}

const colorize = (data: VertexData, color: Rgb): VertexData => {
  const count = (data.positions?.length ?? 0) / 3;
  const colors = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) colors.set([color[0], color[1], color[2], 1], i * 4);
  data.colors = colors;
  return data;
};

/** Merges primitive parts into one vertex buffer with per-part colour and transform. */
export function mergeParts(parts: readonly Part[]): VertexData {
  const prepared = parts.map((part) => {
    const [sx, sy, sz] = part.scale ?? [1, 1, 1];
    const [rx, ry, rz] = part.rotation ?? [0, 0, 0];
    const [tx, ty, tz] = part.at ?? [0, 0, 0];
    let matrix = Matrix.Compose(
      new Vector3(sx, sy, sz),
      Quaternion.FromEulerAngles(rx, ry, rz),
      new Vector3(tx, ty, tz),
    );
    if (part.post) matrix = matrix.multiply(part.post);
    // Drop UVs: models are vertex-coloured, and merge() needs matching attributes.
    part.data.uvs = null;
    return colorize(part.data, part.color).transform(matrix);
  });
  const [first, ...rest] = prepared;
  if (!first) throw new Error('mergeParts needs at least one part');
  return rest.length ? first.merge(rest, true) : first;
}

export const cylinder = (height: number, top: number, bottom: number, tessellation = 6) =>
  CreateCylinderVertexData({ height, diameterTop: top, diameterBottom: bottom, tessellation });
/**
 * A faceted icosphere: 20 × subdivisions² triangles. Babylon reads 0 subdivisions as
 * "use the default" (4, i.e. 320 triangles), so the minimum is clamped to 1 here.
 */
export const ico = (radius: number, subdivisions = 1) =>
  CreateIcoSphereVertexData({ radius, subdivisions: Math.max(1, subdivisions), flat: true });
/** A grass blade: a three-sided spike with no caps (6 triangles). */
const blade = (height: number, width: number) =>
  CreateCylinderVertexData({
    height,
    diameterTop: 0,
    diameterBottom: width,
    tessellation: 3,
    cap: 0,
  });
export const box = (width: number, height: number, depth: number) =>
  CreateBoxVertexData({ width, height, depth });
export const disc = (radius: number, tessellation = 8) =>
  CreateDiscVertexData({ radius, tessellation, sideOrientation: 2 /* double-sided */ });

export const BARK: Rgb = [0.36, 0.25, 0.16];
const DARK_BARK: Rgb = [0.27, 0.19, 0.12];
const LEAF: Rgb = [0.3, 0.5, 0.2];
const LEAF_LIGHT: Rgb = [0.4, 0.6, 0.25];
const LEAF_DARK: Rgb = [0.22, 0.4, 0.17];
const NEEDLE: Rgb = [0.12, 0.3, 0.2];
const NEEDLE_LIGHT: Rgb = [0.17, 0.38, 0.24];
export const STONE: Rgb = [0.56, 0.55, 0.52];
const LIGHT_STONE: Rgb = [0.66, 0.65, 0.6];
export const DARK_STONE: Rgb = [0.4, 0.39, 0.38];
export const WOOD: Rgb = [0.48, 0.33, 0.2];
const MOSS: Rgb = [0.36, 0.46, 0.24];
const RUST: Rgb = [0.66, 0.34, 0.16];
const ORE_ROCK: Rgb = [0.33, 0.3, 0.29];
const METAL: Rgb = [0.55, 0.58, 0.64];
const BERRY: Rgb = [0.75, 0.12, 0.25];
const CLAY_WET: Rgb = [0.58, 0.34, 0.22];
const CLAY_DRY: Rgb = [0.7, 0.47, 0.32];
const CANVAS_TENT: Rgb = [0.84, 0.78, 0.64];

/** A conifer: a short trunk under four stacked, slightly turned tiers of needles. */
function pineParts(height = 2.3, width = 1): Part[] {
  const parts: Part[] = [
    { data: cylinder(0.5, 0.09, 0.14, 5), color: DARK_BARK, at: [0, 0.25, 0] },
  ];
  const tiers = 4;
  for (let i = 0; i < tiers; i++) {
    const t = i / (tiers - 1);
    const h = height * 0.42 * (1 - t * 0.35);
    const base = 0.35 + t * (height - 0.35 - h * 0.85);
    const radius = width * (0.98 - t * 0.6);
    parts.push({
      data: cylinder(h, 0, radius, 7),
      color: i % 2 === 0 ? NEEDLE : NEEDLE_LIGHT,
      at: [0, base + h / 2, 0],
      rotation: [0, i * 0.45, 0],
    });
  }
  return parts;
}

/** A broadleaf tree: a forked trunk under a clustered, faceted crown. */
function oakParts(): Part[] {
  return [
    { data: cylinder(0.95, 0.1, 0.2, 6), color: BARK, at: [0, 0.47, 0] },
    {
      data: cylinder(0.5, 0.04, 0.08, 5),
      color: BARK,
      at: [0.14, 0.95, 0.02],
      rotation: [0, 0, -0.7],
    },
    {
      data: cylinder(0.45, 0.04, 0.07, 5),
      color: BARK,
      at: [-0.12, 1.0, -0.06],
      rotation: [0.3, 0, 0.6],
    },
    { data: ico(0.52, 1), color: LEAF, at: [0, 1.32, 0], scale: [1, 0.85, 1] },
    { data: ico(0.38, 1), color: LEAF_LIGHT, at: [0.32, 1.48, 0.12] },
    { data: ico(0.36, 1), color: LEAF_DARK, at: [-0.3, 1.2, 0.18] },
    { data: ico(0.33, 1), color: LEAF, at: [-0.08, 1.62, -0.25] },
    { data: ico(0.28, 1), color: LEAF_LIGHT, at: [0.2, 1.12, -0.3] },
  ];
}

/** One model per resource node kind, centred on its tile at local origin. */
export function nodeModel(kind: NodeKindId): VertexData {
  switch (kind) {
    case 'oak':
      return mergeParts(oakParts());
    case 'pine':
      return mergeParts(pineParts());
    case 'berryBush': {
      const parts: Part[] = [
        { data: ico(0.3, 1), color: LEAF_DARK, at: [0, 0.22, 0], scale: [1.15, 0.8, 1] },
        { data: ico(0.22, 1), color: LEAF, at: [0.2, 0.28, 0.12] },
        { data: ico(0.2, 1), color: LEAF, at: [-0.18, 0.26, -0.1] },
      ];
      const berries: [number, number, number][] = [
        [0.24, 0.4, 0.16],
        [-0.16, 0.42, -0.12],
        [0.02, 0.48, 0.18],
        [0.3, 0.3, -0.06],
        [-0.28, 0.3, 0.12],
        [0.08, 0.44, -0.2],
        [-0.05, 0.36, 0.3],
      ];
      for (const at of berries) parts.push({ data: ico(0.055, 0), color: BERRY, at });
      return mergeParts(parts);
    }
    case 'rock':
      return mergeParts([
        { data: ico(0.42, 0), color: STONE, at: [0, 0.16, 0], scale: [1, 0.75, 0.85] },
        {
          data: ico(0.3, 0),
          color: LIGHT_STONE,
          at: [0.3, 0.12, 0.2],
          scale: [1, 0.8, 1],
          rotation: [0.3, 0.8, 0],
        },
        {
          data: ico(0.22, 0),
          color: DARK_STONE,
          at: [-0.3, 0.08, 0.22],
          rotation: [0, 1.7, 0.4],
        },
        { data: ico(0.16, 0), color: STONE, at: [-0.1, 0.05, -0.35], scale: [1.3, 0.6, 1] },
        { data: ico(0.2, 0), color: MOSS, at: [-0.05, 0.38, -0.02], scale: [1.2, 0.3, 1] },
      ]);
    case 'ironOre':
      return mergeParts([
        { data: ico(0.45, 0), color: ORE_ROCK, at: [0, 0.18, 0], scale: [1, 0.8, 0.9] },
        {
          data: ico(0.3, 0),
          color: DARK_STONE,
          at: [-0.3, 0.12, 0.25],
          rotation: [0.4, 0.6, 0],
        },
        { data: ico(0.13, 0), color: RUST, at: [0.22, 0.4, 0.08] },
        { data: ico(0.11, 0), color: RUST, at: [-0.22, 0.3, -0.18] },
        { data: ico(0.09, 0), color: RUST, at: [0.1, 0.28, -0.32] },
        { data: ico(0.07, 0), color: METAL, at: [0.02, 0.5, 0.1] },
        { data: ico(0.06, 0), color: METAL, at: [-0.34, 0.24, 0.38] },
      ]);
    case 'clayPit':
      return mergeParts([
        {
          data: disc(0.46, 9),
          color: CLAY_WET,
          at: [0, 0.035, 0],
          rotation: [Math.PI / 2, 0, 0],
        },
        {
          data: disc(0.2, 7),
          color: [0.3, 0.42, 0.46],
          at: [-0.1, 0.045, 0.06],
          rotation: [Math.PI / 2, 0, 0],
        },
        { data: ico(0.17, 0), color: CLAY_DRY, at: [0.3, 0.06, 0.22], scale: [1, 0.5, 1] },
        { data: ico(0.13, 0), color: CLAY_DRY, at: [-0.3, 0.05, -0.24], scale: [1, 0.5, 1] },
      ]);
    case 'fishShoal':
      return mergeParts([
        ...[
          [0, 0],
          [0.22, 0.15],
          [-0.2, 0.1],
          [0.05, -0.22],
        ].map(([x, z], k) => ({
          data: ico(0.08, 0),
          color: [0.8, 0.88, 0.92] as Rgb,
          at: [x as number, 0.02, z as number] as [number, number, number],
          scale: [1.6, 0.25, 0.7] as [number, number, number],
          rotation: [0, k * 1.3, 0] as [number, number, number],
        })),
      ]);
  }
}

/** Purely decorative scenery scattered over the land; never interactive. */
export type DecorKind =
  | 'grass'
  | 'flowers'
  | 'pebbles'
  | 'mushrooms'
  | 'fern'
  | 'reeds'
  | 'log'
  | 'stump'
  | 'shrub'
  | 'boulder';

const GRASS_BLADE: Rgb = [0.38, 0.55, 0.22];
const GRASS_TIP: Rgb = [0.5, 0.64, 0.28];

/** One model per decor kind, centred at the local origin, about a quarter tile across. */
export function decorModel(kind: DecorKind): VertexData {
  switch (kind) {
    case 'grass': {
      const parts: Part[] = [];
      for (let k = 0; k < 5; k++) {
        const a = k * 2.4;
        const r = 0.04 + (k % 3) * 0.035;
        const h = 0.16 + (k % 4) * 0.045;
        parts.push({
          data: blade(h, 0.05),
          color: k % 2 ? GRASS_TIP : GRASS_BLADE,
          at: [Math.cos(a) * r, h / 2, Math.sin(a) * r],
          rotation: [Math.cos(a) * 0.35, a, Math.sin(a) * 0.35],
        });
      }
      return mergeParts(parts);
    }
    case 'flowers': {
      const parts: Part[] = [];
      const petals: Rgb[] = [
        [0.95, 0.85, 0.3],
        [0.95, 0.95, 0.9],
        [0.72, 0.5, 0.85],
        [0.95, 0.85, 0.3],
      ];
      for (let k = 0; k < 4; k++) {
        const a = k * 1.9;
        const x = Math.cos(a) * 0.1;
        const z = Math.sin(a) * 0.1;
        const h = 0.12 + (k % 2) * 0.05;
        parts.push({ data: cylinder(h, 0.012, 0.012, 3), color: GRASS_BLADE, at: [x, h / 2, z] });
        parts.push({ data: ico(0.035, 0), color: petals[k]!, at: [x, h + 0.02, z] });
      }
      parts.push({ data: cylinder(0.12, 0, 0.05, 3), color: GRASS_BLADE, at: [0, 0.06, 0] });
      return mergeParts(parts);
    }
    case 'pebbles':
      return mergeParts([
        { data: ico(0.07, 0), color: STONE, at: [0, 0.02, 0], scale: [1.3, 0.6, 1] },
        { data: ico(0.05, 0), color: LIGHT_STONE, at: [0.1, 0.015, 0.06], scale: [1, 0.6, 1.2] },
        { data: ico(0.045, 0), color: DARK_STONE, at: [-0.08, 0.012, 0.08] },
        { data: ico(0.04, 0), color: STONE, at: [0.04, 0.01, -0.1] },
      ]);
    case 'mushrooms':
      return mergeParts([
        { data: cylinder(0.08, 0.025, 0.03, 5), color: [0.92, 0.88, 0.8], at: [0, 0.04, 0] },
        { data: cylinder(0.05, 0.02, 0.1, 6), color: [0.78, 0.22, 0.16], at: [0, 0.1, 0] },
        { data: cylinder(0.06, 0.02, 0.025, 5), color: [0.92, 0.88, 0.8], at: [0.08, 0.03, 0.05] },
        {
          data: cylinder(0.04, 0.015, 0.08, 6),
          color: [0.62, 0.42, 0.26],
          at: [0.08, 0.075, 0.05],
        },
      ]);
    case 'fern': {
      // Fronds radiating from the centre, each tilted up and outwards.
      const parts: Part[] = [];
      for (let k = 0; k < 5; k++) {
        const a = (k / 5) * Math.PI * 2;
        parts.push({
          data: box(0.07, 0.015, 0.26),
          color: k % 2 ? LEAF_DARK : MOSS,
          at: [Math.sin(a) * 0.1, 0.07, Math.cos(a) * 0.1],
          rotation: [-0.55, a, 0],
        });
      }
      return mergeParts(parts);
    }
    case 'reeds': {
      const parts: Part[] = [];
      for (let k = 0; k < 7; k++) {
        const a = k * 2.1;
        const r = 0.03 + (k % 3) * 0.05;
        const h = 0.35 + (k % 4) * 0.08;
        parts.push({
          data: cylinder(h, 0.008, 0.025, 3),
          color: k % 3 ? [0.45, 0.55, 0.28] : [0.56, 0.6, 0.32],
          at: [Math.cos(a) * r, h / 2, Math.sin(a) * r],
          rotation: [Math.cos(a) * 0.15, 0, Math.sin(a) * 0.15],
        });
        if (k % 3 === 0) {
          parts.push({
            data: cylinder(0.07, 0.025, 0.025, 5),
            color: [0.4, 0.26, 0.15],
            at: [Math.cos(a) * r, h + 0.02, Math.sin(a) * r],
          });
        }
      }
      return mergeParts(parts);
    }
    case 'log':
      return mergeParts([
        {
          data: cylinder(0.95, 0.15, 0.17, 7),
          color: BARK,
          at: [0, 0.1, 0],
          rotation: [0, 0, Math.PI / 2],
        },
        {
          data: disc(0.075, 7),
          color: [0.72, 0.58, 0.38],
          at: [0.476, 0.1, 0],
          rotation: [0, -Math.PI / 2, 0],
        },
        {
          data: cylinder(0.25, 0.03, 0.05, 4),
          color: BARK,
          at: [0.1, 0.22, 0.06],
          rotation: [0.6, 0, 0.3],
        },
        { data: ico(0.08, 0), color: MOSS, at: [-0.2, 0.2, 0.02], scale: [1.6, 0.4, 1] },
      ]);
    case 'stump':
      return mergeParts([
        { data: cylinder(0.22, 0.15, 0.2, 7), color: BARK, at: [0, 0.11, 0] },
        {
          data: disc(0.075, 7),
          color: [0.74, 0.6, 0.4],
          at: [0, 0.221, 0],
          rotation: [Math.PI / 2, 0, 0],
        },
        { data: box(0.25, 0.04, 0.05), color: BARK, at: [0.15, 0.02, 0.02], rotation: [0, 0.4, 0] },
      ]);
    case 'shrub':
      return mergeParts([
        { data: ico(0.2, 1), color: LEAF_DARK, at: [0, 0.14, 0], scale: [1.2, 0.8, 1] },
        { data: ico(0.15, 1), color: LEAF, at: [0.14, 0.18, 0.06] },
        { data: ico(0.13, 1), color: LEAF_LIGHT, at: [-0.1, 0.2, -0.08] },
      ]);
    case 'boulder':
      return mergeParts([
        { data: ico(0.3, 0), color: STONE, at: [0, 0.14, 0], scale: [1.2, 0.8, 1] },
        { data: ico(0.16, 0), color: LIGHT_STONE, at: [0.25, 0.06, 0.12] },
        { data: ico(0.14, 0), color: MOSS, at: [-0.05, 0.3, 0], scale: [1.3, 0.3, 1] },
      ]);
  }
}

/** A distant conifer for the wilderness beyond the map's edge (fewer facets). */
export function wildPineModel(): VertexData {
  return mergeParts([
    { data: cylinder(0.4, 0.08, 0.12, 4), color: DARK_BARK, at: [0, 0.2, 0] },
    { data: cylinder(1.3, 0, 1.0, 5), color: NEEDLE, at: [0, 0.95, 0] },
    { data: cylinder(1.0, 0, 0.7, 5), color: NEEDLE_LIGHT, at: [0, 1.6, 0], rotation: [0, 0.6, 0] },
  ]);
}

/** Visual height (world units) of node models, used for culling bounds. */
export const NODE_MODEL_HEIGHT = 2.4;

/** Deterministic pseudo-random sequence for model layout (not game state). */
export function layoutRandom(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return (s >>> 0) / 4294967296;
  };
}

/**
 * Builds a point of interest in world coordinates. Parts are placed individually on the
 * terrain using `heightAt`, so structures sit on uneven ground.
 */
export function poiModel(
  kind: PoiKindId | 'camp',
  cx: number,
  cz: number,
  heightAt: (x: number, z: number) => number,
  seed: number,
): VertexData {
  const rand = layoutRandom(seed);
  const parts: Part[] = [];
  const place = (part: Omit<Part, 'at'> & { x: number; z: number; y?: number }) => {
    const x = cx + part.x;
    const z = cz + part.z;
    parts.push({ ...part, at: [x, heightAt(x, z) + (part.y ?? 0), z] });
  };

  switch (kind) {
    case 'ruins': {
      const walls: [number, number, number][] = [
        [-1.6, 0, Math.PI / 2],
        [1.6, 0.3, Math.PI / 2],
        [0, -1.6, 0],
        [0.4, 1.6, 0],
      ];
      for (const [x, z, ry] of walls) {
        const h = 0.5 + rand() * 1.1;
        place({
          data: box(2.4 * (0.5 + rand() * 0.5), h, 0.35),
          color: STONE,
          x,
          z,
          y: h / 2 - 0.1,
          rotation: [0, ry, 0],
        });
      }
      for (const [x, z] of [
        [-1.4, -1.4],
        [1.5, 1.4],
      ] as const) {
        const h = 1.2 + rand() * 1.2;
        place({ data: cylinder(h, 0.32, 0.4, 8), color: [0.66, 0.63, 0.58], x, z, y: h / 2 - 0.1 });
      }
      place({
        data: box(0.8, 0.4, 0.5),
        color: DARK_STONE,
        x: 0.6,
        z: -0.4,
        y: 0.15,
        rotation: [0.2, 0.7, 0.1],
      });
      break;
    }
    case 'wolfDen': {
      place({
        data: ico(1.7, 1),
        color: [0.44, 0.41, 0.37],
        x: 0,
        z: 0,
        y: 0.1,
        scale: [1, 0.55, 0.9],
      });
      place({ data: ico(0.7, 0), color: DARK_STONE, x: 1.5, z: 1, y: 0.2, scale: [1, 0.8, 1] });
      place({
        data: disc(0.55, 7),
        color: [0.07, 0.06, 0.06],
        x: 0,
        z: -1.5,
        y: 0.45,
        rotation: [0.25, 0, 0],
      });
      for (let k = 0; k < 4; k++) {
        place({
          data: cylinder(0.45, 0.05, 0.05, 4),
          color: [0.86, 0.83, 0.76],
          x: -1 + rand() * 2,
          z: -2.4 - rand() * 0.8,
          y: 0.04,
          rotation: [Math.PI / 2, rand() * Math.PI, 0],
        });
      }
      break;
    }
    case 'banditCamp': {
      for (let k = 0; k < 3; k++) {
        const a = (k / 3) * Math.PI * 2 + rand() * 0.4;
        place({
          data: cylinder(1.2, 0, 1.5, 4),
          color: [0.52, 0.3, 0.22],
          x: Math.cos(a) * 1.6,
          z: Math.sin(a) * 1.6,
          y: 0.6,
          rotation: [0, a, 0],
        });
      }
      const posts = 22;
      for (let k = 0; k < posts; k++) {
        if (k === 0 || k === 1) continue; // gate
        const a = (k / posts) * Math.PI * 2;
        const h = 1 + rand() * 0.3;
        place({
          data: cylinder(h, 0.14, 0.16, 5),
          color: WOOD,
          x: Math.cos(a) * 3.4,
          z: Math.sin(a) * 3.4,
          y: h / 2,
        });
      }
      place({ data: ico(0.22, 0), color: [0.95, 0.5, 0.15], x: 0, z: 0, y: 0.12 });
      break;
    }
    case 'camp': {
      // The survivors' first camp: A-frame tents around a stone fire ring (its flame is
      // drawn and animated separately), log benches, a cooking tripod, stores, a drying
      // rack and the settlement's red banner.
      for (let k = 0; k < 8; k++) {
        const a = (k / 8) * Math.PI * 2;
        place({
          data: ico(0.12, 0),
          color: DARK_STONE,
          x: Math.cos(a) * 0.4,
          z: Math.sin(a) * 0.4,
          y: 0.05,
        });
      }
      for (const ry of [0.5, -0.6, 1.6]) {
        place({
          data: cylinder(0.6, 0.07, 0.07, 5),
          color: BARK,
          x: 0,
          z: 0,
          y: 0.1,
          rotation: [Math.PI / 2, ry, 0],
        });
      }
      // Cooking tripod and pot.
      for (let k = 0; k < 3; k++) {
        const a = (k / 3) * Math.PI * 2 + 0.3;
        place({
          data: cylinder(0.95, 0.025, 0.03, 4),
          color: WOOD,
          x: Math.cos(a) * 0.28,
          z: Math.sin(a) * 0.28,
          y: 0.44,
          rotation: [Math.sin(a) * 0.3, 0, -Math.cos(a) * 0.3],
        });
      }
      place({ data: cylinder(0.16, 0.2, 0.16, 8), color: [0.22, 0.22, 0.24], x: 0, z: 0, y: 0.62 });
      // Log benches around the fire.
      for (const [x, z, ry] of [
        [-0.95, 0.2, 1.4],
        [0.85, -0.45, 2.2],
        [0.25, 1.0, 0.1],
      ] as const) {
        place({
          data: cylinder(0.85, 0.12, 0.13, 7),
          color: BARK,
          x,
          z,
          y: 0.11,
          rotation: [0, ry, Math.PI / 2],
        });
      }
      // A-frame tents, door facing the fire.
      for (const [x, z, color] of [
        [-1.65, 0.9, CANVAS_TENT],
        [1.55, 1.25, [0.72, 0.62, 0.46] as Rgb],
        [0.25, -1.75, CANVAS_TENT],
        [-1.35, -1.35, [0.7, 0.6, 0.45] as Rgb],
      ] as const) {
        const ry = Math.atan2(-x, -z);
        place({
          data: cylinder(1.25, 1.15, 1.15, 3),
          color,
          x,
          z,
          y: 0.29,
          rotation: [0, ry + Math.PI / 2, Math.PI / 2],
          scale: [1, 1, 1],
        });
        place({
          data: cylinder(1.45, 0.05, 0.05, 4),
          color: DARK_BARK,
          x,
          z,
          y: 0.85,
          rotation: [Math.PI / 2, ry, 0],
        });
        place({
          data: box(0.22, 0.32, 0.02),
          color: [0.18, 0.13, 0.1],
          x: x + Math.sin(ry) * 0.63,
          z: z + Math.cos(ry) * 0.63,
          y: 0.16,
          rotation: [0, ry, 0],
        });
      }
      // Stores: crates, barrels, sacks and a woodpile.
      place({
        data: box(0.42, 0.36, 0.38),
        color: WOOD,
        x: 1.35,
        z: -1.0,
        y: 0.18,
        rotation: [0, 0.3, 0],
      });
      place({
        data: box(0.32, 0.3, 0.3),
        color: [0.62, 0.47, 0.3],
        x: 1.3,
        z: -1.0,
        y: 0.5,
        rotation: [0, 0.6, 0],
      });
      place({
        data: cylinder(0.45, 0.3, 0.28, 8),
        color: [0.5, 0.35, 0.22],
        x: 1.8,
        z: -0.6,
        y: 0.22,
      });
      place({
        data: cylinder(0.4, 0.28, 0.26, 8),
        color: [0.5, 0.35, 0.22],
        x: 1.85,
        z: -1.05,
        y: 0.2,
      });
      for (let k = 0; k < 3; k++) {
        place({
          data: ico(0.14, 1),
          color: [0.78, 0.68, 0.48],
          x: -0.4 + k * 0.22,
          z: 1.75,
          y: 0.12,
          scale: [1, 1.1, 0.85],
        });
      }
      for (let row = 0; row < 3; row++) {
        for (let k = 0; k < 3 - row; k++) {
          place({
            data: cylinder(0.7, 0.16, 0.16, 6),
            color: BARK,
            x: -1.9,
            z: -0.1 + (k - (2 - row) / 2) * 0.17,
            y: 0.09 + row * 0.14,
            rotation: [0, 0, Math.PI / 2],
          });
        }
      }
      // Drying rack with hides.
      for (const x of [0.9, 1.7]) {
        place({ data: cylinder(0.9, 0.04, 0.05, 4), color: DARK_BARK, x, z: 0.45, y: 0.45 });
      }
      place({
        data: cylinder(0.85, 0.03, 0.03, 4),
        color: DARK_BARK,
        x: 1.3,
        z: 0.45,
        y: 0.85,
        rotation: [0, 0, Math.PI / 2],
      });
      place({ data: box(0.32, 0.45, 0.03), color: [0.62, 0.45, 0.3], x: 1.12, z: 0.45, y: 0.6 });
      place({ data: box(0.28, 0.38, 0.03), color: [0.75, 0.62, 0.45], x: 1.5, z: 0.45, y: 0.64 });
      // The banner.
      place({ data: cylinder(2.4, 0.04, 0.06, 5), color: DARK_BARK, x: -0.6, z: -1.95, y: 1.2 });
      place({ data: box(0.02, 0.32, 0.5), color: [0.8, 0.2, 0.16], x: -0.6, z: -1.69, y: 2.2 });
      break;
    }
  }
  return mergeParts(parts);
}
