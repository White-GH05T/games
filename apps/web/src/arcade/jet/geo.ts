import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { Scene } from '@babylonjs/core/scene';

/**
 * Builds smooth shapes point by point: hulls lofted through cross-sections, wings with a real
 * airfoil, and simple solids. Everything that shares a material ends up in one mesh.
 */

export type V3 = readonly [number, number, number];
export type Rgb = readonly [number, number, number];
/** One colour, or a colour for each point. `up` is 1 on top and -1 underneath. */
export type Skin = string | ((x: number, y: number, z: number, up: number) => Rgb);

export function rgb(hex: string): Rgb {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

export const mix = (a: Rgb, b: Rgb, t: number): Rgb => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
];

/** A cross-section of a hull: half its width and height, how high it sits and how square it is. */
export interface Section {
  z: number;
  w: number;
  h: number;
  y?: number;
  x?: number;
  /** 2 is an ellipse; higher is boxier; below 2 has an edge at the sides. */
  p?: number;
}

/** One rib of a wing: where its front edge is, how long it is and how thick. */
export interface Rib {
  x: number;
  y: number;
  z: number;
  chord: number;
  thick: number;
}

const FOIL: readonly (readonly [at: number, half: number])[] = [
  [0, 0],
  [0.03, 0.42],
  [0.12, 0.78],
  [0.3, 1],
  [0.55, 0.86],
  [0.8, 0.42],
  [1, 0.03],
];
/** World units that one repeat of the panel texture covers. */
const TILE = 5;

export class Geo {
  private readonly pos: number[] = [];
  private readonly col: number[] = [];
  private readonly uv: number[] = [];
  private readonly idx: number[] = [];
  /** Points that lie on top of each other and must be shaded alike. */
  private readonly seams: [number, number][] = [];
  private flip = 1;
  private moves: { at: V3; m: readonly number[] }[] = [];

  get empty() {
    return this.idx.length === 0;
  }

  /** Draws something twice: as it is, and mirrored to the other side. */
  both(draw: () => void) {
    draw();
    this.flip = -1;
    draw();
    this.flip = 1;
  }

  /** Draws something moved and turned (around x, then y, then z). */
  moved(at: V3, rot: V3, draw: () => void) {
    this.moves.push({ at, m: matrix(rot) });
    draw();
    this.moves.pop();
  }

  private point(p: V3, skin: Skin, up: number, u: number, v: number): number {
    const c = typeof skin === 'string' ? rgb(skin) : skin(p[0], p[1], p[2], up);
    let [x, y, z] = p;
    for (let i = this.moves.length - 1; i >= 0; i--) {
      const { at, m } = this.moves[i]!;
      [x, y, z] = [
        m[0]! * x + m[1]! * y + m[2]! * z + at[0],
        m[3]! * x + m[4]! * y + m[5]! * z + at[1],
        m[6]! * x + m[7]! * y + m[8]! * z + at[2],
      ];
    }
    this.pos.push(x * this.flip, y, z);
    this.col.push(c[0], c[1], c[2], 1);
    this.uv.push(u, v);
    return this.pos.length / 3 - 1;
  }

  /** Turns the triangles added since `from` so that they face outwards. */
  private outward(fromPoint: number, fromIndex: number) {
    const { pos, idx } = this;
    let cx = 0;
    let cy = 0;
    let cz = 0;
    const n = pos.length / 3 - fromPoint;
    for (let i = fromPoint; i < pos.length / 3; i++) {
      cx += pos[i * 3]! / n;
      cy += pos[i * 3 + 1]! / n;
      cz += pos[i * 3 + 2]! / n;
    }
    let volume = 0;
    for (let i = fromIndex; i < idx.length; i += 3) {
      const [a, b, c] = [idx[i]! * 3, idx[i + 1]! * 3, idx[i + 2]! * 3];
      const ax = pos[a]! - cx;
      const ay = pos[a + 1]! - cy;
      const az = pos[a + 2]! - cz;
      const bx = pos[b]! - cx;
      const by = pos[b + 1]! - cy;
      const bz = pos[b + 2]! - cz;
      const dx = pos[c]! - cx;
      const dy = pos[c + 1]! - cy;
      const dz = pos[c + 2]! - cz;
      volume += ax * (by * dz - bz * dy) + ay * (bz * dx - bx * dz) + az * (bx * dy - by * dx);
    }
    if (volume <= 0) return;
    for (let i = fromIndex; i < idx.length; i += 3) {
      const b = idx[i + 1]!;
      idx[i + 1] = idx[i + 2]!;
      idx[i + 2] = b;
    }
  }

  /** Skin over a row of rings that all have the same number of points. */
  private skinOver(
    rings: { points: V3[]; ups: number[]; v: number }[],
    skin: Skin,
    around: number,
    capSkin: Skin | null,
  ) {
    const p0 = this.pos.length / 3;
    const i0 = this.idx.length;
    const n = rings[0]!.points.length;
    const ids = rings.map((r) => {
      const row = r.points.map((p, j) => this.point(p, skin, r.ups[j]!, (j / n) * around, r.v));
      const last = this.point(r.points[0]!, skin, r.ups[0]!, around, r.v);
      this.seams.push([row[0]!, last]);
      return [...row, last];
    });
    for (let i = 0; i + 1 < ids.length; i++)
      for (let j = 0; j < n; j++) {
        const a = ids[i]![j]!;
        const b = ids[i]![j + 1]!;
        const c = ids[i + 1]![j]!;
        const d = ids[i + 1]![j + 1]!;
        this.idx.push(a, b, c, b, d, c);
      }
    if (capSkin)
      for (const [r, turn] of [
        [rings[0]!, true],
        [rings.at(-1)!, false],
      ] as const) {
        const k = r.points.length;
        const mid = r.points.reduce<V3>(
          (s, p) => [s[0] + p[0] / k, s[1] + p[1] / k, s[2] + p[2] / k],
          [0, 0, 0],
        );
        const c = this.point(mid, capSkin, 0, 0.5, 0.5);
        const rim = r.points.map((p) => this.point(p, capSkin, 0, 0.5, 0.5));
        rim.forEach((a, j) => {
          const b = rim[(j + 1) % k]!;
          if (turn) this.idx.push(c, b, a);
          else this.idx.push(c, a, b);
        });
      }
    this.outward(p0, i0);
  }

  /** A hull through cross-sections, rounded between them. */
  loft(
    sections: readonly Section[],
    skin: Skin,
    o: { sides?: number; smooth?: number; cap?: Skin | null } = {},
  ) {
    const sides = o.sides ?? 24;
    const fine = refine(sections, o.smooth ?? 4);
    const rings = fine.map((s) => {
      const points: V3[] = [];
      const ups: number[] = [];
      for (let j = 0; j < sides; j++) {
        const a = -Math.PI / 2 + (j / sides) * Math.PI * 2;
        const e = 2 / s.p;
        const c = Math.cos(a);
        const n = Math.sin(a);
        points.push([
          s.x + s.w * Math.sign(c) * Math.abs(c) ** e,
          s.y + s.h * Math.sign(n) * Math.abs(n) ** e,
          s.z,
        ]);
        ups.push(n);
      }
      return { points, ups, v: s.z / TILE };
    });
    const widest = Math.max(...sections.map((s) => s.w + s.h));
    this.skinOver(rings, skin, Math.max(1, Math.round((widest * Math.PI) / TILE)), o.cap ?? skin);
  }

  /** A wing or fin through its ribs. `normal` is the direction of its thickness. */
  foil(ribs: readonly Rib[], skin: Skin, normal: V3 = [0, 1, 0]) {
    const fine: Rib[] = [];
    ribs.forEach((r, i) => {
      const next = ribs[i + 1];
      if (!next) return fine.push(r);
      const steps = Math.max(1, Math.round(Math.hypot(next.x - r.x, next.y - r.y) / 0.4));
      for (let k = 0; k < steps; k++) {
        const t = k / steps;
        fine.push({
          x: r.x + (next.x - r.x) * t,
          y: r.y + (next.y - r.y) * t,
          z: r.z + (next.z - r.z) * t,
          chord: r.chord + (next.chord - r.chord) * t,
          thick: r.thick + (next.thick - r.thick) * t,
        });
      }
      return 0;
    });
    const rings = fine.map((r) => {
      const points: V3[] = [];
      const ups: number[] = [];
      const add = (at: number, half: number) => {
        points.push([
          r.x + normal[0] * half * r.thick,
          r.y + normal[1] * half * r.thick,
          r.z - at * r.chord + normal[2] * half * r.thick,
        ]);
        ups.push(Math.sign(half) * (normal[1] || 0.4));
      };
      FOIL.forEach(([at, half]) => add(at, half));
      for (let i = FOIL.length - 1; i > 0; i--) add(FOIL[i]![0], -FOIL[i]![1]);
      return { points, ups, v: (Math.abs(r.x) + r.y) / TILE };
    });
    const chord = Math.max(...ribs.map((r) => r.chord));
    this.skinOver(rings, skin, Math.max(1, Math.round((chord * 2) / TILE)), skin);
  }

  /** Something round turned around the z axis: a list of [z, radius]. */
  lathe(profile: readonly (readonly [z: number, r: number])[], at: V3, skin: Skin, sides = 18) {
    this.loft(
      profile.map(([z, r]) => ({ z: at[2] + z, x: at[0], y: at[1], w: r, h: r })),
      skin,
      { sides, smooth: 1 },
    );
  }

  ball(r: V3, at: V3, skin: Skin, sides = 18) {
    const rings: Section[] = [];
    const n = Math.max(6, Math.round(sides / 2));
    for (let i = 0; i <= n; i++) {
      const a = (i / n) * Math.PI - Math.PI / 2;
      const c = Math.max(0.001, Math.cos(a));
      rings.push({ x: at[0], y: at[1], z: at[2] + Math.sin(a) * r[2], w: r[0] * c, h: r[1] * c });
    }
    this.loft(rings, skin, { sides, smooth: 1 });
  }

  /** A box; `taper` shrinks its top. */
  box(size: V3, at: V3, skin: Skin, taper: readonly [number, number] = [1, 1]) {
    const [w, h, d] = [size[0] / 2, size[1] / 2, size[2] / 2];
    this.prism(
      [
        [-w, -d],
        [w, -d],
        [w, d],
        [-w, d],
      ].map(([x, z]) => [x! + at[0], z! + at[2]] as const),
      at[1] - h,
      at[1] + h,
      skin,
      { taper, centre: [at[0], at[2]] },
    );
  }

  /** An outline seen from above, raised from `y0` to `y1`. */
  prism(
    outline: readonly (readonly [x: number, z: number])[],
    y0: number,
    y1: number,
    skin: Skin,
    o: { taper?: readonly [number, number]; centre?: readonly [number, number] } = {},
  ) {
    const p0 = this.pos.length / 3;
    const i0 = this.idx.length;
    const n = outline.length;
    const [cx, cz] = o.centre ?? [
      outline.reduce((s, p) => s + p[0] / n, 0),
      outline.reduce((s, p) => s + p[1] / n, 0),
    ];
    const [tx, tz] = o.taper ?? [1, 1];
    const top = (p: readonly [number, number]): V3 => [
      cx + (p[0] - cx) * tx,
      y1,
      cz + (p[1] - cz) * tz,
    ];
    const add = (p: V3, up: number, side: number) =>
      this.point(p, skin, up, up ? p[0] / TILE : side / TILE, up ? p[2] / TILE : p[1] / TILE);
    let along = 0;
    outline.forEach((p, i) => {
      const q = outline[(i + 1) % n]!;
      const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
      const a = add([p[0], y0, p[1]], 0, along);
      const b = add([q[0], y0, q[1]], 0, along + len);
      const c = add(top(q), 0, along + len);
      const d = add(top(p), 0, along);
      along += len;
      this.idx.push(a, b, c, a, c, d);
    });
    for (const [y, up] of [
      [y1, 1],
      [y0, -1],
    ] as const) {
      const rim = outline.map((p) => add(up > 0 ? top(p) : [p[0], y, p[1]], up, 0));
      const c = add([cx, y, cz], up, 0);
      rim.forEach((a, i) => {
        const b = rim[(i + 1) % n]!;
        if (up > 0) this.idx.push(c, a, b);
        else this.idx.push(c, b, a);
      });
    }
    this.outward(p0, i0);
  }

  build(name: string, scene: Scene): Mesh {
    const normals: number[] = [];
    VertexData.ComputeNormals(this.pos, this.idx, normals);
    for (const [a, b] of this.seams) {
      const n = [0, 1, 2].map((k) => normals[a * 3 + k]! + normals[b * 3 + k]!);
      const d = Math.hypot(n[0]!, n[1]!, n[2]!) || 1;
      for (let k = 0; k < 3; k++) normals[a * 3 + k] = normals[b * 3 + k] = n[k]! / d;
    }
    const data = new VertexData();
    data.positions = this.pos;
    data.indices = this.idx;
    data.normals = normals;
    data.colors = this.col;
    data.uvs = this.uv;
    const mesh = new Mesh(name, scene);
    data.applyToMesh(mesh);
    mesh.isPickable = false;
    mesh.hasVertexAlpha = false;
    return mesh;
  }
}

/** Extra cross-sections between the given ones, on a smooth curve through them. */
function refine(sections: readonly Section[], steps: number): Required<Section>[] {
  const full = sections.map((s) => ({ x: 0, y: 0, p: 2, ...s }));
  if (steps <= 1) return full;
  const out: Required<Section>[] = [];
  const keys = ['z', 'w', 'h', 'x', 'y', 'p'] as const;
  for (let i = 0; i + 1 < full.length; i++) {
    const a = full[Math.max(0, i - 1)]!;
    const b = full[i]!;
    const c = full[i + 1]!;
    const d = full[Math.min(full.length - 1, i + 2)]!;
    for (let k = 0; k < steps; k++) {
      const t = k / steps;
      const s = { ...b };
      for (const key of keys) {
        // Slopes that depend on the distances, so uneven sections don't overshoot.
        const slope = (p: Required<Section>, q: Required<Section>) =>
          p === q || p.z === q.z ? 0 : (q[key] - p[key]) / (q.z - p.z);
        const mid = slope(b, c);
        const limit = (m: number) =>
          m * mid <= 0 ? 0 : Math.sign(mid) * Math.min(Math.abs(m), Math.abs(mid) * 2.5);
        const m1 = key === 'z' ? 1 : limit((slope(a, b) + mid) / (a === b ? 1 : 2));
        const m2 = key === 'z' ? 1 : limit((mid + slope(c, d)) / (c === d ? 1 : 2));
        const h = c.z - b.z;
        const t2 = t * t;
        const t3 = t2 * t;
        s[key] =
          (2 * t3 - 3 * t2 + 1) * b[key] +
          (t3 - 2 * t2 + t) * h * m1 +
          (-2 * t3 + 3 * t2) * c[key] +
          (t3 - t2) * h * m2;
      }
      s.w = Math.max(0.001, s.w);
      s.h = Math.max(0.001, s.h);
      out.push(s);
    }
  }
  out.push(full.at(-1)!);
  return out;
}

function matrix([rx, ry, rz]: V3): number[] {
  const [cx, sx, cy, sy, cz, sz] = [
    Math.cos(rx),
    Math.sin(rx),
    Math.cos(ry),
    Math.sin(ry),
    Math.cos(rz),
    Math.sin(rz),
  ];
  // Z * Y * X
  return [
    cz * cy,
    cz * sy * sx - sz * cx,
    cz * sy * cx + sz * sx,
    sz * cy,
    sz * sy * sx + cz * cx,
    sz * sy * cx - cz * sx,
    -sy,
    cy * sx,
    cy * cx,
  ];
}
