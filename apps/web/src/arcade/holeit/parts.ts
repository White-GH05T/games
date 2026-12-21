import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder';
import { CreateCylinder } from '@babylonjs/core/Meshes/Builders/cylinderBuilder';
import { CreateSphere } from '@babylonjs/core/Meshes/Builders/sphereBuilder';
import { CreateTorus } from '@babylonjs/core/Meshes/Builders/torusBuilder';
import { Vector4 } from '@babylonjs/core/Maths/math.vector';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { Scene } from '@babylonjs/core/scene';
import type { ObjectKind } from './kinds';
import type { CityObject } from './world';

/**
 * Low-poly 3D models for everything in Hole It's worlds. Each model is built once in a unit
 * space (x and z in [-0.5, 0.5], y from 0 to 1, facing +x) and drawn for every object of its
 * kind as a thin instance stretched to the object's footprint and height.
 */

export type Rgb = readonly [number, number, number];
export type MaterialKey = 'solid' | 'windows' | 'shop' | 'glow';

export interface PartSpec {
  build: (scene: Scene) => Mesh;
  /** 'tint' uses the object's own colour; a function derives one from the object. */
  color: Rgb | 'tint' | ((o: CityObject) => Rgb);
  material?: MaterialKey;
}

export const hex = (h: string): Rgb => {
  const n = parseInt(h.slice(1), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
};
const darker = (c: Rgb, f: number): Rgb => [c[0] * f, c[1] * f, c[2] * f];

/** A box in the object's unit space: x/z in [-0.5, 0.5], y from `y0` up. */
function box(
  scene: Scene,
  w: number,
  h: number,
  d: number,
  x = 0,
  y0 = 0,
  z = 0,
  faceUV?: Vector4[],
) {
  const m = CreateBox(
    'p',
    { width: w, height: h, depth: d, ...(faceUV ? { faceUV, wrap: true } : {}) },
    scene,
  );
  m.position.set(x, y0 + h / 2, z);
  m.bakeCurrentTransformIntoVertices();
  return m;
}

function cylinder(
  scene: Scene,
  dTop: number,
  dBottom: number,
  h: number,
  x = 0,
  y0 = 0,
  z = 0,
  sides = 10,
) {
  const m = CreateCylinder(
    'p',
    { diameterTop: dTop, diameterBottom: dBottom, height: h, tessellation: sides },
    scene,
  );
  m.position.set(x, y0 + h / 2, z);
  m.bakeCurrentTransformIntoVertices();
  return m;
}

function blob(scene: Scene, d: number, x: number, y: number, z: number, segments = 5) {
  const m = CreateSphere('p', { diameter: d, segments }, scene);
  m.position.set(x, y, z);
  m.bakeCurrentTransformIntoVertices();
  m.convertToFlatShadedMesh();
  return m;
}

function merge(meshes: Mesh[]): Mesh {
  return Mesh.MergeMeshes(meshes, true, true) ?? meshes[0]!;
}

function wheels(scene: Scene, y = 0.15) {
  const parts: Mesh[] = [];
  for (const x of [-0.3, 0.3])
    for (const z of [-0.45, 0.45]) {
      const w = CreateCylinder('w', { diameter: 0.3, height: 0.12, tessellation: 8 }, scene);
      w.rotation.x = Math.PI / 2;
      w.position.set(x, y, z);
      w.bakeCurrentTransformIntoVertices();
      parts.push(w);
    }
  return merge(parts);
}

/** Box UVs: walls repeat the window texture, roof and floor take a plain corner. */
function wallUV(repeatX: number, repeatY: number): Vector4[] {
  const side = new Vector4(0, 0, repeatX, repeatY);
  const plain = new Vector4(0, 0, 0.01, 0.01);
  return [side, side, side, side, plain, plain];
}

const ROOFS = ['#b5533c', '#8a4b3a', '#5b6b7a', '#9c3d2e', '#6b5a4c'].map(hex);
const AWNINGS = ['#e04f5f', '#3d8fd9', '#2fae7a', '#f0a23a'].map(hex);
const SKIN = hex('#f1c9a5');
const GLASS = hex('#33465a');
const TYRE = hex('#1d1f24');

const CITY_PARTS: Partial<Record<ObjectKind, PartSpec[]>> = {
  person: [
    { build: (s) => cylinder(s, 0.55, 0.85, 0.62), color: 'tint' },
    { build: (s) => blob(s, 0.55, 0, 0.82, 0, 6), color: SKIN },
  ],
  cone: [
    { build: (s) => cylinder(s, 0.1, 0.8, 0.95, 0, 0.05), color: 'tint' },
    { build: (s) => box(s, 1, 0.08, 1), color: darker(hex('#ff8a2b'), 0.7) },
  ],
  hydrant: [
    {
      build: (s) => merge([cylinder(s, 0.6, 0.7, 0.75), blob(s, 0.65, 0, 0.78, 0)]),
      color: 'tint',
    },
  ],
  bin: [{ build: (s) => cylinder(s, 0.95, 0.8, 1), color: 'tint' }],
  lamp: [
    { build: (s) => cylinder(s, 0.22, 0.32, 1, 0, 0, 0, 6), color: 'tint' },
    { build: (s) => blob(s, 0.75, 0, 1.02, 0, 4), color: hex('#fff1b8'), material: 'glow' },
  ],
  bench: [
    {
      build: (s) =>
        merge([
          box(s, 1, 0.22, 0.55, 0, 0.4),
          box(s, 1, 0.55, 0.14, 0, 0.55, 0.3),
          box(s, 0.08, 0.4, 0.5, -0.42),
          box(s, 0.08, 0.4, 0.5, 0.42),
        ]),
      color: 'tint',
    },
  ],
  bush: [{ build: (s) => blob(s, 1, 0, 0.5, 0), color: 'tint' }],
  tree: [
    { build: (s) => cylinder(s, 0.14, 0.2, 0.55, 0, 0, 0, 6), color: hex('#7a5233') },
    {
      build: (s) => merge([blob(s, 0.95, 0, 0.62, 0), blob(s, 0.6, 0.12, 0.95, -0.05, 4)]),
      color: 'tint',
    },
  ],
  car: [
    { build: (s) => box(s, 1, 0.48, 0.92, 0, 0.14), color: 'tint' },
    { build: (s) => box(s, 0.5, 0.42, 0.8, -0.06, 0.6), color: GLASS },
    { build: (s) => wheels(s), color: TYRE },
  ],
  van: [
    { build: (s) => box(s, 1, 0.8, 0.95, 0, 0.14), color: 'tint' },
    { build: (s) => box(s, 0.1, 0.32, 0.86, 0.47, 0.55), color: GLASS },
    { build: (s) => wheels(s), color: TYRE },
  ],
  bus: [
    { build: (s) => box(s, 1, 0.84, 0.96, 0, 0.12), color: 'tint' },
    { build: (s) => box(s, 1.01, 0.24, 0.98, 0, 0.55), color: GLASS },
    { build: (s) => wheels(s, 0.12), color: TYRE },
  ],
  fountain: [
    { build: (s) => cylinder(s, 1, 1, 0.35, 0, 0, 0, 16), color: hex('#c7c2b6') },
    { build: (s) => cylinder(s, 0.84, 0.84, 0.36, 0, 0.01, 0, 16), color: hex('#5fb3e6') },
    {
      build: (s) => merge([cylinder(s, 0.12, 0.16, 1.4, 0, 0, 0, 8), blob(s, 0.3, 0, 1.45, 0, 5)]),
      color: hex('#dff3ff'),
    },
  ],
  kiosk: [
    { build: (s) => box(s, 0.9, 0.75, 0.9), color: 'tint' },
    {
      build: (s) => box(s, 1.1, 0.14, 1.1, 0, 0.75),
      color: (o) => AWNINGS[o.id % AWNINGS.length]!,
    },
  ],
  house: [
    { build: (s) => box(s, 1, 0.62, 1), color: 'tint' },
    {
      build: (s) => {
        const m = CreateCylinder(
          'roof',
          { diameterTop: 0, diameterBottom: Math.SQRT2 * 1.08, height: 0.42, tessellation: 4 },
          s,
        );
        m.rotation.y = Math.PI / 4;
        m.position.y = 0.62 + 0.21;
        m.bakeCurrentTransformIntoVertices();
        m.convertToFlatShadedMesh();
        return m;
      },
      color: (o) => ROOFS[o.id % ROOFS.length]!,
    },
    { build: (s) => box(s, 0.18, 0.34, 0.04, 0, 0, 0.51), color: hex('#5a3b28') },
  ],
  shop: [
    { build: (s) => box(s, 1, 0.82, 1, 0, 0, 0, wallUV(2, 1)), color: 'tint', material: 'shop' },
    { build: (s) => box(s, 1.04, 0.08, 1.04, 0, 0.82), color: hex('#8d939b') },
    {
      build: (s) => box(s, 0.9, 0.06, 0.18, 0, 0.42, 0.56),
      color: (o) => AWNINGS[o.id % AWNINGS.length]!,
    },
  ],
  office: [
    { build: (s) => box(s, 1, 1, 1, 0, 0, 0, wallUV(3, 4)), color: 'tint', material: 'windows' },
    {
      build: (s) =>
        merge([box(s, 1.02, 0.03, 1.02, 0, 1), box(s, 0.3, 0.07, 0.25, 0.15, 1.03, -0.1)]),
      color: hex('#7d858f'),
    },
  ],
  tower: [
    { build: (s) => box(s, 1, 1, 1, 0, 0, 0, wallUV(4, 8)), color: 'tint', material: 'windows' },
    { build: (s) => box(s, 0.62, 0.08, 0.62, 0, 1), color: hex('#6d7580') },
    { build: (s) => cylinder(s, 0.02, 0.04, 0.22, 0, 1.08, 0, 5), color: hex('#c7ccd3') },
    { build: (s) => blob(s, 0.06, 0, 1.31, 0, 4), color: hex('#ff4b4b'), material: 'glow' },
  ],
};

// ── Shapes for the other worlds ─────────────────────────────────────────────

/** An ellipsoid centred at (x, y, z) with the given diameters, faceted. */
function egg(
  scene: Scene,
  dx: number,
  dy: number,
  dz: number,
  x: number,
  y: number,
  z: number,
  segments = 5,
  flat = true,
) {
  const m = CreateSphere('p', { diameterX: dx, diameterY: dy, diameterZ: dz, segments }, scene);
  m.position.set(x, y, z);
  m.bakeCurrentTransformIntoVertices();
  if (flat) m.convertToFlatShadedMesh();
  return m;
}

/** A cone standing on y0. */
function cone(scene: Scene, d: number, h: number, x = 0, y0 = 0, z = 0, sides = 8) {
  return cylinder(scene, 0, d, h, x, y0, z, sides);
}

/** A cylinder lying along the x axis (logs, bales, wheels seen from the side). */
function lying(scene: Scene, d: number, len: number, x = 0, y = 0.5, z = 0, sides = 10) {
  const m = CreateCylinder('p', { diameter: d, height: len, tessellation: sides }, scene);
  m.rotation.z = Math.PI / 2;
  m.position.set(x, y, z);
  m.bakeCurrentTransformIntoVertices();
  return m;
}

/** A cylinder lying along the z axis. */
function lyingZ(scene: Scene, d: number, len: number, x = 0, y = 0.5, z = 0, sides = 10) {
  const m = CreateCylinder('p', { diameter: d, height: len, tessellation: sides }, scene);
  m.rotation.x = Math.PI / 2;
  m.position.set(x, y, z);
  m.bakeCurrentTransformIntoVertices();
  return m;
}

/** A ring lying flat (or standing, with `upright`). */
function ring(scene: Scene, d: number, thickness: number, x = 0, y = 0, z = 0, upright = false) {
  const m = CreateTorus('p', { diameter: d, thickness, tessellation: 20 }, scene);
  if (upright) m.rotation.x = Math.PI / 2;
  m.position.set(x, y, z);
  m.bakeCurrentTransformIntoVertices();
  return m;
}

/** A gable roof: a triangular prism along x sitting on y0. */
function gable(scene: Scene, w: number, h: number, d: number, y0: number) {
  const m = CreateCylinder('roof', { diameter: 1, height: w, tessellation: 3 }, scene);
  m.rotation.z = Math.PI / 2;
  m.rotation.x = -Math.PI / 2;
  m.bakeCurrentTransformIntoVertices();
  // The triangle spans y in [-0.5, 0.25] and z in [-0.43, 0.43]; fit it to the box.
  m.scaling.set(1, h / 0.75, d / 0.866);
  m.position.set(0, y0 + (h * 0.5) / 0.75, 0);
  m.bakeCurrentTransformIntoVertices();
  m.convertToFlatShadedMesh();
  return m;
}

/** Four legs under a body, for animals. */
function legs(scene: Scene, h: number, spread = 0.26, side = 0.22, d = 0.13) {
  const parts: Mesh[] = [];
  for (const x of [-spread, spread])
    for (const z of [-side, side]) parts.push(cylinder(scene, d, d, h, x, 0, z, 5));
  return merge(parts);
}

const shade = (f: number) => (o: CityObject) => darker(hex(o.color), f);
const WHITE = hex('#ffffff');
const BLACK = hex('#222222');
const BROWN = hex('#7a5233');
const LEAF = hex('#4caf50');
const STEM = hex('#5a8f2e');
const PINK = hex('#ff9fb2');
const CREAM = hex('#fff3e6');
const RED = hex('#e8262e');
const GOLD = hex('#ffd84d');
const SPRINKLES = ['#ff4b6e', '#3db5ff', '#ffe14d', '#5fd38a', '#b77dff'].map(hex);

/** Body, head and legs of a four-legged animal, facing +x. */
function beast(
  bodyY: number,
  headY: number,
  headD: number,
  legH: number,
  extras: PartSpec[] = [],
  legColor: Rgb | 'tint' | ((o: CityObject) => Rgb) = shade(0.6),
): PartSpec[] {
  return [
    { build: (s) => egg(s, 0.8, 0.52, 0.95, -0.05, bodyY, 0, 6), color: 'tint' },
    { build: (s) => egg(s, headD, headD, headD * 0.9, 0.4, headY, 0, 6), color: 'tint' },
    { build: (s) => legs(s, legH), color: legColor },
    ...extras,
  ];
}

const THEME_PARTS: Partial<Record<ObjectKind, PartSpec[]>> = {
  // Forest
  flower: [
    { build: (s) => cylinder(s, 0.1, 0.12, 0.62, 0, 0, 0, 5), color: STEM },
    { build: (s) => cylinder(s, 1, 0.7, 0.22, 0, 0.6, 0, 7), color: 'tint' },
    { build: (s) => egg(s, 0.38, 0.3, 0.38, 0, 0.86, 0, 4), color: GOLD },
  ],
  mushroom: [
    { build: (s) => cylinder(s, 0.32, 0.42, 0.55, 0, 0, 0, 7), color: CREAM },
    { build: (s) => egg(s, 1, 0.7, 1, 0, 0.62, 0, 6), color: 'tint' },
    {
      build: (s) =>
        merge([
          egg(s, 0.16, 0.12, 0.16, 0.22, 0.88, 0.1, 3),
          egg(s, 0.14, 0.12, 0.14, -0.15, 0.9, -0.18, 3),
          egg(s, 0.12, 0.1, 0.12, -0.1, 0.94, 0.2, 3),
        ]),
      color: WHITE,
    },
  ],
  rock: [{ build: (s) => egg(s, 1, 1.6, 1, 0, 0.3, 0, 3), color: 'tint' }],
  stump: [
    { build: (s) => cylinder(s, 0.85, 1, 0.95, 0, 0, 0, 9), color: 'tint' },
    { build: (s) => cylinder(s, 0.8, 0.8, 0.06, 0, 0.94, 0, 9), color: hex('#e3c08f') },
  ],
  rabbit: [
    { build: (s) => egg(s, 0.75, 0.6, 0.9, -0.1, 0.35, 0, 5), color: 'tint' },
    { build: (s) => egg(s, 0.42, 0.42, 0.5, 0.3, 0.62, 0, 5), color: 'tint' },
    {
      build: (s) =>
        merge([
          box(s, 0.1, 0.45, 0.14, 0.26, 0.75, 0.12),
          box(s, 0.1, 0.45, 0.14, 0.26, 0.75, -0.12),
        ]),
      color: 'tint',
    },
    { build: (s) => egg(s, 0.22, 0.22, 0.3, -0.48, 0.42, 0, 3), color: WHITE },
  ],
  fox: beast(
    0.55,
    0.72,
    0.36,
    0.38,
    [
      { build: (s) => egg(s, 0.45, 0.22, 0.35, -0.55, 0.62, 0, 4), color: 'tint' },
      { build: (s) => egg(s, 0.14, 0.14, 0.3, -0.76, 0.66, 0, 3), color: WHITE },
      {
        build: (s) =>
          merge([
            cone(s, 0.14, 0.2, 0.42, 0.85, 0.12, 4),
            cone(s, 0.14, 0.2, 0.42, 0.85, -0.12, 4),
          ]),
        color: 'tint',
      },
    ],
    BLACK,
  ),
  log: [
    { build: (s) => lying(s, 1, 1, 0, 0.5, 0, 9), color: 'tint' },
    {
      build: (s) =>
        merge([lying(s, 0.85, 0.02, 0.5, 0.5, 0, 9), lying(s, 0.85, 0.02, -0.5, 0.5, 0, 9)]),
      color: hex('#d9b07a'),
    },
  ],
  pine: [
    { build: (s) => cylinder(s, 0.1, 0.14, 0.25, 0, 0, 0, 6), color: BROWN },
    {
      build: (s) =>
        merge([
          cone(s, 1, 0.45, 0, 0.18, 0, 7),
          cone(s, 0.8, 0.4, 0, 0.42, 0, 7),
          cone(s, 0.55, 0.36, 0, 0.64, 0, 7),
        ]),
      color: 'tint',
    },
  ],
  bigpine: [
    { build: (s) => cylinder(s, 0.12, 0.18, 0.22, 0, 0, 0, 8), color: BROWN },
    {
      build: (s) =>
        merge([
          cone(s, 1, 0.34, 0, 0.16, 0, 8),
          cone(s, 0.84, 0.3, 0, 0.36, 0, 8),
          cone(s, 0.66, 0.28, 0, 0.54, 0, 8),
          cone(s, 0.46, 0.26, 0, 0.72, 0, 8),
        ]),
      color: 'tint',
    },
    { build: (s) => egg(s, 0.08, 0.08, 0.08, 0, 0.98, 0, 3), color: GOLD, material: 'glow' },
  ],
  deer: beast(0.6, 0.86, 0.3, 0.5, [
    {
      build: (s) =>
        merge([
          cylinder(s, 0.03, 0.04, 0.22, 0.4, 0.98, 0.1, 4),
          cylinder(s, 0.03, 0.04, 0.22, 0.4, 0.98, -0.1, 4),
          box(s, 0.03, 0.03, 0.18, 0.4, 1.12, 0.14),
          box(s, 0.03, 0.03, 0.18, 0.4, 1.12, -0.14),
        ]),
      color: hex('#e3c9a0'),
    },
    { build: (s) => egg(s, 0.12, 0.14, 0.2, -0.48, 0.66, 0, 3), color: WHITE },
  ]),
  bear: beast(0.5, 0.68, 0.42, 0.32, [
    {
      build: (s) =>
        merge([
          egg(s, 0.12, 0.12, 0.12, 0.38, 0.9, 0.14, 3),
          egg(s, 0.12, 0.12, 0.12, 0.38, 0.9, -0.14, 3),
        ]),
      color: 'tint',
    },
    { build: (s) => egg(s, 0.16, 0.12, 0.16, 0.6, 0.64, 0, 3), color: hex('#c9a27a') },
  ]),
  tent: [
    {
      build: (s) => {
        const m = cone(s, 1.38, 1, 0, 0, 0, 4);
        m.rotation.y = Math.PI / 4;
        m.bakeCurrentTransformIntoVertices();
        m.convertToFlatShadedMesh();
        return m;
      },
      color: 'tint',
    },
    { build: (s) => box(s, 0.03, 0.45, 0.28, 0.5, 0, 0), color: hex('#2a2a35') },
  ],
  cabin: [
    {
      build: (s) =>
        merge([
          lying(s, 0.16, 1, 0, 0.08, 0.42),
          lying(s, 0.16, 1, 0, 0.08, -0.42),
          box(s, 1, 0.6, 0.9),
        ]),
      color: 'tint',
    },
    { build: (s) => gable(s, 1.08, 0.42, 1.04, 0.6), color: hex('#5a3b28') },
    { build: (s) => box(s, 0.12, 0.35, 0.12, 0.25, 0.75, 0.25), color: hex('#8d8d8d') },
    { build: (s) => box(s, 0.2, 0.36, 0.04, 0, 0, 0.46), color: hex('#3a2616') },
    {
      build: (s) =>
        merge([
          box(s, 0.18, 0.16, 0.03, -0.3, 0.28, 0.46),
          box(s, 0.18, 0.16, 0.03, 0.3, 0.28, 0.46),
        ]),
      color: hex('#ffd98a'),
      material: 'glow',
    },
  ],
  boulder: [
    { build: (s) => egg(s, 1, 1.5, 1, 0, 0.42, 0, 3), color: 'tint' },
    { build: (s) => egg(s, 0.5, 0.5, 0.5, 0.3, 0.2, 0.3, 3), color: shade(0.85) },
  ],

  // Sea
  shell: [
    { build: (s) => egg(s, 1, 1.2, 1, 0, 0.05, 0, 4), color: 'tint' },
    { build: (s) => egg(s, 0.4, 0.5, 0.4, -0.3, 0.15, 0, 3), color: shade(0.85) },
  ],
  starfish: [
    {
      build: (s) => {
        const arms: Mesh[] = [];
        for (let i = 0; i < 5; i++) {
          const a = (i / 5) * Math.PI * 2;
          const arm = egg(s, 0.55, 1, 0.2, 0, 0.3, 0, 3);
          arm.position.set(Math.cos(a) * 0.24, 0, Math.sin(a) * 0.24);
          arm.rotation.y = -a;
          arm.bakeCurrentTransformIntoVertices();
          arms.push(arm);
        }
        return merge(arms);
      },
      color: 'tint',
    },
  ],
  crab: [
    { build: (s) => egg(s, 0.7, 0.7, 0.8, 0, 0.4, 0, 5), color: 'tint' },
    {
      build: (s) =>
        merge([
          egg(s, 0.3, 0.4, 0.26, 0.42, 0.5, 0.38, 3),
          egg(s, 0.3, 0.4, 0.26, 0.42, 0.5, -0.38, 3),
        ]),
      color: 'tint',
    },
    {
      build: (s) =>
        merge([
          egg(s, 0.1, 0.25, 0.1, 0.28, 0.85, 0.12, 3),
          egg(s, 0.1, 0.25, 0.1, 0.28, 0.85, -0.12, 3),
        ]),
      color: BLACK,
    },
  ],
  fish: [
    { build: (s) => egg(s, 0.78, 0.8, 0.6, 0.08, 0.5, 0, 5), color: 'tint' },
    {
      build: (s) => {
        const m = cone(s, 0.7, 0.32, 0, 0, 0, 4);
        m.rotation.z = -Math.PI / 2;
        m.position.set(-0.42, 0.5, 0);
        m.bakeCurrentTransformIntoVertices();
        return m;
      },
      color: shade(0.75),
    },
    {
      build: (s) =>
        merge([
          egg(s, 0.1, 0.12, 0.1, 0.32, 0.6, 0.24, 3),
          egg(s, 0.1, 0.12, 0.1, 0.32, 0.6, -0.24, 3),
        ]),
      color: BLACK,
    },
  ],
  coral: [
    {
      build: (s) =>
        merge([
          cylinder(s, 0.2, 0.32, 0.9, 0, 0, 0, 6),
          cylinder(s, 0.16, 0.26, 0.7, 0.24, 0, 0.14, 6),
          cylinder(s, 0.16, 0.26, 0.6, -0.24, 0, -0.1, 6),
          cylinder(s, 0.14, 0.22, 0.5, -0.05, 0, 0.3, 6),
          egg(s, 0.26, 0.2, 0.26, 0, 0.92, 0, 3),
          egg(s, 0.22, 0.18, 0.22, 0.24, 0.72, 0.14, 3),
          egg(s, 0.22, 0.18, 0.22, -0.24, 0.62, -0.1, 3),
        ]),
      color: 'tint',
    },
  ],
  buoy: [
    { build: (s) => cylinder(s, 0.7, 1, 0.5, 0, 0, 0, 10), color: 'tint' },
    { build: (s) => cylinder(s, 0.22, 0.32, 0.4, 0, 0.5, 0, 8), color: WHITE },
    { build: (s) => egg(s, 0.3, 0.2, 0.3, 0, 0.95, 0, 4), color: GOLD, material: 'glow' },
  ],
  turtle: [
    { build: (s) => egg(s, 0.75, 1.3, 0.75, -0.05, 0.25, 0, 4), color: 'tint' },
    { build: (s) => egg(s, 0.26, 0.6, 0.24, 0.42, 0.3, 0, 4), color: hex('#9bd18a') },
    {
      build: (s) =>
        merge([
          box(s, 0.22, 0.12, 0.3, 0.22, 0, 0.38),
          box(s, 0.22, 0.12, 0.3, 0.22, 0, -0.38),
          box(s, 0.18, 0.12, 0.22, -0.3, 0, 0.3),
          box(s, 0.18, 0.12, 0.22, -0.3, 0, -0.3),
        ]),
      color: hex('#9bd18a'),
    },
  ],
  umbrella: [
    { build: (s) => cylinder(s, 0.05, 0.05, 0.85, 0, 0, 0, 5), color: WHITE },
    { build: (s) => cone(s, 1, 0.32, 0, 0.66, 0, 8), color: 'tint' },
  ],
  surfboard: [
    { build: (s) => egg(s, 1, 1, 0.95, 0, 0.5, 0, 5, false), color: 'tint' },
    { build: (s) => box(s, 0.9, 0.12, 0.12, 0, 0.92, 0), color: WHITE },
  ],
  palm: [
    {
      build: (s) =>
        merge([
          cylinder(s, 0.1, 0.13, 0.3, 0, 0, 0, 6),
          cylinder(s, 0.09, 0.11, 0.3, 0.04, 0.28, 0, 6),
          cylinder(s, 0.08, 0.1, 0.28, 0.08, 0.55, 0, 6),
        ]),
      color: hex('#a07a4a'),
    },
    {
      build: (s) => {
        const leaves: Mesh[] = [];
        for (let i = 0; i < 6; i++) {
          const a = (i / 6) * Math.PI * 2;
          const leaf = egg(s, 0.55, 0.1, 0.18, 0.26, 0, 0, 3);
          leaf.rotation.z = -0.35;
          leaf.rotation.y = a;
          leaf.position.set(0.08, 0.86, 0);
          leaf.bakeCurrentTransformIntoVertices();
          leaves.push(leaf);
        }
        return merge(leaves);
      },
      color: 'tint',
    },
    {
      build: (s) =>
        merge([
          egg(s, 0.12, 0.12, 0.12, 0.12, 0.8, 0.06, 3),
          egg(s, 0.12, 0.12, 0.12, 0.04, 0.8, -0.08, 3),
        ]),
      color: hex('#6b4a2a'),
    },
  ],
  dolphin: [
    { build: (s) => egg(s, 1, 0.7, 0.75, 0, 0.42, 0, 6), color: 'tint' },
    { build: (s) => box(s, 0.16, 0.34, 0.08, -0.05, 0.62, 0), color: 'tint' },
    { build: (s) => box(s, 0.14, 0.08, 0.62, -0.5, 0.32, 0), color: 'tint' },
    { build: (s) => egg(s, 0.6, 0.4, 0.5, 0.1, 0.28, 0, 4), color: hex('#dfe9f2') },
  ],
  boat: [
    {
      build: (s) => {
        const hull = box(s, 0.8, 0.5, 0.9, -0.1, 0);
        const bow = cylinder(s, 0.9, 0.9, 0.5, 0.3, 0, 0, 3);
        return merge([hull, bow]);
      },
      color: 'tint',
    },
    { build: (s) => box(s, 0.32, 0.45, 0.6, -0.15, 0.5), color: WHITE },
    { build: (s) => box(s, 0.05, 0.2, 0.5, 0.02, 0.65), color: GLASS },
  ],
  hut: [
    { build: (s) => cylinder(s, 0.82, 0.86, 0.55, 0, 0, 0, 8), color: hex('#e3c08f') },
    { build: (s) => cone(s, 1.12, 0.5, 0, 0.5, 0, 8), color: 'tint' },
    { build: (s) => box(s, 0.05, 0.32, 0.2, 0.42, 0), color: hex('#5a3b28') },
  ],
  yacht: [
    {
      build: (s) =>
        merge([box(s, 0.75, 0.38, 0.9, -0.12, 0), cylinder(s, 0.9, 0.9, 0.38, 0.25, 0, 0, 3)]),
      color: 'tint',
    },
    { build: (s) => box(s, 0.55, 0.3, 0.7, -0.1, 0.38), color: 'tint' },
    { build: (s) => box(s, 0.56, 0.1, 0.71, -0.1, 0.52), color: GLASS },
    { build: (s) => box(s, 0.3, 0.2, 0.5, -0.15, 0.68), color: WHITE },
    { build: (s) => box(s, 0.76, 0.06, 0.91, -0.12, 0.18), color: hex('#2f5f8f') },
  ],
  whale: [
    { build: (s) => egg(s, 1, 0.8, 0.85, 0, 0.42, 0, 6), color: 'tint' },
    { build: (s) => egg(s, 0.7, 0.35, 0.65, 0.08, 0.22, 0, 5), color: hex('#d8e4ee') },
    { build: (s) => box(s, 0.14, 0.06, 0.62, -0.52, 0.45, 0), color: 'tint' },
    { build: (s) => cylinder(s, 0.03, 0.12, 0.35, 0.25, 0.8, 0, 6), color: hex('#bfe9ff') },
  ],
  lighthouse: [
    { build: (s) => cylinder(s, 1, 1, 0.08, 0, 0, 0, 12), color: hex('#8d8d8d') },
    { build: (s) => cylinder(s, 0.48, 0.72, 0.72, 0, 0.08, 0, 12), color: 'tint' },
    {
      build: (s) =>
        merge([
          cylinder(s, 0.67, 0.69, 0.1, 0, 0.2, 0, 12),
          cylinder(s, 0.56, 0.58, 0.1, 0, 0.5, 0, 12),
        ]),
      color: RED,
    },
    {
      build: (s) => cylinder(s, 0.4, 0.4, 0.1, 0, 0.8, 0, 10),
      color: hex('#fff1a8'),
      material: 'glow',
    },
    { build: (s) => cone(s, 0.5, 0.12, 0, 0.9, 0, 10), color: RED },
  ],
  ship: [
    {
      build: (s) =>
        merge([box(s, 0.85, 0.42, 0.9, -0.07, 0), cylinder(s, 0.9, 0.9, 0.42, 0.42, 0, 0, 3)]),
      color: 'tint',
    },
    { build: (s) => box(s, 0.9, 0.05, 0.86, 0, 0.42), color: hex('#e8e2d4') },
    { build: (s) => box(s, 0.16, 0.4, 0.66, -0.38, 0.46), color: WHITE },
    {
      build: (s) =>
        merge([
          box(s, 0.14, 0.2, 0.7, -0.15, 0.46),
          box(s, 0.14, 0.2, 0.7, 0.03, 0.46),
          box(s, 0.14, 0.2, 0.7, 0.21, 0.46),
        ]),
      color: (o) => AWNINGS[o.id % AWNINGS.length]!,
    },
    { build: (s) => cylinder(s, 0.1, 0.1, 0.3, -0.38, 0.86, 0, 8), color: hex('#2c2f36') },
  ],

  // Fruit picnic
  blueberry: [
    { build: (s) => egg(s, 1, 1, 1, 0, 0.5, 0, 6, false), color: 'tint' },
    { build: (s) => cylinder(s, 0.3, 0.3, 0.08, 0, 0.96, 0, 5), color: hex('#1f2a5a') },
  ],
  grape: [
    {
      build: (s) =>
        merge([
          egg(s, 0.5, 0.5, 0.5, -0.2, 0.25, -0.18, 5, false),
          egg(s, 0.5, 0.5, 0.5, 0.22, 0.25, -0.12, 5, false),
          egg(s, 0.5, 0.5, 0.5, 0, 0.25, 0.24, 5, false),
          egg(s, 0.5, 0.5, 0.5, 0, 0.62, 0, 5, false),
        ]),
      color: 'tint',
    },
    { build: (s) => cylinder(s, 0.05, 0.06, 0.2, 0, 0.82, 0, 4), color: STEM },
  ],
  cherry: [
    {
      build: (s) =>
        merge([
          egg(s, 0.55, 0.55, 0.55, -0.2, 0.27, 0, 6, false),
          egg(s, 0.55, 0.55, 0.55, 0.22, 0.27, 0.05, 6, false),
        ]),
      color: 'tint',
    },
    {
      build: (s) => {
        const a = cylinder(s, 0.04, 0.05, 0.7, 0, 0, 0, 4);
        a.rotation.z = 0.4;
        a.position.set(-0.08, 0.45, 0);
        a.bakeCurrentTransformIntoVertices();
        const b = cylinder(s, 0.04, 0.05, 0.7, 0, 0, 0, 4);
        b.rotation.z = -0.4;
        b.position.set(0.1, 0.45, 0.02);
        b.bakeCurrentTransformIntoVertices();
        return merge([a, b]);
      },
      color: STEM,
    },
  ],
  ladybug: [
    { build: (s) => egg(s, 0.9, 1.2, 0.85, -0.05, 0.15, 0, 6, false), color: 'tint' },
    { build: (s) => egg(s, 0.3, 0.6, 0.45, 0.42, 0.25, 0, 4), color: BLACK },
    {
      build: (s) =>
        merge([
          egg(s, 0.16, 0.2, 0.16, 0.05, 0.72, 0.2, 3),
          egg(s, 0.16, 0.2, 0.16, 0.05, 0.72, -0.2, 3),
          egg(s, 0.14, 0.2, 0.14, -0.25, 0.66, 0.12, 3),
          egg(s, 0.14, 0.2, 0.14, -0.25, 0.66, -0.12, 3),
        ]),
      color: BLACK,
    },
  ],
  ant: [
    {
      build: (s) =>
        merge([
          egg(s, 0.36, 0.8, 0.6, -0.3, 0.45, 0, 4),
          egg(s, 0.26, 0.6, 0.4, 0.02, 0.45, 0, 4),
          egg(s, 0.28, 0.7, 0.5, 0.3, 0.5, 0, 4),
          box(s, 0.6, 0.15, 1, 0, 0.05),
        ]),
      color: 'tint',
    },
  ],
  strawberry: [
    {
      build: (s) =>
        merge([
          egg(s, 0.95, 0.7, 0.95, 0, 0.58, 0, 6, false),
          cylinder(s, 0.9, 0.15, 0.55, 0, 0.05, 0, 8),
        ]),
      color: 'tint',
    },
    { build: (s) => cylinder(s, 0.75, 0.55, 0.1, 0, 0.9, 0, 6), color: LEAF },
    {
      build: (s) => {
        const dots: Mesh[] = [];
        for (let i = 0; i < 8; i++) {
          const a = (i / 8) * Math.PI * 2;
          dots.push(
            egg(
              s,
              0.07,
              0.09,
              0.07,
              Math.cos(a) * 0.45,
              0.5 + (i % 2) * 0.18,
              Math.sin(a) * 0.45,
              2,
            ),
          );
        }
        return merge(dots);
      },
      color: hex('#ffe680'),
    },
  ],
  lemon: [
    {
      build: (s) =>
        merge([
          egg(s, 0.85, 1, 1, 0, 0.5, 0, 6, false),
          egg(s, 0.3, 0.3, 0.3, 0.5, 0.5, 0, 4),
          egg(s, 0.3, 0.3, 0.3, -0.5, 0.5, 0, 4),
        ]),
      color: 'tint',
    },
  ],
  apple: [
    { build: (s) => egg(s, 1, 0.95, 1, 0, 0.47, 0, 7, false), color: 'tint' },
    { build: (s) => cylinder(s, 0.06, 0.08, 0.22, 0, 0.88, 0, 4), color: BROWN },
    { build: (s) => egg(s, 0.3, 0.06, 0.16, 0.14, 1.0, 0, 3), color: LEAF },
  ],
  orange: [
    { build: (s) => egg(s, 1, 0.98, 1, 0, 0.49, 0, 7, false), color: 'tint' },
    { build: (s) => egg(s, 0.28, 0.06, 0.14, 0.1, 0.98, 0, 3), color: LEAF },
  ],
  pear: [
    {
      build: (s) =>
        merge([
          egg(s, 1, 0.68, 1, 0, 0.32, 0, 7, false),
          egg(s, 0.62, 0.55, 0.62, 0, 0.68, 0, 6, false),
        ]),
      color: 'tint',
    },
    { build: (s) => cylinder(s, 0.05, 0.07, 0.15, 0, 0.92, 0, 4), color: BROWN },
  ],
  banana: [
    {
      build: (s) => {
        const parts: Mesh[] = [];
        for (let i = 0; i < 5; i++) {
          const t = i / 4 - 0.5;
          parts.push(
            egg(s, 0.32, 0.9, 0.9 - Math.abs(t) * 0.8, t * 0.8, 0.45, t * t * 0.9 - 0.12, 5),
          );
        }
        return merge(parts);
      },
      color: 'tint',
    },
    {
      build: (s) =>
        merge([
          egg(s, 0.08, 0.3, 0.12, 0.45, 0.45, 0.08, 3),
          egg(s, 0.08, 0.3, 0.12, -0.45, 0.45, 0.08, 3),
        ]),
      color: hex('#5a3b28'),
    },
  ],
  coconut: [
    { build: (s) => egg(s, 1, 1, 1, 0, 0.5, 0, 5), color: 'tint' },
    {
      build: (s) =>
        merge([
          egg(s, 0.12, 0.12, 0.12, 0.3, 0.85, 0.1, 3),
          egg(s, 0.12, 0.12, 0.12, 0.3, 0.85, -0.1, 3),
          egg(s, 0.12, 0.12, 0.12, 0.42, 0.75, 0, 3),
        ]),
      color: hex('#3a2616'),
    },
  ],
  pineapple: [
    { build: (s) => egg(s, 0.9, 0.62, 0.9, 0, 0.31, 0, 6), color: 'tint' },
    {
      build: (s) => {
        const leaves: Mesh[] = [];
        for (let i = 0; i < 7; i++) {
          const a = (i / 7) * Math.PI * 2;
          const leaf = cone(s, 0.22, 0.42, 0, 0, 0, 4);
          leaf.rotation.x = 0.35;
          leaf.rotation.y = a;
          leaf.position.set(0, 0.58, 0);
          leaf.bakeCurrentTransformIntoVertices();
          leaves.push(leaf);
        }
        leaves.push(cone(s, 0.22, 0.42, 0, 0.6, 0, 4));
        return merge(leaves);
      },
      color: hex('#3f9a3f'),
    },
  ],
  juice: [
    { build: (s) => cylinder(s, 0.85, 0.7, 0.8, 0, 0, 0, 12), color: 'tint' },
    { build: (s) => cylinder(s, 0.9, 0.86, 0.08, 0, 0.8, 0, 12), color: hex('#f4f6f8') },
    {
      build: (s) => {
        const m = cylinder(s, 0.08, 0.08, 0.6, 0, 0, 0, 5);
        m.rotation.z = 0.3;
        m.position.set(0.12, 0.62, 0);
        m.bakeCurrentTransformIntoVertices();
        return m;
      },
      color: RED,
    },
    { build: (s) => egg(s, 0.36, 0.1, 0.36, -0.2, 0.84, 0, 4), color: hex('#ffe14d') },
  ],
  melon: [
    { build: (s) => egg(s, 1, 1, 1, 0, 0.5, 0, 8, false), color: 'tint' },
    {
      build: (s) =>
        merge(
          [0, 1, 2, 3].map((i) => {
            const m = ring(s, 1.01, 0.03, 0, 0.5, 0, true);
            m.rotation.y = (i / 4) * Math.PI;
            m.bakeCurrentTransformIntoVertices();
            return m;
          }),
        ),
      color: shade(0.75),
    },
  ],
  watermelon: [
    { build: (s) => egg(s, 1, 1, 1, 0, 0.5, 0, 8, false), color: 'tint' },
    {
      build: (s) =>
        merge(
          [0, 1, 2, 3, 4, 5].map((i) => {
            const m = ring(s, 1.005, 0.06, 0, 0.5, 0, true);
            m.rotation.y = (i / 6) * Math.PI;
            m.bakeCurrentTransformIntoVertices();
            return m;
          }),
        ),
      color: hex('#174f22'),
    },
  ],
  basket: [
    { build: (s) => cylinder(s, 1, 0.82, 0.55, 0, 0, 0, 14), color: 'tint' },
    { build: (s) => ring(s, 0.98, 0.06, 0, 0.55, 0), color: shade(0.7) },
    { build: (s) => ring(s, 0.9, 0.05, 0, 0.55, 0, true), color: shade(0.7) },
    {
      build: (s) =>
        merge([
          egg(s, 0.36, 0.34, 0.36, -0.2, 0.6, -0.15, 5, false),
          egg(s, 0.34, 0.32, 0.34, 0.2, 0.6, 0.1, 5, false),
          egg(s, 0.32, 0.3, 0.32, 0.05, 0.62, -0.28, 5, false),
        ]),
      color: hex('#e8402e'),
    },
    {
      build: (s) =>
        merge([
          egg(s, 0.34, 0.32, 0.34, -0.15, 0.6, 0.22, 5, false),
          egg(s, 0.3, 0.3, 0.3, 0.28, 0.6, -0.22, 5, false),
        ]),
      color: hex('#ff9a1f'),
    },
  ],

  // Farm
  corn: [
    { build: (s) => cylinder(s, 0.18, 0.24, 1, 0, 0, 0, 5), color: STEM },
    {
      build: (s) =>
        merge([
          egg(s, 0.9, 0.06, 0.2, 0.3, 0.45, 0, 3),
          egg(s, 0.9, 0.06, 0.2, -0.3, 0.6, 0.05, 3),
          egg(s, 0.2, 0.06, 0.9, 0, 0.75, 0.25, 3),
        ]),
      color: LEAF,
    },
    { build: (s) => egg(s, 0.38, 0.32, 0.38, 0.18, 0.62, 0, 4), color: 'tint' },
  ],
  chicken: [
    { build: (s) => egg(s, 0.85, 0.6, 0.75, -0.05, 0.45, 0, 5), color: 'tint' },
    { build: (s) => egg(s, 0.4, 0.4, 0.36, 0.3, 0.78, 0, 4), color: 'tint' },
    { build: (s) => box(s, 0.2, 0.18, 0.08, 0.3, 0.96, 0), color: RED },
    { build: (s) => cone(s, 0.14, 0.18, 0.52, 0.72, 0, 4), color: hex('#ffb020') },
    {
      build: (s) =>
        merge([
          cylinder(s, 0.05, 0.05, 0.2, 0, 0, 0.15, 4),
          cylinder(s, 0.05, 0.05, 0.2, 0, 0, -0.15, 4),
        ]),
      color: hex('#ffb020'),
    },
  ],
  pumpkin: [
    {
      build: (s) =>
        merge(
          [0, 1, 2, 3, 4, 5].map((i) => {
            const a = (i / 6) * Math.PI * 2;
            return egg(s, 0.5, 0.9, 0.5, Math.cos(a) * 0.25, 0.45, Math.sin(a) * 0.25, 5, false);
          }),
        ),
      color: 'tint',
    },
    { build: (s) => cylinder(s, 0.1, 0.14, 0.3, 0, 0.85, 0, 5), color: STEM },
  ],
  sheep: beast(
    0.55,
    0.62,
    0.32,
    0.36,
    [{ build: (s) => egg(s, 0.9, 0.65, 1, -0.06, 0.6, 0, 3), color: 'tint' }],
    BLACK,
  ).map((p, i) => (i === 1 ? { ...p, color: BLACK } : p)),
  pig: beast(0.5, 0.55, 0.36, 0.3, [
    { build: (s) => lying(s, 0.18, 0.08, 0.6, 0.52, 0, 8), color: hex('#e07a8a') },
    {
      build: (s) =>
        merge([cone(s, 0.12, 0.14, 0.4, 0.72, 0.12, 4), cone(s, 0.12, 0.14, 0.4, 0.72, -0.12, 4)]),
      color: 'tint',
    },
  ]),
  haybale: [
    { build: (s) => lyingZ(s, 1, 1, 0, 0.5, 0, 12), color: 'tint' },
    {
      build: (s) =>
        merge([lyingZ(s, 1.01, 0.05, 0, 0.5, 0.25, 12), lyingZ(s, 1.01, 0.05, 0, 0.5, -0.25, 12)]),
      color: shade(0.75),
    },
  ],
  fence: [
    {
      build: (s) =>
        merge([
          box(s, 0.06, 1, 0.6, -0.46),
          box(s, 0.06, 1, 0.6, 0, 0),
          box(s, 0.06, 1, 0.6, 0.46),
          box(s, 1, 0.12, 0.4, 0, 0.32),
          box(s, 1, 0.12, 0.4, 0, 0.72),
        ]),
      color: 'tint',
    },
  ],
  scarecrow: [
    {
      build: (s) =>
        merge([cylinder(s, 0.06, 0.06, 0.65, 0, 0, 0, 4), box(s, 0.06, 0.06, 0.9, 0, 0.62)]),
      color: BROWN,
    },
    { build: (s) => box(s, 0.3, 0.32, 0.5, 0, 0.4), color: 'tint' },
    { build: (s) => egg(s, 0.28, 0.24, 0.28, 0, 0.82, 0, 4), color: hex('#f0d9a0') },
    {
      build: (s) =>
        merge([
          cylinder(s, 0.5, 0.5, 0.03, 0, 0.9, 0, 8),
          cylinder(s, 0.2, 0.26, 0.12, 0, 0.92, 0, 8),
        ]),
      color: hex('#8a6a3a'),
    },
  ],
  cow: beast(0.6, 0.78, 0.32, 0.45, [
    {
      build: (s) =>
        merge([
          egg(s, 0.3, 0.3, 0.3, 0.05, 0.75, 0.33, 3),
          egg(s, 0.26, 0.28, 0.3, -0.25, 0.7, -0.34, 3),
          egg(s, 0.22, 0.2, 0.2, -0.1, 0.84, 0.05, 3),
        ]),
      color: BLACK,
    },
    { build: (s) => egg(s, 0.18, 0.18, 0.26, 0.58, 0.72, 0, 4), color: PINK },
    {
      build: (s) =>
        merge([
          cone(s, 0.06, 0.12, 0.42, 0.92, 0.12, 4),
          cone(s, 0.06, 0.12, 0.42, 0.92, -0.12, 4),
        ]),
      color: CREAM,
    },
  ]),
  tractor: [
    {
      build: (s) => merge([box(s, 0.55, 0.35, 0.6, 0.18, 0.25), box(s, 0.4, 0.2, 0.7, -0.25, 0.3)]),
      color: 'tint',
    },
    { build: (s) => box(s, 0.32, 0.38, 0.55, -0.22, 0.5), color: GLASS },
    { build: (s) => box(s, 0.36, 0.04, 0.6, -0.22, 0.88), color: 'tint' },
    {
      build: (s) =>
        merge([
          lyingZ(s, 0.62, 0.16, -0.25, 0.31, 0.44, 12),
          lyingZ(s, 0.62, 0.16, -0.25, 0.31, -0.44, 12),
          lyingZ(s, 0.36, 0.12, 0.32, 0.18, 0.38, 10),
          lyingZ(s, 0.36, 0.12, 0.32, 0.18, -0.38, 10),
        ]),
      color: TYRE,
    },
    { build: (s) => cylinder(s, 0.06, 0.08, 0.3, 0.35, 0.6, 0.1, 5), color: hex('#3a3a3a') },
  ],
  barn: [
    { build: (s) => box(s, 1, 0.58, 1), color: 'tint' },
    { build: (s) => gable(s, 1.06, 0.42, 1.08, 0.58), color: hex('#5a2620') },
    {
      build: (s) => merge([box(s, 0.05, 0.42, 0.4, 0.5, 0), box(s, 0.03, 0.03, 0.4, 0.52, 0.2)]),
      color: WHITE,
    },
    { build: (s) => box(s, 0.03, 0.16, 0.16, 0.5, 0.7), color: hex('#3a2616') },
  ],
  silo: [
    { build: (s) => cylinder(s, 0.92, 0.92, 0.82, 0, 0, 0, 14), color: 'tint' },
    {
      build: (s) => merge([ring(s, 0.93, 0.02, 0, 0.25), ring(s, 0.93, 0.02, 0, 0.55)]),
      color: shade(0.75),
    },
    { build: (s) => egg(s, 0.92, 0.36, 0.92, 0, 0.82, 0, 8, false), color: hex('#9aa2ab') },
  ],
  windmill: [
    { build: (s) => cylinder(s, 0.42, 0.7, 0.72, 0, 0, 0, 8), color: 'tint' },
    { build: (s) => cone(s, 0.55, 0.16, 0, 0.72, 0, 8), color: hex('#b5533c') },
    { build: (s) => box(s, 0.05, 0.16, 0.12, 0.35, 0), color: hex('#5a3b28') },
    {
      build: (s) => {
        const blades: Mesh[] = [];
        for (let i = 0; i < 4; i++) {
          const b = box(s, 0.03, 0.42, 0.11, 0, 0, 0);
          b.rotation.x = (i / 4) * Math.PI * 2 + 0.4;
          b.position.set(0.3, 0.68, 0);
          b.bakeCurrentTransformIntoVertices();
          blades.push(b);
        }
        blades.push(lying(s, 0.08, 0.12, 0.26, 0.68, 0, 6));
        return merge(blades);
      },
      color: hex('#e8dcc4'),
    },
  ],

  // Candy land
  candy: [
    { build: (s) => egg(s, 0.45, 1, 0.9, 0, 0.5, 0, 6, false), color: 'tint' },
    {
      build: (s) => {
        const a = cone(s, 0.8, 0.3, 0, 0, 0, 6);
        a.rotation.z = -Math.PI / 2;
        a.position.set(-0.5, 0.5, 0);
        a.bakeCurrentTransformIntoVertices();
        const b = cone(s, 0.8, 0.3, 0, 0, 0, 6);
        b.rotation.z = Math.PI / 2;
        b.position.set(0.5, 0.5, 0);
        b.bakeCurrentTransformIntoVertices();
        return merge([a, b]);
      },
      color: shade(1.15),
    },
  ],
  gumdrop: [
    {
      build: (s) =>
        merge([
          cylinder(s, 0.7, 1, 0.55, 0, 0, 0, 10),
          egg(s, 0.7, 0.7, 0.7, 0, 0.55, 0, 6, false),
        ]),
      color: 'tint',
    },
    { build: (s) => egg(s, 0.2, 0.2, 0.2, 0.15, 0.82, 0.12, 3), color: WHITE },
  ],
  gumball: [
    { build: (s) => egg(s, 1, 1, 1, 0, 0.5, 0, 8, false), color: 'tint' },
    { build: (s) => egg(s, 0.22, 0.22, 0.22, 0.2, 0.82, 0.18, 4, false), color: WHITE },
  ],
  gummy: [
    { build: (s) => egg(s, 0.62, 0.55, 0.8, 0, 0.32, 0, 5, false), color: 'tint' },
    { build: (s) => egg(s, 0.5, 0.4, 0.55, 0.05, 0.72, 0, 5, false), color: 'tint' },
    {
      build: (s) =>
        merge([
          egg(s, 0.16, 0.16, 0.16, 0.05, 0.92, 0.2, 3),
          egg(s, 0.16, 0.16, 0.16, 0.05, 0.92, -0.2, 3),
          egg(s, 0.2, 0.3, 0.2, 0.15, 0.4, 0.38, 3),
          egg(s, 0.2, 0.3, 0.2, 0.15, 0.4, -0.38, 3),
        ]),
      color: 'tint',
    },
    {
      build: (s) =>
        merge([
          egg(s, 0.06, 0.06, 0.06, 0.3, 0.78, 0.1, 2),
          egg(s, 0.06, 0.06, 0.06, 0.3, 0.78, -0.1, 2),
        ]),
      color: BLACK,
    },
  ],
  lollipop: [
    { build: (s) => cylinder(s, 0.08, 0.08, 0.6, 0, 0, 0, 5), color: WHITE },
    { build: (s) => lying(s, 0.75, 0.14, 0, 0.62, 0, 18), color: 'tint' },
    {
      build: (s) =>
        merge(
          [0.5, 0.24].map((d) => {
            const m = ring(s, d, 0.06);
            m.rotation.z = Math.PI / 2;
            m.position.set(0.08, 0.62, 0);
            m.bakeCurrentTransformIntoVertices();
            return m;
          }),
        ),
      color: WHITE,
    },
  ],
  cupcake: [
    { build: (s) => cylinder(s, 0.95, 0.72, 0.45, 0, 0, 0, 12), color: 'tint' },
    {
      build: (s) =>
        merge([
          egg(s, 1, 0.4, 1, 0, 0.5, 0, 8, false),
          egg(s, 0.65, 0.35, 0.65, 0, 0.7, 0, 7, false),
        ]),
      color: CREAM,
    },
    { build: (s) => egg(s, 0.26, 0.26, 0.26, 0, 0.92, 0, 5, false), color: RED },
    {
      build: (s) => {
        const dots: Mesh[] = [];
        for (let i = 0; i < 7; i++) {
          const a = (i / 7) * Math.PI * 2;
          dots.push(box(s, 0.12, 0.04, 0.04, Math.cos(a) * 0.3, 0.68, Math.sin(a) * 0.3));
        }
        return merge(dots);
      },
      color: (o) => SPRINKLES[o.id % SPRINKLES.length]!,
    },
  ],
  icecream: [
    { build: (s) => cylinder(s, 0.62, 0.06, 0.55, 0, 0, 0, 10), color: hex('#e0a35a') },
    { build: (s) => egg(s, 0.78, 0.36, 0.78, 0, 0.62, 0, 7, false), color: 'tint' },
    { build: (s) => egg(s, 0.68, 0.32, 0.68, 0, 0.84, 0, 7, false), color: hex('#ff8ac0') },
    { build: (s) => egg(s, 0.2, 0.1, 0.2, 0, 1.0, 0, 4), color: RED },
  ],
  candycane: [
    {
      build: (s) =>
        merge([cylinder(s, 0.3, 0.3, 0.8, 0.12, 0, 0, 8), ring(s, 0.55, 0.3, -0.1, 0.82, 0, true)]),
      color: 'tint',
    },
    {
      build: (s) =>
        merge([0.1, 0.3, 0.5, 0.7].map((y) => cylinder(s, 0.32, 0.32, 0.08, 0.12, y, 0, 8))),
      color: RED,
    },
  ],
  donut: [
    { build: (s) => ring(s, 0.62, 0.36, 0, 0.4, 0), color: hex('#e0a35a') },
    { build: (s) => ring(s, 0.62, 0.3, 0, 0.58, 0), color: 'tint' },
    {
      build: (s) => {
        const dots: Mesh[] = [];
        for (let i = 0; i < 9; i++) {
          const a = (i / 9) * Math.PI * 2;
          dots.push(box(s, 0.1, 0.05, 0.04, Math.cos(a) * 0.36, 0.78, Math.sin(a) * 0.36));
        }
        return merge(dots);
      },
      color: (o) => SPRINKLES[o.id % SPRINKLES.length]!,
    },
  ],
  chocolate: [
    { build: (s) => box(s, 1, 0.55, 1), color: 'tint' },
    {
      build: (s) => {
        const squares: Mesh[] = [];
        for (let i = 0; i < 4; i++)
          for (let j = 0; j < 2; j++)
            squares.push(box(s, 0.21, 0.45, 0.42, -0.36 + i * 0.24, 0.55, -0.22 + j * 0.44));
        return merge(squares);
      },
      color: shade(1.2),
    },
    { build: (s) => box(s, 0.3, 0.6, 1.02, 0.36, 0), color: hex('#d93b5a') },
  ],
  cake: [
    {
      build: (s) =>
        merge([cylinder(s, 1, 1, 0.42, 0, 0, 0, 18), cylinder(s, 0.7, 0.7, 0.34, 0, 0.42, 0, 16)]),
      color: 'tint',
    },
    {
      build: (s) => merge([ring(s, 0.98, 0.08, 0, 0.42), ring(s, 0.68, 0.08, 0, 0.76)]),
      color: CREAM,
    },
    {
      build: (s) =>
        merge(
          [0, 1, 2, 3, 4].map((i) => {
            const a = (i / 5) * Math.PI * 2;
            return egg(s, 0.12, 0.12, 0.12, Math.cos(a) * 0.24, 0.82, Math.sin(a) * 0.24, 4, false);
          }),
        ),
      color: RED,
    },
    { build: (s) => merge([cylinder(s, 0.04, 0.04, 0.2, 0, 0.76, 0, 5)]), color: hex('#7fd4ff') },
    { build: (s) => egg(s, 0.06, 0.1, 0.06, 0, 1.0, 0, 3), color: GOLD, material: 'glow' },
  ],
  gingerhouse: [
    { build: (s) => box(s, 1, 0.55, 0.9), color: 'tint' },
    { build: (s) => gable(s, 1.1, 0.42, 1.06, 0.55), color: CREAM },
    { build: (s) => box(s, 0.04, 0.32, 0.22, 0.5, 0), color: hex('#ff5fa2') },
    {
      build: (s) =>
        merge([
          box(s, 0.04, 0.16, 0.16, 0.5, 0.32, 0.28),
          box(s, 0.04, 0.16, 0.16, 0.5, 0.32, -0.28),
        ]),
      color: hex('#7fd4ff'),
    },
    {
      build: (s) => {
        const dots: Mesh[] = [];
        for (let i = 0; i < 6; i++)
          dots.push(egg(s, 0.1, 0.1, 0.1, -0.4 + i * 0.16, 0.86, 0.2 - (i % 2) * 0.4, 3, false));
        return merge(dots);
      },
      color: (o) => SPRINKLES[o.id % SPRINKLES.length]!,
    },
  ],
  candytower: [
    {
      build: (s) =>
        merge([
          cylinder(s, 1, 1, 0.3, 0, 0, 0, 16),
          cylinder(s, 0.74, 0.74, 0.26, 0, 0.3, 0, 16),
          cylinder(s, 0.5, 0.5, 0.22, 0, 0.56, 0, 16),
        ]),
      color: 'tint',
    },
    {
      build: (s) =>
        merge([
          ring(s, 0.98, 0.07, 0, 0.3),
          ring(s, 0.72, 0.07, 0, 0.56),
          ring(s, 0.48, 0.06, 0, 0.78),
        ]),
      color: CREAM,
    },
    { build: (s) => egg(s, 0.44, 0.24, 0.44, 0, 0.82, 0, 8, false), color: hex('#ff8ac0') },
    { build: (s) => egg(s, 0.14, 0.14, 0.14, 0, 0.96, 0, 5, false), color: RED },
    {
      build: (s) =>
        merge(
          [0, 1, 2, 3].map((i) => {
            const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
            return merge([
              cylinder(s, 0.1, 0.1, 0.5, Math.cos(a) * 0.42, 0, Math.sin(a) * 0.42, 8),
              cone(s, 0.16, 0.14, Math.cos(a) * 0.42, 0.5, Math.sin(a) * 0.42, 8),
            ]);
          }),
        ),
      color: hex('#c8b8ff'),
    },
  ],
};

const SAND_PARTS: Partial<Record<ObjectKind, PartSpec[]>> = {
  scorpion: [
    { build: (s) => egg(s, 0.6, 0.6, 0.62, -0.02, 0.3, 0, 5), color: 'tint' },
    {
      build: (s) =>
        merge([
          egg(s, 0.22, 0.3, 0.2, -0.32, 0.45, 0, 3),
          egg(s, 0.2, 0.3, 0.18, -0.42, 0.72, 0, 3),
          egg(s, 0.18, 0.26, 0.16, -0.34, 0.95, 0, 3),
          cone(s, 0.12, 0.2, -0.2, 0.92, 0, 4),
        ]),
      color: 'tint',
    },
    {
      build: (s) =>
        merge([
          egg(s, 0.28, 0.3, 0.2, 0.42, 0.3, 0.3, 3),
          egg(s, 0.28, 0.3, 0.2, 0.42, 0.3, -0.3, 3),
          box(s, 0.5, 0.08, 1, 0, 0.05),
        ]),
      color: shade(0.75),
    },
  ],
  lizard: [
    { build: (s) => egg(s, 0.55, 0.8, 0.7, 0.05, 0.4, 0, 5), color: 'tint' },
    { build: (s) => egg(s, 0.25, 0.6, 0.45, 0.38, 0.45, 0, 4), color: 'tint' },
    {
      build: (s) => {
        const m = cone(s, 0.4, 0.5, 0, 0, 0, 5);
        m.rotation.z = Math.PI / 2;
        m.position.set(-0.22, 0.35, 0);
        m.bakeCurrentTransformIntoVertices();
        return m;
      },
      color: 'tint',
    },
    {
      build: (s) => merge([box(s, 0.08, 0.2, 1, 0.15, 0), box(s, 0.08, 0.2, 1, -0.1, 0)]),
      color: shade(0.7),
    },
  ],
  skull: [
    { build: (s) => egg(s, 0.75, 0.8, 0.7, -0.05, 0.42, 0, 5), color: 'tint' },
    { build: (s) => egg(s, 0.45, 0.45, 0.45, 0.25, 0.28, 0, 4), color: 'tint' },
    { build: (s) => lyingZ(s, 0.14, 1, -0.1, 0.65, 0, 6), color: hex('#e3d6b8') },
    {
      build: (s) =>
        merge([
          egg(s, 0.12, 0.16, 0.14, 0.26, 0.55, 0.15, 3),
          egg(s, 0.12, 0.16, 0.14, 0.26, 0.55, -0.15, 3),
        ]),
      color: BLACK,
    },
  ],
  pot: [
    {
      build: (s) =>
        merge([
          egg(s, 1, 0.75, 1, 0, 0.38, 0, 8, false),
          cylinder(s, 0.45, 0.5, 0.3, 0, 0.68, 0, 10),
        ]),
      color: 'tint',
    },
    { build: (s) => ring(s, 0.5, 0.08, 0, 0.98, 0), color: shade(0.75) },
    { build: (s) => ring(s, 0.98, 0.05, 0, 0.42, 0), color: hex('#3a2a20') },
  ],
  tumbleweed: [
    { build: (s) => egg(s, 1, 1, 1, 0, 0.5, 0, 4), color: 'tint' },
    { build: (s) => egg(s, 0.85, 0.85, 0.85, 0.05, 0.55, 0.05, 3), color: shade(0.7) },
  ],
  cactus: [
    {
      build: (s) =>
        merge([
          cylinder(s, 0.32, 0.36, 0.86, 0, 0, 0, 8),
          egg(s, 0.32, 0.2, 0.32, 0, 0.86, 0, 6, false),
          box(s, 0.24, 0.14, 0.16, -0.22, 0.38),
          cylinder(s, 0.18, 0.18, 0.3, -0.33, 0.38, 0, 6),
          egg(s, 0.18, 0.12, 0.18, -0.33, 0.68, 0, 4, false),
          box(s, 0.24, 0.14, 0.16, 0.22, 0.52),
          cylinder(s, 0.18, 0.18, 0.24, 0.33, 0.52, 0, 6),
          egg(s, 0.18, 0.12, 0.18, 0.33, 0.76, 0, 4, false),
        ]),
      color: 'tint',
    },
    { build: (s) => egg(s, 0.18, 0.1, 0.18, 0, 0.96, 0, 4), color: hex('#ff6fa8') },
  ],
  well: [
    { build: (s) => cylinder(s, 1, 1, 0.45, 0, 0, 0, 12), color: 'tint' },
    { build: (s) => cylinder(s, 0.78, 0.78, 0.02, 0, 0.44, 0, 12), color: hex('#3d8fd9') },
    {
      build: (s) =>
        merge([box(s, 0.08, 0.5, 0.08, 0, 0.45, 0.42), box(s, 0.08, 0.5, 0.08, 0, 0.45, -0.42)]),
      color: BROWN,
    },
    { build: (s) => gable(s, 0.5, 0.18, 1.05, 0.92), color: hex('#b5533c') },
  ],
  camel: beast(
    0.62,
    0.95,
    0.24,
    0.52,
    [
      {
        build: (s) =>
          merge([
            egg(s, 0.3, 0.36, 0.42, -0.2, 0.9, 0, 4, false),
            egg(s, 0.28, 0.32, 0.38, 0.1, 0.88, 0, 4, false),
          ]),
        color: 'tint',
      },
      { build: (s) => box(s, 0.12, 0.36, 0.18, 0.36, 0.6), color: 'tint' },
    ],
    shade(0.8),
  ),
  jeep: [
    { build: (s) => box(s, 1, 0.42, 0.9, 0, 0.18), color: 'tint' },
    { build: (s) => box(s, 0.06, 0.3, 0.86, 0.12, 0.6), color: GLASS },
    {
      build: (s) =>
        merge([
          box(s, 0.05, 0.36, 0.05, -0.4, 0.6, 0.4),
          box(s, 0.05, 0.36, 0.05, -0.4, 0.6, -0.4),
          box(s, 0.05, 0.05, 0.85, -0.4, 0.94),
        ]),
      color: hex('#2c2f36'),
    },
    { build: (s) => wheels(s, 0.18), color: TYRE },
    { build: (s) => lying(s, 0.3, 0.1, -0.52, 0.42, 0, 10), color: TYRE },
  ],
  obelisk: [
    {
      build: (s) => {
        const m = cylinder(s, 0.55, 0.95, 0.88, 0, 0, 0, 4);
        m.rotation.y = Math.PI / 4;
        m.bakeCurrentTransformIntoVertices();
        m.convertToFlatShadedMesh();
        return m;
      },
      color: 'tint',
    },
    {
      build: (s) => {
        const m = cone(s, 0.55, 0.12, 0, 0.88, 0, 4);
        m.rotation.y = Math.PI / 4;
        m.bakeCurrentTransformIntoVertices();
        return m;
      },
      color: GOLD,
      material: 'glow',
    },
  ],
  sphinx: [
    {
      build: (s) =>
        merge([
          box(s, 0.75, 0.42, 0.62, -0.12, 0),
          box(s, 0.35, 0.16, 0.22, 0.3, 0, 0.2),
          box(s, 0.35, 0.16, 0.22, 0.3, 0, -0.2),
        ]),
      color: 'tint',
    },
    { build: (s) => box(s, 0.24, 0.42, 0.34, 0.2, 0.42), color: 'tint' },
    {
      build: (s) =>
        merge([box(s, 0.28, 0.36, 0.5, 0.17, 0.45), cone(s, 0.36, 0.2, 0.17, 0.8, 0, 4)]),
      color: hex('#3d6fd9'),
    },
    {
      build: (s) =>
        merge([box(s, 0.29, 0.04, 0.51, 0.17, 0.55), box(s, 0.29, 0.04, 0.51, 0.17, 0.68)]),
      color: GOLD,
    },
  ],
  mesa: [
    {
      build: (s) =>
        merge([
          cylinder(s, 0.86, 1, 0.55, 0, 0, 0, 7),
          cylinder(s, 0.66, 0.82, 0.45, 0, 0.55, 0, 7),
        ]),
      color: 'tint',
    },
    {
      build: (s) =>
        merge([
          cylinder(s, 0.93, 0.95, 0.06, 0, 0.25, 0, 7),
          cylinder(s, 0.75, 0.77, 0.06, 0, 0.75, 0, 7),
        ]),
      color: hex('#e8a070'),
    },
  ],
  pyramid: [
    {
      build: (s) => {
        const m = cone(s, 1.4, 1, 0, 0, 0, 4);
        m.rotation.y = Math.PI / 4;
        m.bakeCurrentTransformIntoVertices();
        m.convertToFlatShadedMesh();
        return m;
      },
      color: 'tint',
    },
    {
      build: (s) => {
        const m = cone(s, 0.17, 0.12, 0, 0.88, 0, 4);
        m.rotation.y = Math.PI / 4;
        m.bakeCurrentTransformIntoVertices();
        return m;
      },
      color: GOLD,
      material: 'glow',
    },
    { build: (s) => box(s, 0.04, 0.16, 0.12, 0.47, 0), color: hex('#3a2a20') },
  ],
};

const SNOW = hex('#ffffff');
const ORANGE = hex('#ff8a1f');

const SNOW_PARTS: Partial<Record<ObjectKind, PartSpec[]>> = {
  snowball: [{ build: (s) => egg(s, 1, 1, 1, 0, 0.5, 0, 5, false), color: 'tint' }],
  gift: [
    { build: (s) => box(s, 1, 0.8, 1), color: 'tint' },
    {
      build: (s) => merge([box(s, 0.2, 0.82, 1.02, 0, 0), box(s, 1.02, 0.82, 0.2, 0, 0)]),
      color: GOLD,
    },
    {
      build: (s) =>
        merge([egg(s, 0.4, 0.3, 0.25, -0.15, 0.9, 0, 3), egg(s, 0.4, 0.3, 0.25, 0.15, 0.9, 0, 3)]),
      color: GOLD,
    },
  ],
  penguin: [
    { build: (s) => egg(s, 0.8, 0.8, 0.8, 0, 0.42, 0, 6, false), color: 'tint' },
    { build: (s) => egg(s, 0.4, 0.62, 0.6, 0.22, 0.4, 0, 6, false), color: SNOW },
    { build: (s) => egg(s, 0.55, 0.42, 0.55, 0.04, 0.84, 0, 6, false), color: 'tint' },
    { build: (s) => cone(s, 0.16, 0.22, 0.3, 0.78, 0, 4), color: ORANGE },
    {
      build: (s) =>
        merge([box(s, 0.3, 0.06, 0.18, 0.12, 0, 0.18), box(s, 0.3, 0.06, 0.18, 0.12, 0, -0.18)]),
      color: ORANGE,
    },
  ],
  seal: [
    { build: (s) => egg(s, 0.9, 0.7, 0.85, -0.05, 0.35, 0, 6, false), color: 'tint' },
    { build: (s) => egg(s, 0.32, 0.55, 0.6, 0.38, 0.6, 0, 5, false), color: 'tint' },
    { build: (s) => box(s, 0.14, 0.08, 1, -0.48, 0.05), color: shade(0.75) },
    {
      build: (s) =>
        merge([
          egg(s, 0.06, 0.1, 0.1, 0.5, 0.72, 0.16, 2),
          egg(s, 0.06, 0.1, 0.1, 0.5, 0.72, -0.16, 2),
        ]),
      color: BLACK,
    },
  ],
  snowman: [
    {
      build: (s) =>
        merge([
          egg(s, 1, 0.5, 1, 0, 0.24, 0, 7, false),
          egg(s, 0.72, 0.36, 0.72, 0, 0.6, 0, 7, false),
          egg(s, 0.52, 0.26, 0.52, 0, 0.84, 0, 7, false),
        ]),
      color: 'tint',
    },
    {
      build: (s) =>
        merge([
          cylinder(s, 0.42, 0.42, 0.02, 0, 0.94, 0, 10),
          cylinder(s, 0.26, 0.28, 0.14, 0, 0.94, 0, 10),
        ]),
      color: BLACK,
    },
    {
      build: (s) => {
        const m = cone(s, 0.1, 0.3, 0, 0, 0, 5);
        m.rotation.z = -Math.PI / 2;
        m.position.set(0.24, 0.84, 0);
        m.bakeCurrentTransformIntoVertices();
        return m;
      },
      color: ORANGE,
    },
    { build: (s) => ring(s, 0.56, 0.1, 0, 0.72, 0), color: RED },
    {
      build: (s) =>
        merge([
          egg(s, 0.07, 0.05, 0.07, 0.36, 0.55, 0, 2),
          egg(s, 0.07, 0.05, 0.07, 0.35, 0.62, 0, 2),
          egg(s, 0.07, 0.06, 0.07, 0.22, 0.88, 0.1, 2),
          egg(s, 0.07, 0.06, 0.07, 0.22, 0.88, -0.1, 2),
        ]),
      color: BLACK,
    },
  ],
  sled: [
    { build: (s) => box(s, 0.85, 0.3, 0.8, -0.05, 0.35), color: 'tint' },
    {
      build: (s) =>
        merge([
          box(s, 1, 0.1, 0.08, 0, 0, 0.36),
          box(s, 1, 0.1, 0.08, 0, 0, -0.36),
          box(s, 0.08, 0.3, 0.08, 0.3, 0.05, 0.36),
          box(s, 0.08, 0.3, 0.08, 0.3, 0.05, -0.36),
          box(s, 0.08, 0.3, 0.08, -0.3, 0.05, 0.36),
          box(s, 0.08, 0.3, 0.08, -0.3, 0.05, -0.36),
        ]),
      color: hex('#5a3b28'),
    },
  ],
  snowmobile: [
    {
      build: (s) =>
        merge([box(s, 0.75, 0.45, 0.7, -0.05, 0.25), cone(s, 0.7, 0.3, 0.35, 0.25, 0, 3)]),
      color: 'tint',
    },
    { build: (s) => box(s, 0.06, 0.35, 0.6, 0.2, 0.68), color: GLASS },
    { build: (s) => box(s, 0.45, 0.15, 0.55, -0.2, 0.68), color: BLACK },
    {
      build: (s) =>
        merge([
          box(s, 1, 0.08, 0.14, 0, 0, 0.36),
          box(s, 1, 0.08, 0.14, 0, 0, -0.36),
          box(s, 0.6, 0.2, 0.6, -0.15, 0),
        ]),
      color: hex('#2c2f36'),
    },
  ],
  fir: [
    { build: (s) => cylinder(s, 0.1, 0.14, 0.24, 0, 0, 0, 6), color: BROWN },
    {
      build: (s) =>
        merge([
          cone(s, 1, 0.45, 0, 0.18, 0, 7),
          cone(s, 0.8, 0.4, 0, 0.42, 0, 7),
          cone(s, 0.55, 0.36, 0, 0.64, 0, 7),
        ]),
      color: 'tint',
    },
    {
      build: (s) =>
        merge([
          cone(s, 0.62, 0.2, 0, 0.44, 0, 7),
          cone(s, 0.46, 0.18, 0, 0.66, 0, 7),
          cone(s, 0.34, 0.22, 0, 0.8, 0, 7),
        ]),
      color: SNOW,
    },
  ],
  reindeer: beast(0.6, 0.86, 0.3, 0.5, [
    {
      build: (s) =>
        merge([
          cylinder(s, 0.03, 0.04, 0.3, 0.38, 0.98, 0.1, 4),
          cylinder(s, 0.03, 0.04, 0.3, 0.38, 0.98, -0.1, 4),
          box(s, 0.03, 0.03, 0.26, 0.38, 1.18, 0.18),
          box(s, 0.03, 0.03, 0.26, 0.38, 1.18, -0.18),
          box(s, 0.2, 0.03, 0.03, 0.3, 1.1, 0.22),
          box(s, 0.2, 0.03, 0.03, 0.3, 1.1, -0.22),
        ]),
      color: hex('#e3c9a0'),
    },
    { build: (s) => egg(s, 0.1, 0.1, 0.1, 0.56, 0.84, 0, 3), color: RED, material: 'glow' },
    { build: (s) => egg(s, 0.5, 0.2, 0.9, -0.05, 0.86, 0, 4), color: SNOW },
  ]),
  polarbear: beast(
    0.5,
    0.68,
    0.42,
    0.32,
    [
      {
        build: (s) =>
          merge([
            egg(s, 0.12, 0.12, 0.12, 0.38, 0.9, 0.14, 3),
            egg(s, 0.12, 0.12, 0.12, 0.38, 0.9, -0.14, 3),
          ]),
        color: 'tint',
      },
      { build: (s) => egg(s, 0.08, 0.08, 0.08, 0.62, 0.66, 0, 3), color: BLACK },
    ],
    shade(0.9),
  ),
  igloo: [
    { build: (s) => egg(s, 1, 2, 1, 0, 0, 0, 10, false), color: 'tint' },
    {
      build: (s) => merge([ring(s, 0.94, 0.04, 0, 0.35), ring(s, 0.72, 0.04, 0, 0.7)]),
      color: hex('#c8dcef'),
    },
    {
      build: (s) => merge([lying(s, 0.5, 0.32, 0.5, 0.2, 0, 10), box(s, 0.32, 0.25, 0.5, 0.5, 0)]),
      color: 'tint',
    },
    { build: (s) => lying(s, 0.34, 0.02, 0.67, 0.18, 0, 10), color: hex('#1f2a36') },
  ],
  chalet: [
    { build: (s) => box(s, 1, 0.58, 0.9), color: 'tint' },
    { build: (s) => gable(s, 1.12, 0.45, 1.08, 0.58), color: SNOW },
    { build: (s) => box(s, 0.14, 0.32, 0.14, -0.25, 0.8, 0.22), color: hex('#7a7f87') },
    { build: (s) => box(s, 0.2, 0.34, 0.04, 0, 0, 0.46), color: hex('#3a2616') },
    {
      build: (s) =>
        merge([
          box(s, 0.18, 0.16, 0.03, -0.3, 0.28, 0.46),
          box(s, 0.18, 0.16, 0.03, 0.3, 0.28, 0.46),
        ]),
      color: hex('#ffd98a'),
      material: 'glow',
    },
  ],
  iceberg: [
    {
      build: (s) =>
        merge([
          egg(s, 1, 0.9, 0.95, 0, 0.2, 0, 3),
          egg(s, 0.6, 1.3, 0.55, 0.15, 0.4, 0.1, 3),
          egg(s, 0.45, 1, 0.45, -0.2, 0.45, -0.15, 3),
        ]),
      color: 'tint',
    },
    { build: (s) => egg(s, 0.4, 0.5, 0.4, 0.15, 0.85, 0.1, 3), color: SNOW },
  ],
};

const STEEL = hex('#9aa2ab');
const PANEL = hex('#2f5fb8');

const SPACE_PARTS: Partial<Record<ObjectKind, PartSpec[]>> = {
  crystal: [
    {
      build: (s) => {
        const a = cone(s, 0.45, 1, 0, 0, 0, 5);
        const b = cone(s, 0.3, 0.6, 0, 0, 0, 5);
        b.rotation.z = 0.45;
        b.position.set(0.18, 0, 0.1);
        b.bakeCurrentTransformIntoVertices();
        const c = cone(s, 0.28, 0.55, 0, 0, 0, 5);
        c.rotation.x = -0.5;
        c.position.set(-0.1, 0, -0.15);
        c.bakeCurrentTransformIntoVertices();
        const m = merge([a, b, c]);
        m.convertToFlatShadedMesh();
        return m;
      },
      color: 'tint',
    },
  ],
  alien: [
    { build: (s) => egg(s, 0.55, 0.6, 0.55, 0, 0.3, 0, 6, false), color: 'tint' },
    { build: (s) => egg(s, 0.75, 0.55, 0.8, 0, 0.75, 0, 6, false), color: 'tint' },
    {
      build: (s) =>
        merge([
          egg(s, 0.16, 0.24, 0.2, 0.32, 0.78, 0.18, 4),
          egg(s, 0.16, 0.24, 0.2, 0.32, 0.78, -0.18, 4),
        ]),
      color: BLACK,
    },
    {
      build: (s) =>
        merge([
          cylinder(s, 0.03, 0.03, 0.25, 0, 0.98, 0.15, 4),
          cylinder(s, 0.03, 0.03, 0.25, 0, 0.98, -0.15, 4),
          egg(s, 0.1, 0.1, 0.1, 0, 1.24, 0.15, 3),
          egg(s, 0.1, 0.1, 0.1, 0, 1.24, -0.15, 3),
        ]),
      color: GOLD,
      material: 'glow',
    },
  ],
  astronaut: [
    {
      build: (s) =>
        merge([egg(s, 0.62, 0.55, 0.62, 0, 0.42, 0, 6, false), legs(s, 0.3, 0.12, 0.14, 0.22)]),
      color: 'tint',
    },
    { build: (s) => egg(s, 0.58, 0.48, 0.58, 0, 0.84, 0, 6, false), color: 'tint' },
    { build: (s) => egg(s, 0.2, 0.3, 0.42, 0.22, 0.84, 0, 5, false), color: hex('#ffb020') },
    { build: (s) => box(s, 0.22, 0.4, 0.45, -0.36, 0.32), color: STEEL },
  ],
  meteor: [
    { build: (s) => egg(s, 1, 1, 1, 0, 0.5, 0, 3), color: 'tint' },
    {
      build: (s) => egg(s, 0.6, 0.6, 0.55, -0.35, 0.5, 0, 4),
      color: hex('#ff8a3d'),
      material: 'glow',
    },
  ],
  rover: [
    { build: (s) => box(s, 0.8, 0.35, 0.7, 0, 0.3), color: 'tint' },
    { build: (s) => box(s, 0.9, 0.04, 0.95, -0.05, 0.66), color: PANEL },
    {
      build: (s) =>
        merge([cylinder(s, 0.05, 0.05, 0.32, 0.3, 0.66, 0, 4), box(s, 0.12, 0.1, 0.2, 0.32, 0.95)]),
      color: STEEL,
    },
    {
      build: (s) =>
        merge(
          [-0.35, 0, 0.35].flatMap((x) => [
            lyingZ(s, 0.32, 0.12, x, 0.16, 0.42, 10),
            lyingZ(s, 0.32, 0.12, x, 0.16, -0.42, 10),
          ]),
        ),
      color: TYRE,
    },
  ],
  satellite: [
    { build: (s) => box(s, 0.3, 0.6, 0.3, 0, 0.2), color: 'tint' },
    {
      build: (s) =>
        merge([box(s, 0.3, 0.04, 0.32, 0, 0.5, 0.35), box(s, 0.3, 0.04, 0.32, 0, 0.5, -0.35)]),
      color: PANEL,
    },
    {
      build: (s) =>
        merge([cylinder(s, 0.05, 0.05, 0.2, 0, 0, 0, 4), egg(s, 0.3, 0.1, 0.3, 0, 0.9, 0, 6)]),
      color: STEEL,
    },
  ],
  ufo: [
    { build: (s) => egg(s, 1, 0.4, 1, 0, 0.45, 0, 10, false), color: 'tint' },
    { build: (s) => egg(s, 0.46, 0.5, 0.46, 0, 0.62, 0, 8, false), color: hex('#7fe8ff') },
    {
      build: (s) =>
        merge(
          [0, 1, 2, 3, 4, 5, 6, 7].map((i) => {
            const a = (i / 8) * Math.PI * 2;
            return egg(s, 0.08, 0.1, 0.08, Math.cos(a) * 0.44, 0.42, Math.sin(a) * 0.44, 3);
          }),
        ),
      color: GOLD,
      material: 'glow',
    },
    {
      build: (s) =>
        merge(
          [0, 1, 2].map((i) => {
            const a = (i / 3) * Math.PI * 2;
            return cylinder(s, 0.04, 0.06, 0.3, Math.cos(a) * 0.28, 0, Math.sin(a) * 0.28, 4);
          }),
        ),
      color: STEEL,
    },
  ],
  dish: [
    {
      build: (s) =>
        merge([cylinder(s, 0.3, 0.4, 0.3, 0, 0, 0, 8), cylinder(s, 0.08, 0.1, 0.4, 0, 0.3, 0, 6)]),
      color: STEEL,
    },
    {
      build: (s) => {
        const m = egg(s, 1, 0.3, 1, 0, 0, 0, 10, false);
        m.rotation.z = 0.6;
        m.position.set(0, 0.72, 0);
        m.bakeCurrentTransformIntoVertices();
        return m;
      },
      color: 'tint',
    },
    { build: (s) => cylinder(s, 0.04, 0.04, 0.35, 0.12, 0.75, 0, 4), color: RED },
  ],
  dome: [
    { build: (s) => cylinder(s, 1, 1, 0.12, 0, 0, 0, 16), color: STEEL },
    { build: (s) => egg(s, 0.94, 1.7, 0.94, 0, 0.1, 0, 12, false), color: 'tint' },
    {
      build: (s) =>
        merge(
          [0, 1, 2, 3].map((i) => {
            const m = ring(s, 0.95, 0.03, 0, 0.1, 0, true);
            m.rotation.y = (i / 4) * Math.PI;
            m.bakeCurrentTransformIntoVertices();
            return m;
          }),
        ),
      color: hex('#e8ecf0'),
    },
    { build: (s) => box(s, 0.25, 0.4, 0.3, 0.5, 0), color: STEEL },
  ],
  rocket: [
    { build: (s) => cylinder(s, 1, 1, 0.04, 0, 0, 0, 12), color: hex('#5a5f6a') },
    { build: (s) => cylinder(s, 0.34, 0.38, 0.72, 0, 0.1, 0, 14), color: 'tint' },
    { build: (s) => cone(s, 0.34, 0.2, 0, 0.82, 0, 14), color: RED },
    {
      build: (s) =>
        merge(
          [0, 1, 2, 3].map((i) => {
            const a = (i / 4) * Math.PI * 2;
            const fin = box(s, 0.03, 0.18, 0.24, 0, 0.1);
            fin.position.set(Math.cos(a) * 0.22, 0, Math.sin(a) * 0.22);
            fin.rotation.y = -a;
            fin.bakeCurrentTransformIntoVertices();
            return fin;
          }),
        ),
      color: RED,
    },
    { build: (s) => lying(s, 0.12, 0.03, 0.18, 0.6, 0, 10), color: hex('#3db5ff') },
    {
      build: (s) => merge([box(s, 0.08, 0.86, 0.08, -0.4, 0), box(s, 0.2, 0.04, 0.04, -0.3, 0.6)]),
      color: hex('#ffb020'),
    },
  ],
  station: [
    { build: (s) => cylinder(s, 0.3, 0.34, 0.7, 0, 0, 0, 12), color: 'tint' },
    { build: (s) => ring(s, 0.82, 0.14, 0, 0.4, 0), color: 'tint' },
    {
      build: (s) => merge([box(s, 0.05, 0.12, 0.82, 0, 0.34), box(s, 0.82, 0.12, 0.05, 0, 0.34)]),
      color: STEEL,
    },
    {
      build: (s) =>
        merge([box(s, 0.3, 0.03, 0.2, 0, 0.72, 0.3), box(s, 0.3, 0.03, 0.2, 0, 0.72, -0.3)]),
      color: PANEL,
    },
    {
      build: (s) => egg(s, 0.16, 0.16, 0.16, 0, 0.82, 0, 4),
      color: hex('#ff4b4b'),
      material: 'glow',
    },
  ],
};

/** Every kind's model: the city's and the themed worlds'. */
export const PARTS = {
  ...CITY_PARTS,
  ...THEME_PARTS,
  ...SAND_PARTS,
  ...SNOW_PARTS,
  ...SPACE_PARTS,
} as Record<ObjectKind, PartSpec[]>;
