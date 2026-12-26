import '@babylonjs/core/Meshes/thinInstanceMesh';
import { VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import { Constants } from '@babylonjs/core/Engines/constants';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import type { BaseTexture } from '@babylonjs/core/Materials/Textures/baseTexture';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { CreatePlane } from '@babylonjs/core/Meshes/Builders/planeBuilder';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { Scene } from '@babylonjs/core/scene';

/** Many copies of the same meshes, drawn at once. */
export interface Batch {
  meshes: Mesh[];
  matrices: Float32Array;
  colors: Float32Array | null;
}

export function batch(meshes: Mesh[], cap: number, colors = false): Batch {
  const matrices = new Float32Array(cap * 16);
  const colorBuf = colors ? new Float32Array(cap * 4).fill(1) : null;
  for (const m of meshes) {
    m.isPickable = false;
    m.alwaysSelectAsActiveMesh = true;
    m.thinInstanceSetBuffer('matrix', matrices, 16, false);
    if (colorBuf) m.thinInstanceSetBuffer('color', colorBuf, 4, false);
    m.thinInstanceCount = 0;
    m.isVisible = false;
  }
  return { meshes, matrices, colors: colorBuf };
}

export function show(b: Batch, n: number) {
  for (const m of b.meshes) {
    // A mesh with no copies would otherwise draw once at the origin.
    m.isVisible = n > 0;
    m.thinInstanceCount = n;
    if (n === 0) continue;
    m.thinInstanceBufferUpdated('matrix');
    if (b.colors) m.thinInstanceBufferUpdated('color');
  }
}

/** Writes where a copy is and which way it points. Right wing down is a positive roll. */
export function setPose(
  out: Float32Array,
  i: number,
  x: number,
  y: number,
  z: number,
  yaw: number,
  pitch: number,
  roll: number,
  sx = 1,
  sy = sx,
  sz = sx,
) {
  const cy = Math.cos(yaw);
  const wy = Math.sin(yaw);
  const cp = Math.cos(pitch);
  const wp = Math.sin(pitch);
  const cr = Math.cos(roll);
  const wr = Math.sin(roll);
  const o = i * 16;
  // Right and up before rolling.
  const ux = -wy * wp;
  const uz = -cy * wp;
  out[o] = (cy * cr - ux * wr) * sx;
  out[o + 1] = -cp * wr * sx;
  out[o + 2] = (-wy * cr - uz * wr) * sx;
  out[o + 3] = 0;
  out[o + 4] = (ux * cr + cy * wr) * sy;
  out[o + 5] = cp * cr * sy;
  out[o + 6] = (uz * cr - wy * wr) * sy;
  out[o + 7] = 0;
  out[o + 8] = wy * cp * sz;
  out[o + 9] = wp * sz;
  out[o + 10] = cy * cp * sz;
  out[o + 11] = 0;
  out[o + 12] = x;
  out[o + 13] = y;
  out[o + 14] = z;
  out[o + 15] = 1;
}

/** The camera's directions, for things that always face it. */
export interface Facing {
  right: readonly [number, number, number];
  up: readonly [number, number, number];
}

export function setBillboard(
  out: Float32Array,
  i: number,
  x: number,
  y: number,
  z: number,
  size: number,
  turn: number,
  f: Facing,
  tall = 1,
) {
  const c = Math.cos(turn) * size;
  const s = Math.sin(turn) * size;
  const o = i * 16;
  const [r, u] = [f.right, f.up];
  for (let k = 0; k < 3; k++) {
    out[o + k] = r[k]! * c + u[k]! * s;
    out[o + 4 + k] = (u[k]! * c - r[k]! * s) * tall;
    out[o + 8 + k] = 0;
  }
  // A plane has no depth, but its matrix must still be invertible.
  out[o + 8] = r[1]! * u[2]! - r[2]! * u[1]!;
  out[o + 9] = r[2]! * u[0]! - r[0]! * u[2]!;
  out[o + 10] = r[0]! * u[1]! - r[1]! * u[0]!;
  out[o + 3] = out[o + 7] = out[o + 11] = 0;
  out[o + 12] = x;
  out[o + 13] = y;
  out[o + 14] = z;
  out[o + 15] = 1;
}

export function unlit(name: string, scene: Scene, color = Color3.White()): StandardMaterial {
  const m = new StandardMaterial(name, scene);
  m.disableLighting = true;
  m.emissiveColor = color;
  m.diffuseColor = Color3.Black();
  m.specularColor = Color3.Black();
  return m;
}

export interface Puff {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  size: number;
  /** Growth in units per second. */
  grow: number;
  r: number;
  g: number;
  b: number;
  a: number;
  /** Slows down this much per second. */
  drag: number;
  fall: number;
}

/** A pool of soft spots: fire that adds light, or smoke that covers. */
export class Puffs {
  private readonly items: (Puff & { age: number; turn: number; spin: number })[] = [];
  private readonly b: Batch;
  readonly mesh: Mesh;

  constructor(
    name: string,
    scene: Scene,
    texture: BaseTexture,
    private readonly cap: number,
    additive: boolean,
  ) {
    const mat = unlit(name, scene);
    mat.diffuseTexture = texture;
    mat.useAlphaFromDiffuseTexture = true;
    mat.disableDepthWrite = true;
    mat.backFaceCulling = false;
    mat.fogEnabled = false;
    if (additive) mat.alphaMode = Constants.ALPHA_ADD;
    this.mesh = CreatePlane(name, { size: 1 }, scene);
    this.mesh.material = mat;
    this.mesh.hasVertexAlpha = true;
    this.b = batch([this.mesh], cap, true);
  }

  add(p: Puff) {
    if (this.items.length >= this.cap) this.items.shift();
    this.items.push({
      ...p,
      age: 0,
      turn: Math.random() * 6.3,
      spin: (Math.random() - 0.5) * 0.7,
    });
  }

  clear() {
    this.items.length = 0;
  }

  update(dt: number, f: Facing) {
    const { items, b } = this;
    for (let i = items.length - 1; i >= 0; i--) {
      const p = items[i]!;
      p.age += dt;
      if (p.age >= p.life) {
        items.splice(i, 1);
        continue;
      }
      const k = Math.exp(-p.drag * dt);
      p.vx *= k;
      p.vy = p.vy * k - p.fall * dt;
      p.vz *= k;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      p.size += p.grow * dt;
      p.turn += p.spin * dt;
    }
    items.forEach((p, i) => {
      setBillboard(b.matrices, i, p.x, p.y, p.z, p.size, p.turn, f);
      const t = p.age / p.life;
      const fade = Math.min(1, t * 9) * (1 - t) ** 1.2;
      b.colors!.set([p.r, p.g, p.b, p.a * fade], i * 4);
    });
    show(b, items.length);
  }
}

/** A ribbon through the last places of something, like the vapour behind a wing tip. */
export class Ribbon {
  readonly mesh: Mesh;
  private readonly pos: Float32Array;
  private readonly col: Float32Array;
  private readonly path: { x: number; y: number; z: number; a: number }[] = [];
  private since = 0;

  constructor(
    name: string,
    scene: Scene,
    private readonly color: Color3,
    private readonly length = 46,
    private readonly gap = 0.03,
  ) {
    this.pos = new Float32Array(length * 2 * 3);
    this.col = new Float32Array(length * 2 * 4);
    const data = new VertexData();
    data.positions = this.pos;
    data.colors = this.col;
    const idx: number[] = [];
    for (let i = 0; i + 1 < length; i++) {
      const k = i * 2;
      idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
    }
    data.indices = idx;
    this.mesh = new Mesh(name, scene);
    data.applyToMesh(this.mesh, true);
    const mat = unlit(name, scene);
    mat.backFaceCulling = false;
    mat.disableDepthWrite = true;
    mat.fogEnabled = false;
    // Vertex colours need something to colour.
    mat.alpha = 0.999;
    this.mesh.material = mat;
    this.mesh.hasVertexAlpha = true;
    this.mesh.alwaysSelectAsActiveMesh = true;
    this.mesh.isPickable = false;
  }

  clear() {
    this.path.length = 0;
    this.mesh.isVisible = false;
  }

  update(dt: number, x: number, y: number, z: number, strength: number, width: number, f: Facing) {
    const { path, pos, col } = this;
    this.since += dt;
    if (this.since >= this.gap || path.length === 0) {
      this.since = 0;
      path.unshift({ x, y, z, a: strength });
      if (path.length > this.length) path.pop();
    } else Object.assign(path[0]!, { x, y, z, a: strength });
    this.mesh.isVisible = path.some((p) => p.a > 0.02);
    if (!this.mesh.isVisible) return;
    for (let i = 0; i < this.length; i++) {
      const p = path[Math.min(i, path.length - 1)]!;
      const t = i / this.length;
      const w = width * (0.35 + t * 1.6);
      const o = i * 6;
      for (let s = 0; s < 2; s++) {
        const k = s ? w : -w;
        pos[o + s * 3] = p.x + f.up[0] * k;
        pos[o + s * 3 + 1] = p.y + f.up[1] * k;
        pos[o + s * 3 + 2] = p.z + f.up[2] * k;
        col.set(
          [this.color.r, this.color.g, this.color.b, i < path.length ? p.a * (1 - t) ** 1.4 : 0],
          i * 8 + s * 4,
        );
      }
    }
    this.mesh.updateVerticesData(VertexBuffer.PositionKind, pos);
    this.mesh.updateVerticesData(VertexBuffer.ColorKind, col);
  }
}
