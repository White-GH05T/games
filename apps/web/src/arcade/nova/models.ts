/**
 * Procedural 3D models for Nova Strike. Every model is built from simple solids, painted
 * with vertex colours and merged into two meshes: a lit, glossy body and an unlit glow
 * mesh (engines, cockpit lights, nav lights) that the glow layer picks up.
 *
 * Models face +z (forward) with +y up. Enemies are turned to face the player afterwards.
 */

import { Color3, Color4 } from '@babylonjs/core/Maths/math.color';
import { Matrix, Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder';
import { CreateCylinder } from '@babylonjs/core/Meshes/Builders/cylinderBuilder';
import { CreateIcoSphere } from '@babylonjs/core/Meshes/Builders/icoSphereBuilder';
import { CreateSphere } from '@babylonjs/core/Meshes/Builders/sphereBuilder';
import { CreateTorus } from '@babylonjs/core/Meshes/Builders/torusBuilder';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { Scene } from '@babylonjs/core/scene';
import type { EnemyKind, Sector, ShipId } from './content';

export interface Model {
  body: Mesh;
  glow: Mesh | null;
  /** Engine exhausts, for flames: x, y, z and radius. */
  engines: [number, number, number, number][];
}

type Vec = [number, number, number];

/** Collects coloured parts, then merges them into one body and one glow mesh. */
class Kit {
  private readonly body: Mesh[] = [];
  private readonly glow: Mesh[] = [];
  readonly engines: [number, number, number, number][] = [];
  constructor(
    private readonly scene: Scene,
    private readonly name: string,
  ) {}

  private place(mesh: Mesh, color: string, at: Vec, rot: Vec, glow: boolean, mirror = false) {
    mesh.position.set(mirror ? -at[0] : at[0], at[1], at[2]);
    mesh.rotationQuaternion = Quaternion.FromEulerAngles(
      rot[0],
      mirror ? -rot[1] : rot[1],
      mirror ? -rot[2] : rot[2],
    );
    mesh.bakeCurrentTransformIntoVertices();
    paint(mesh, color);
    (glow ? this.glow : this.body).push(mesh);
  }

  /** Adds a part, and a mirror image across x = 0 when `mirror` is set. */
  private add(make: () => Mesh, color: string, at: Vec, rot: Vec, glow: boolean, mirror: boolean) {
    this.place(make(), color, at, rot, glow);
    if (mirror) this.place(flipX(make()), color, at, rot, glow, true);
  }

  ellipsoid(
    size: Vec,
    at: Vec,
    color: string,
    o: { rot?: Vec; mirror?: boolean; glow?: boolean; seg?: number } = {},
  ) {
    this.add(
      () =>
        CreateSphere(
          'p',
          { diameterX: size[0], diameterY: size[1], diameterZ: size[2], segments: o.seg ?? 16 },
          this.scene,
        ),
      color,
      at,
      o.rot ?? [0, 0, 0],
      o.glow ?? false,
      o.mirror ?? false,
    );
  }

  /** A cylinder or cone lying along z (front radius `r1`, back radius `r0`). */
  tube(
    r0: number,
    r1: number,
    length: number,
    at: Vec,
    color: string,
    o: { rot?: Vec; mirror?: boolean; glow?: boolean; tess?: number } = {},
  ) {
    const rot = o.rot ?? [0, 0, 0];
    this.add(
      () => {
        const m = CreateCylinder(
          'p',
          {
            diameterTop: r1 * 2,
            diameterBottom: r0 * 2,
            height: length,
            tessellation: o.tess ?? 16,
          },
          this.scene,
        );
        m.rotation.x = Math.PI / 2;
        m.bakeCurrentTransformIntoVertices();
        return m;
      },
      color,
      at,
      rot,
      o.glow ?? false,
      o.mirror ?? false,
    );
  }

  box(size: Vec, at: Vec, color: string, o: { rot?: Vec; mirror?: boolean; glow?: boolean } = {}) {
    this.add(
      () => CreateBox('p', { width: size[0], height: size[1], depth: size[2] }, this.scene),
      color,
      at,
      o.rot ?? [0, 0, 0],
      o.glow ?? false,
      o.mirror ?? false,
    );
  }

  ring(
    diameter: number,
    thickness: number,
    at: Vec,
    color: string,
    o: { rot?: Vec; glow?: boolean } = {},
  ) {
    this.add(
      () => CreateTorus('p', { diameter, thickness, tessellation: 32 }, this.scene),
      color,
      at,
      o.rot ?? [0, 0, 0],
      o.glow ?? false,
      false,
    );
  }

  ball(
    diameter: number,
    at: Vec,
    color: string,
    o: { mirror?: boolean; glow?: boolean; ico?: boolean } = {},
  ) {
    this.add(
      () =>
        o.ico
          ? CreateIcoSphere('p', { radius: diameter / 2, subdivisions: 1, flat: true }, this.scene)
          : CreateSphere('p', { diameter, segments: 10 }, this.scene),
      color,
      at,
      [0, 0, 0],
      o.glow ?? false,
      o.mirror ?? false,
    );
  }

  /**
   * A flat plate from a convex outline in the x/z plane (wings, fins, armour). The top is
   * slightly smaller than the bottom so edges catch the light like a real airfoil.
   */
  plate(
    outline: [number, number][],
    thickness: number,
    at: Vec,
    color: string,
    o: { rot?: Vec; mirror?: boolean; glow?: boolean } = {},
  ) {
    this.add(
      () => prism(this.scene, outline, thickness),
      color,
      at,
      o.rot ?? [0, 0, 0],
      o.glow ?? false,
      o.mirror ?? false,
    );
  }

  /** An engine pod with a glowing nozzle; registers an exhaust for flames. */
  engine(r: number, length: number, at: Vec, hull: string, glow: string, mirror = false) {
    this.tube(r * 0.95, r * 0.8, length, at, hull, { mirror });
    this.tube(
      r * 0.82,
      r * 0.82,
      length * 0.12,
      [at[0], at[1], at[2] - length / 2 - 0.02],
      '#20232b',
      { mirror },
    );
    this.tube(r * 0.62, r * 0.62, 0.06, [at[0], at[1], at[2] - length / 2 - 0.08], glow, {
      mirror,
      glow: true,
    });
    this.engines.push([at[0], at[1], at[2] - length / 2 - 0.1, r * 0.7]);
    if (mirror) this.engines.push([-at[0], at[1], at[2] - length / 2 - 0.1, r * 0.7]);
  }

  build(faceBack = false): Model {
    const body = merge(this.body, `${this.name}-body`);
    const glow = this.glow.length ? merge(this.glow, `${this.name}-glow`) : null;
    if (faceBack) {
      for (const m of [body, glow]) {
        if (!m) continue;
        m.rotation.y = Math.PI;
        m.bakeCurrentTransformIntoVertices();
      }
      for (const e of this.engines) {
        e[0] = -e[0];
        e[2] = -e[2];
      }
    }
    return { body, glow, engines: this.engines };
  }
}

function paint(mesh: Mesh, color: string) {
  const c = Color3.FromHexString(color);
  const n = mesh.getTotalVertices();
  const data = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) data.set([c.r, c.g, c.b, 1], i * 4);
  mesh.setVerticesData(VertexBuffer.ColorKind, data);
}

/** Mirrors a mesh across x = 0, keeping faces pointing outward. */
function flipX(mesh: Mesh): Mesh {
  // Baking a mirror flips the winding back by itself.
  mesh.bakeTransformIntoVertices(Matrix.Scaling(-1, 1, 1));
  return mesh;
}

function merge(parts: Mesh[], name: string): Mesh {
  const m = parts.length === 1 ? parts[0]! : (Mesh.MergeMeshes(parts, true, true) ?? parts[0]!);
  m.name = name;
  return m;
}

function prism(scene: Scene, outline: [number, number][], thickness: number): Mesh {
  const n = outline.length;
  let cx = 0;
  let cz = 0;
  for (const [x, z] of outline) {
    cx += x / n;
    cz += z / n;
  }
  const h = thickness / 2;
  const top = outline.map(([x, z]) => [cx + (x - cx) * 0.9, h, cz + (z - cz) * 0.9] as Vec);
  const bottom = outline.map(([x, z]) => [x, -h * 0.6, z] as Vec);
  // Wind every face so it points outward whichever way the outline runs.
  let area = 0;
  for (let i = 0; i < n; i++) {
    const [x0, z0] = outline[i]!;
    const [x1, z1] = outline[(i + 1) % n]!;
    area += x0 * z1 - x1 * z0;
  }
  const ccw = area > 0;
  const positions: number[] = [];
  const indices: number[] = [];
  const quad = (a: Vec, b: Vec, c: Vec, d?: Vec) => {
    const base = positions.length / 3;
    positions.push(...a, ...b, ...c);
    if (d) positions.push(...d);
    // Babylon is left-handed: clockwise seen from outside is front-facing.
    indices.push(base, base + 2, base + 1);
    if (d) indices.push(base, base + 3, base + 2);
  };
  for (let i = 1; i < n - 1; i++) {
    if (ccw) {
      quad(top[0]!, top[i]!, top[i + 1]!);
      quad(bottom[0]!, bottom[i + 1]!, bottom[i]!);
    } else {
      quad(top[0]!, top[i + 1]!, top[i]!);
      quad(bottom[0]!, bottom[i]!, bottom[i + 1]!);
    }
  }
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    if (ccw) quad(bottom[i]!, bottom[j]!, top[j]!, top[i]!);
    else quad(bottom[j]!, bottom[i]!, top[i]!, top[j]!);
  }
  const normals: number[] = [];
  VertexData.ComputeNormals(positions, indices, normals);
  const data = new VertexData();
  data.positions = positions;
  data.indices = indices;
  data.normals = normals;
  // Other parts carry UVs; merging needs every part to have the same attributes.
  data.uvs = new Array<number>((positions.length / 3) * 2).fill(0);
  const mesh = new Mesh('plate', scene);
  data.applyToMesh(mesh);
  return mesh;
}

// ── Player ships ─────────────────────────────────────────────────────────────

const GLASS = '#0c1830';
const STEEL = '#59606e';
const DARK = '#23262e';
const NAV_RED = '#ff2a2a';
const NAV_GREEN = '#2aff6a';

export function buildShip(
  scene: Scene,
  id: ShipId,
  colors: { hull: string; trim: string; glow: string },
): Model {
  const k = new Kit(scene, id);
  const { hull, trim, glow } = colors;
  const nav = (x: number, y: number, z: number) => {
    k.ball(0.14, [-x, y, z], NAV_RED, { glow: true });
    k.ball(0.14, [x, y, z], NAV_GREEN, { glow: true });
  };
  switch (id) {
    case 'falcon':
      k.ellipsoid([0.85, 0.62, 3.4], [0, 0, 0.1], hull, { seg: 24 });
      k.tube(0.36, 0.02, 1.1, [0, -0.02, 2.2], trim);
      k.ellipsoid([0.46, 0.4, 1.2], [0, 0.26, 0.75], GLASS, { seg: 20 });
      k.plate(
        [
          [0.3, 0.45],
          [2.15, -0.75],
          [2.15, -1.1],
          [0.3, -1.05],
        ],
        0.14,
        [0, -0.06, 0],
        hull,
        { mirror: true },
      );
      k.plate(
        [
          [1.75, -0.48],
          [2.17, -0.74],
          [2.17, -1.12],
          [1.75, -1.08],
        ],
        0.17,
        [0, -0.06, 0],
        trim,
        { mirror: true },
      );
      k.plate(
        [
          [0.3, 1.15],
          [0.85, 0.8],
          [0.85, 0.64],
          [0.3, 0.7],
        ],
        0.08,
        [0, 0.02, 0],
        trim,
        { mirror: true },
      );
      k.plate(
        [
          [0, -0.4],
          [0.9, -1.25],
          [0.9, -1.55],
          [0, -1.45],
        ],
        0.08,
        [0.36, 0.25, 0],
        hull,
        { rot: [0, 0, 1.25], mirror: true },
      );
      k.box([0.18, 0.12, 1.2], [0, 0.33, -0.3], trim);
      k.engine(0.27, 1.15, [0.42, -0.05, -1.25], STEEL, glow, true);
      k.box([0.32, 0.22, 0.6], [0.48, -0.1, 0.35], DARK, { mirror: true });
      nav(2.12, -0.04, -0.92);
      k.ball(0.1, [0, 0.4, -0.9], '#ffffff', { glow: true });
      break;
    case 'viper':
      k.ellipsoid([0.62, 0.5, 3.9], [0, 0, 0], hull, { seg: 24 });
      k.tube(0.28, 0.01, 1.5, [0, -0.02, 2.55], DARK);
      k.ellipsoid([0.36, 0.34, 1.1], [0, 0.2, 0.95], GLASS, { seg: 20 });
      k.plate(
        [
          [0.25, -0.15],
          [1.65, 0.35],
          [1.72, 0.12],
          [0.25, -1.0],
        ],
        0.1,
        [0, -0.04, 0],
        hull,
        { mirror: true },
      );
      k.plate(
        [
          [1.35, 0.25],
          [1.7, 0.36],
          [1.75, 0.1],
          [1.35, -0.05],
        ],
        0.13,
        [0, -0.04, 0],
        trim,
        { mirror: true },
      );
      k.plate(
        [
          [0.2, -1.0],
          [1.05, -1.55],
          [1.05, -1.8],
          [0.2, -1.75],
        ],
        0.08,
        [0, -0.02, 0],
        trim,
        { mirror: true },
      );
      k.plate(
        [
          [0, -0.9],
          [0.75, -1.6],
          [0.75, -1.85],
          [0, -1.8],
        ],
        0.08,
        [0.22, 0.2, 0],
        hull,
        { rot: [0, 0, 1.0], mirror: true },
      );
      k.box([0.08, 0.06, 2.4], [0.16, 0.24, 0.2], trim, { mirror: true });
      k.engine(0.33, 1.1, [0, -0.02, -1.9], STEEL, glow);
      nav(1.72, -0.03, 0.2);
      break;
    case 'titan':
      k.box([1.45, 0.7, 3.0], [0, 0, -0.1], hull);
      k.ellipsoid([1.3, 0.8, 2.2], [0, 0.1, 1.2], hull, { seg: 20 });
      k.tube(0.45, 0.12, 0.8, [0, 0, 2.5], trim);
      k.ellipsoid([0.7, 0.45, 1.0], [0, 0.42, 1.05], GLASS, { seg: 20 });
      k.plate(
        [
          [0.65, 0.65],
          [2.15, 0.15],
          [2.15, -1.1],
          [0.65, -1.3],
        ],
        0.28,
        [0, -0.06, -0.1],
        hull,
        { mirror: true },
      );
      k.plate(
        [
          [1.75, 0.25],
          [2.2, 0.12],
          [2.2, -1.12],
          [1.75, -1.2],
        ],
        0.33,
        [0, -0.06, -0.1],
        trim,
        { mirror: true },
      );
      k.box([0.9, 0.18, 1.3], [0.55, 0.42, -0.4], trim, { mirror: true });
      k.box([0.5, 0.28, 0.5], [0, 0.48, -0.9], DARK);
      k.tube(0.1, 0.1, 1.3, [1.35, -0.25, 0.8], DARK, { mirror: true });
      k.tube(0.13, 0.13, 0.25, [1.35, -0.25, 0.2], STEEL, { mirror: true });
      k.engine(0.3, 1.0, [0.38, 0.05, -1.85], STEEL, glow, true);
      k.engine(0.24, 0.9, [1.05, -0.08, -1.55], STEEL, glow, true);
      nav(2.17, 0.12, -0.5);
      break;
    case 'phoenix':
      k.ellipsoid([0.8, 0.6, 3.6], [0, 0, 0.2], hull, { seg: 24 });
      k.tube(0.32, 0.01, 1.2, [0, -0.02, 2.4], trim);
      k.ellipsoid([0.44, 0.4, 1.25], [0, 0.25, 0.95], GLASS, { seg: 20 });
      k.plate(
        [
          [0.2, 1.3],
          [2.35, -1.15],
          [2.2, -1.35],
          [0.2, -1.2],
        ],
        0.13,
        [0, -0.05, 0],
        hull,
        { mirror: true },
      );
      k.plate(
        [
          [0.7, 0.75],
          [2.38, -1.12],
          [2.22, -1.3],
          [0.6, 0.55],
        ],
        0.16,
        [0, -0.05, 0],
        trim,
        { mirror: true },
      );
      k.plate(
        [
          [2.1, -0.6],
          [2.45, -1.4],
          [2.3, -1.45],
          [2.0, -0.9],
        ],
        0.18,
        [0, -0.04, 0],
        trim,
        { mirror: true },
      );
      k.plate(
        [
          [0, -0.5],
          [0.85, -1.3],
          [0.85, -1.6],
          [0, -1.5],
        ],
        0.08,
        [0.3, 0.22, 0],
        trim,
        { rot: [0, 0, 1.15], mirror: true },
      );
      k.engine(0.3, 1.2, [0.38, -0.04, -1.25], STEEL, glow, true);
      nav(2.4, -0.02, -1.3);
      break;
    case 'specter':
      k.plate(
        [
          [0, 2.1],
          [2.5, -0.65],
          [1.7, -1.05],
          [0, -0.7],
        ],
        0.24,
        [0, 0, 0],
        hull,
        { mirror: true },
      );
      k.plate(
        [
          [0, 1.6],
          [0.7, 0.5],
          [0.6, -1.0],
          [0, -1.1],
        ],
        0.42,
        [0, 0.05, 0],
        hull,
        { mirror: true },
      );
      k.ellipsoid([0.55, 0.36, 1.3], [0, 0.22, 0.7], GLASS, { seg: 20 });
      k.plate(
        [
          [0.05, 2.0],
          [2.42, -0.6],
          [2.3, -0.62],
          [0.05, 1.82],
        ],
        0.05,
        [0, 0.13, 0],
        trim,
        { mirror: true, glow: true },
      );
      k.plate(
        [
          [0.4, -0.55],
          [1.2, -0.8],
          [1.2, -0.9],
          [0.4, -0.65],
        ],
        0.05,
        [0, 0.14, 0],
        trim,
        { mirror: true, glow: true },
      );
      k.plate(
        [
          [0, -0.4],
          [0.6, -1.0],
          [0.6, -1.2],
          [0, -1.1],
        ],
        0.06,
        [0.75, 0.18, 0],
        DARK,
        { rot: [0, 0, 0.6], mirror: true },
      );
      k.box([0.75, 0.12, 0.1], [0.45, 0.05, -1.08], glow, { mirror: true, glow: true });
      k.engines.push([0.45, 0.05, -1.15, 0.22], [-0.45, 0.05, -1.15, 0.22]);
      nav(2.45, 0.05, -0.62);
      break;
  }
  return k.build();
}

// ── Enemies ──────────────────────────────────────────────────────────────────

export function buildEnemy(scene: Scene, kind: EnemyKind, sector: Sector): Model {
  const k = new Kit(scene, kind);
  const { main, dark, accent, glow } = sector.enemy;
  switch (kind) {
    case 'drone':
      k.ellipsoid([2.3, 0.5, 2.3], [0, 0, 0], main, { seg: 24 });
      k.ellipsoid([1.0, 0.7, 1.0], [0, 0.2, 0], dark, { seg: 16 });
      k.ring(2.35, 0.16, [0, 0, 0], accent);
      k.ellipsoid([1.6, 0.3, 1.6], [0, -0.2, 0], dark, { seg: 16 });
      k.ball(0.34, [0, 0.05, 1.05], glow, { glow: true });
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2 + 0.5;
        k.ball(0.14, [Math.sin(a) * 1.05, 0.12, Math.cos(a) * 1.05], glow, { glow: true });
      }
      break;
    case 'dart':
      k.plate(
        [
          [0, 1.5],
          [1.1, -0.95],
          [0.25, -0.55],
          [0, -0.7],
        ],
        0.22,
        [0, 0, 0],
        main,
        { mirror: true },
      );
      k.ellipsoid([0.5, 0.42, 2.3], [0, 0.1, 0.1], dark, { seg: 16 });
      k.plate(
        [
          [0.6, -0.2],
          [1.12, -0.97],
          [0.9, -0.85],
          [0.5, -0.3],
        ],
        0.26,
        [0, 0, 0],
        accent,
        { mirror: true },
      );
      k.ellipsoid([0.3, 0.2, 0.5], [0, 0.28, 0.55], glow, { glow: true });
      k.engine(0.2, 0.6, [0, 0.05, -0.85], dark, glow);
      break;
    case 'gunship':
      k.ellipsoid([1.6, 0.95, 3.8], [0, 0, 0], main, { seg: 20 });
      k.box([1.2, 0.5, 2.0], [0, 0.45, -0.4], dark);
      k.plate(
        [
          [0.6, 0.6],
          [2.2, -0.2],
          [2.2, -1.0],
          [0.6, -1.2],
        ],
        0.22,
        [0, -0.1, 0],
        main,
        { mirror: true },
      );
      k.tube(0.42, 0.42, 2.2, [1.6, -0.1, 0.1], dark, { mirror: true });
      k.tube(0.12, 0.12, 1.4, [1.6, -0.1, 1.6], STEEL, { mirror: true });
      k.tube(0.15, 0.15, 0.2, [1.6, -0.1, 2.35], glow, { mirror: true, glow: true });
      k.plate(
        [
          [1.9, 0.1],
          [2.25, -0.2],
          [2.25, -1.02],
          [1.9, -1.1],
        ],
        0.26,
        [0, -0.1, 0],
        accent,
        { mirror: true },
      );
      k.ellipsoid([0.6, 0.35, 0.8], [0, 0.4, 1.2], glow, { glow: true });
      k.engine(0.32, 0.8, [0.5, 0, -1.9], dark, glow, true);
      break;
    case 'spinner':
      k.ball(1.4, [0, 0, 0], dark, { ico: true });
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2;
        k.plate(
          [
            [0.3, 0.35],
            [1.9, 0.15],
            [1.9, -0.15],
            [0.3, -0.35],
          ],
          0.24,
          [0, 0, 0],
          main,
          { rot: [0, a, 0] },
        );
        k.plate(
          [
            [1.5, 0.2],
            [2.0, 0.17],
            [2.0, -0.17],
            [1.5, -0.2],
          ],
          0.3,
          [0, 0, 0],
          accent,
          { rot: [0, a, 0] },
        );
        k.ball(0.22, [Math.cos(a) * 2.0, 0, -Math.sin(a) * 2.0], glow, { glow: true });
      }
      k.ring(1.5, 0.14, [0, 0, 0], glow, { glow: true });
      break;
    case 'mine': {
      k.ball(2.2, [0, 0, 0], dark, { ico: true });
      const dirs: Vec[] = [
        [1, 0, 0],
        [-1, 0, 0],
        [0, 1, 0],
        [0, -1, 0],
        [0, 0, 1],
        [0, 0, -1],
        [0.7, 0.7, 0],
        [-0.7, 0.7, 0],
        [0.7, -0.7, 0],
        [-0.7, -0.7, 0],
        [0, 0.7, 0.7],
        [0, 0.7, -0.7],
        [0.7, 0, 0.7],
        [-0.7, 0, -0.7],
      ];
      for (const [x, y, z] of dirs) {
        const len = Math.hypot(x, y, z);
        const d = new Vector3(x / len, y / len, z / len);
        // Point a z-axis cone along d.
        const yaw = Math.atan2(d.x, d.z);
        const pitch = -Math.asin(d.y);
        k.tube(0.2, 0.0, 0.7, [d.x * 1.25, d.y * 1.25, d.z * 1.25], main, {
          rot: [pitch, yaw, 0],
          tess: 8,
        });
      }
      k.ring(2.3, 0.14, [0, 0, 0], glow, { glow: true });
      break;
    }
    case 'carrier':
      k.ellipsoid([4.6, 1.4, 7.8], [0, 0, 0], main, { seg: 24 });
      k.box([3.0, 0.5, 6.2], [0, 0.6, -0.2], dark);
      k.box([0.8, 1.2, 1.4], [1.0, 1.3, -1.5], main);
      k.box([0.6, 0.3, 0.9], [1.0, 2.0, -1.4], dark);
      k.plate(
        [
          [1.8, 2.0],
          [3.6, 0.5],
          [3.6, -2.5],
          [1.8, -3.2],
        ],
        0.5,
        [0, -0.2, 0],
        main,
        { mirror: true },
      );
      k.plate(
        [
          [3.2, 0.6],
          [3.7, 0.4],
          [3.7, -2.4],
          [3.2, -2.6],
        ],
        0.56,
        [0, -0.2, 0],
        accent,
        { mirror: true },
      );
      for (let i = 0; i < 6; i++)
        k.box([0.12, 0.08, 0.3], [0.9, 0.88, 2.2 - i * 1.0], glow, { mirror: true, glow: true });
      k.ball(0.3, [1.0, 2.2, -1.4], glow, { glow: true });
      k.tube(0.3, 0.3, 1.4, [2.6, 0.3, 1.8], dark, { mirror: true });
      k.engine(0.55, 1.2, [1.1, 0, -3.9], dark, glow, true);
      k.engine(0.4, 1.0, [2.6, -0.2, -3.2], dark, glow, true);
      break;
    case 'boss':
      k.ellipsoid([5.4, 2.0, 8.0], [0, 0, 0], main, { seg: 28 });
      k.ellipsoid([3.0, 1.6, 4.0], [0, 0.8, -0.6], dark, { seg: 20 });
      k.plate(
        [
          [2.0, 3.0],
          [7.2, -1.0],
          [7.0, -3.4],
          [2.0, -3.6],
        ],
        0.6,
        [0, -0.3, 0],
        main,
        { mirror: true },
      );
      k.plate(
        [
          [5.6, -0.2],
          [7.3, -1.05],
          [7.1, -3.5],
          [5.6, -3.0],
        ],
        0.7,
        [0, -0.3, 0],
        accent,
        { mirror: true },
      );
      k.plate(
        [
          [2.2, 2.6],
          [4.5, 0.5],
          [4.4, 0.2],
          [2.2, 2.2],
        ],
        0.66,
        [0, -0.28, 0],
        dark,
        { mirror: true },
      );
      for (const x of [2.6, 4.6]) {
        k.tube(0.55, 0.55, 0.6, [x, 0.25, -0.4], dark, { mirror: true, rot: [Math.PI / 2, 0, 0] });
        k.tube(0.14, 0.14, 1.8, [x, 0.4, 0.6], STEEL, { mirror: true });
        k.ball(0.26, [x, 0.4, 1.5], glow, { mirror: true, glow: true });
      }
      k.ellipsoid([1.6, 1.0, 1.4], [0, 0.1, 3.6], glow, { glow: true });
      k.ring(2.2, 0.22, [0, 0.1, 3.3], accent, { rot: [Math.PI / 2, 0, 0] });
      for (let i = 0; i < 5; i++)
        k.box([0.5, 0.1, 0.2], [1.1, 1.45, 1.0 - i * 0.8], glow, { mirror: true, glow: true });
      k.engine(0.8, 1.6, [1.6, 0, -4.2], dark, glow, true);
      k.engine(0.6, 1.4, [4.2, -0.3, -3.4], dark, glow, true);
      break;
  }
  // Enemies fly toward the player.
  return k.build(true);
}

/** A soft round sprite for particles and glows. */
export function softDot(size = 64): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.35, 'rgba(255,255,255,0.6)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, size, size);
  return c;
}

export function color4(hex: string, a = 1): Color4 {
  const c = Color3.FromHexString(hex);
  return new Color4(c.r, c.g, c.b, a);
}
