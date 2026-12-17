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
  /**
   * Darkens the part towards its bottom by this share (0–1), a cheap stand-in for ambient
   * occlusion: canopies get shaded undersides, walls darken where they meet the ground.
   */
  shade?: number;
}

const colorize = (data: VertexData, color: Rgb, shade = 0): VertexData => {
  const positions = data.positions ?? [];
  const count = positions.length / 3;
  let minY = Infinity;
  let maxY = -Infinity;
  if (shade > 0) {
    for (let i = 0; i < count; i++) {
      const y = positions[i * 3 + 1] as number;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }
  const span = maxY - minY || 1;
  const colors = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) {
    const k = shade > 0 ? 1 - shade * (1 - ((positions[i * 3 + 1] as number) - minY) / span) : 1;
    colors.set([color[0] * k, color[1] * k, color[2] * k, 1], i * 4);
  }
  data.colors = colors;
  return data;
};

/** Merges primitive parts into one vertex buffer with per-part colour and transform. */
export function mergeParts(parts: readonly Part[]): VertexData {
  const prepared = parts.map((part) => {
    const [sx, sy, sz] = part.scale ?? [1, 1, 1];
    const [rx, ry, rz] = part.rotation ?? [0, 0, 0];
    const [tx, ty, tz] = part.at ?? [0, 0, 0];
    const matrix = Matrix.Compose(
      new Vector3(sx, sy, sz),
      Quaternion.FromEulerAngles(rx, ry, rz),
      new Vector3(tx, ty, tz),
    );
    // Drop UVs: models are vertex-coloured, and merge() needs matching attributes.
    part.data.uvs = null;
    return colorize(part.data, part.color, part.shade).transform(matrix);
  });
  const [first, ...rest] = prepared;
  if (!first) throw new Error('mergeParts needs at least one part');
  return rest.length ? first.merge(rest, true) : first;
}

export const cylinder = (height: number, top: number, bottom: number, tessellation = 6) =>
  CreateCylinderVertexData({ height, diameterTop: top, diameterBottom: bottom, tessellation });
export const ico = (radius: number, subdivisions = 1, smooth = false) =>
  CreateIcoSphereVertexData({ radius, subdivisions, flat: !smooth });
export const box = (width: number, height: number, depth: number) =>
  CreateBoxVertexData({ width, height, depth });
export const disc = (radius: number, tessellation = 8) =>
  CreateDiscVertexData({ radius, tessellation, sideOrientation: 2 /* double-sided */ });

export const BARK: Rgb = [0.38, 0.26, 0.16];
const LEAF: Rgb = [0.27, 0.5, 0.22];
const NEEDLE: Rgb = [0.15, 0.34, 0.24];
export const STONE: Rgb = [0.56, 0.55, 0.52];
export const DARK_STONE: Rgb = [0.4, 0.39, 0.38];
export const WOOD: Rgb = [0.48, 0.33, 0.2];

/** One model per resource node kind, centred on its tile at local origin. */
export function nodeModel(kind: NodeKindId): VertexData {
  switch (kind) {
    case 'oak':
      // A trunk with a branch and a full, clumped crown, shaded darker underneath.
      return mergeParts([
        { data: cylinder(0.85, 0.1, 0.2, 7), color: BARK, at: [0, 0.42, 0], shade: 0.35 },
        {
          data: cylinder(0.4, 0.04, 0.08, 5),
          color: BARK,
          at: [0.12, 0.82, 0.02],
          rotation: [0, 0, -0.7],
        },
        {
          data: ico(0.48, 1, true),
          color: LEAF,
          at: [0, 1.08, 0],
          scale: [1, 0.82, 1],
          shade: 0.45,
        },
        {
          data: ico(0.33, 1, true),
          color: [0.31, 0.55, 0.25],
          at: [0.26, 1.32, -0.12],
          shade: 0.4,
        },
        { data: ico(0.3, 1, true), color: [0.24, 0.46, 0.2], at: [-0.24, 1.18, 0.18], shade: 0.4 },
      ]);
    case 'pine':
      // Three tiers of drooping boughs on a straight trunk.
      return mergeParts([
        { data: cylinder(0.5, 0.08, 0.14, 7), color: BARK, at: [0, 0.25, 0], shade: 0.35 },
        { data: cylinder(0.7, 0.1, 0.98, 9), color: NEEDLE, at: [0, 0.72, 0], shade: 0.5 },
        {
          data: cylinder(0.62, 0.06, 0.74, 9),
          color: [0.16, 0.36, 0.26],
          at: [0, 1.12, 0],
          shade: 0.45,
        },
        {
          data: cylinder(0.55, 0, 0.48, 9),
          color: [0.19, 0.4, 0.28],
          at: [0, 1.5, 0],
          shade: 0.35,
        },
      ]);
    case 'berryBush':
      return mergeParts([
        {
          data: ico(0.3, 1, true),
          color: [0.3, 0.48, 0.24],
          at: [0, 0.2, 0],
          scale: [1.1, 0.8, 1],
          shade: 0.45,
        },
        { data: ico(0.07, 0), color: [0.72, 0.14, 0.3], at: [0.2, 0.32, 0.1] },
        { data: ico(0.07, 0), color: [0.72, 0.14, 0.3], at: [-0.15, 0.36, -0.12] },
        { data: ico(0.07, 0), color: [0.72, 0.14, 0.3], at: [0.02, 0.42, 0.2] },
      ]);
    case 'rock':
      return mergeParts([
        { data: ico(0.42, 1), color: STONE, at: [0, 0.12, 0], scale: [1, 0.65, 0.85], shade: 0.35 },
        {
          data: ico(0.2, 1),
          color: DARK_STONE,
          at: [0.32, 0.05, 0.2],
          scale: [1, 0.7, 1],
          shade: 0.3,
        },
      ]);
    case 'ironOre':
      return mergeParts([
        { data: ico(0.45, 0), color: [0.36, 0.33, 0.32], at: [0, 0.14, 0], scale: [1, 0.7, 0.9] },
        { data: ico(0.12, 0), color: [0.62, 0.32, 0.18], at: [0.2, 0.33, 0.05] },
        { data: ico(0.1, 0), color: [0.62, 0.32, 0.18], at: [-0.22, 0.25, -0.12] },
      ]);
    case 'clayPit':
      return mergeParts([
        {
          data: disc(0.44, 9),
          color: [0.6, 0.38, 0.25],
          at: [0, 0.04, 0],
          rotation: [Math.PI / 2, 0, 0],
        },
        { data: ico(0.16, 0), color: [0.68, 0.45, 0.3], at: [0.28, 0.06, 0.2], scale: [1, 0.5, 1] },
      ]);
    case 'fishShoal':
      return mergeParts(
        [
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
      );
  }
}

/** Visual height (world units) of node models, used for culling bounds. */
export const NODE_MODEL_HEIGHT = 1.7;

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
      for (let k = 0; k < 7; k++) {
        const a = (k / 7) * Math.PI * 2;
        place({
          data: ico(0.12, 0),
          color: DARK_STONE,
          x: Math.cos(a) * 0.38,
          z: Math.sin(a) * 0.38,
          y: 0.05,
        });
      }
      place({
        data: cylinder(0.7, 0.08, 0.08, 5),
        color: WOOD,
        x: 0,
        z: 0,
        y: 0.1,
        rotation: [Math.PI / 2, 0.5, 0],
      });
      place({
        data: cylinder(0.7, 0.08, 0.08, 5),
        color: WOOD,
        x: 0,
        z: 0,
        y: 0.14,
        rotation: [Math.PI / 2, -0.6, 0],
      });
      place({ data: ico(0.16, 0), color: [1, 0.55, 0.15], x: 0, z: 0, y: 0.22 });
      for (const [x, z, a] of [
        [-1.6, 0.8, 0.4],
        [1.4, 1.3, -0.5],
        [0.2, -1.8, 0.1],
      ] as const) {
        place({
          data: cylinder(1, 0, 1.3, 4),
          color: [0.8, 0.74, 0.6],
          x,
          z,
          y: 0.5,
          rotation: [0, a, 0],
        });
      }
      place({
        data: box(0.5, 0.35, 0.4),
        color: WOOD,
        x: 1.2,
        z: -0.9,
        y: 0.17,
        rotation: [0, 0.3, 0],
      });
      break;
    }
  }
  return mergeParts(parts);
}
