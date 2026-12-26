import type { Material } from '@babylonjs/core/Materials/material';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { Scene } from '@babylonjs/core/scene';
import { batch, setPose, show, type Batch } from './effects';
import { mix, rgb, type Rgb } from './geo';
import { World, noise, type Island } from './world';

/** Turns the land of a mission into meshes: rock, grass, beaches, trees and shallow water. */

const SAND = rgb('#c3ac7e');
const GRASS = rgb('#5b6f3c');
const FOREST = rgb('#37502c');
const ROCK = rgb('#79726a');
const PALE = rgb('#a39b90');
const SNOW = rgb('#e6eaee');

export interface Land {
  dispose(): void;
}

function landColor(h: number, steep: number, x: number, z: number, high: number): Rgb {
  const n = noise(x / 46, z / 46);
  const fine = noise(x / 13, z / 13);
  let c = mix(GRASS, FOREST, Math.min(1, Math.max(0, (n - 0.3) * 2.2)));
  const rocky = Math.min(
    1,
    Math.max(0, (steep - 0.52) * 2.6 + (h / high - 0.55) * 1.2 + (fine - 0.5) * 0.5),
  );
  c = mix(c, mix(ROCK, PALE, fine), rocky);
  const snowy = Math.min(1, Math.max(0, (h - 150) / 40 - steep * 0.5));
  c = mix(c, SNOW, snowy);
  return mix(SAND, c, Math.min(1, Math.max(0, (h - 3.2 - n * 3) / 3)));
}

/** A square patch of ground, `n` steps wide, without the parts that are deep under water. */
function patch(
  scene: Scene,
  name: string,
  x0: number,
  z0: number,
  w: number,
  d: number,
  step: number,
  height: (x: number, z: number) => number,
  high: number,
): Mesh {
  const nx = Math.ceil(w / step);
  const nz = Math.ceil(d / step);
  const pos: number[] = [];
  const col: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  const hs: number[] = [];
  for (let j = 0; j <= nz; j++)
    for (let i = 0; i <= nx; i++) hs.push(height(x0 + i * step, z0 + j * step));
  const at = (i: number, j: number) =>
    hs[Math.min(nz, Math.max(0, j)) * (nx + 1) + Math.min(nx, Math.max(0, i))]!;
  for (let j = 0; j <= nz; j++)
    for (let i = 0; i <= nx; i++) {
      const x = x0 + i * step;
      const z = z0 + j * step;
      const h = at(i, j);
      const steep =
        Math.hypot(at(i + 1, j) - at(i - 1, j), at(i, j + 1) - at(i, j - 1)) / (2 * step);
      pos.push(x, h, z);
      uv.push(x / 42, z / 42);
      col.push(...landColor(h, steep, x, z, high), 1);
    }
  for (let j = 0; j < nz; j++)
    for (let i = 0; i < nx; i++) {
      if (Math.max(at(i, j), at(i + 1, j), at(i, j + 1), at(i + 1, j + 1)) < -3) continue;
      const a = j * (nx + 1) + i;
      idx.push(a, a + 1, a + nx + 2, a, a + nx + 2, a + nx + 1);
    }
  const normals: number[] = [];
  VertexData.ComputeNormals(pos, idx, normals);
  if (normals[1]! < 0 || normals.some((v, i) => i % 3 === 1 && v < -0.5)) {
    for (let i = 0; i < idx.length; i += 3) [idx[i + 1], idx[i + 2]] = [idx[i + 2]!, idx[i + 1]!];
    VertexData.ComputeNormals(pos, idx, normals);
  }
  const data = new VertexData();
  Object.assign(data, { positions: pos, indices: idx, normals, colors: col, uvs: uv });
  const mesh = new Mesh(name, scene);
  data.applyToMesh(mesh);
  mesh.isPickable = false;
  mesh.hasVertexAlpha = false;
  return mesh;
}

/** Light water and a line of surf around an island. */
function surf(scene: Scene, i: Island): Mesh {
  const pos: number[] = [];
  const col: number[] = [];
  const idx: number[] = [];
  const normals: number[] = [];
  const steps = 96;
  const rings = [
    [-7, 0.9, 1],
    [1, 0.75, 1],
    [6, 0.3, 0.45],
    [24, 0.3, 0],
    [66, 0, 0],
  ] as const;
  for (let k = 0; k <= steps; k++) {
    const a = (k / steps) * Math.PI * 2;
    const [sx, sz] = [Math.sin(a), Math.cos(a)];
    let shore = i.r * 1.3;
    while (shore > 10 && World.islandHeight(i, i.x + sx * shore, i.z + sz * shore) < 0.4)
      shore -= 4;
    for (const [out, alpha, white] of rings) {
      const wave = out > 0 ? 1 + 0.5 * noise(k * 0.7, out) : 1;
      pos.push(i.x + sx * (shore + out * wave), 0.55, i.z + sz * (shore + out * wave));
      normals.push(0, 1, 0);
      const c = mix([0.2, 0.55, 0.56], [0.93, 0.96, 0.96], white);
      col.push(...c, alpha);
    }
  }
  const n = rings.length;
  for (let k = 0; k < steps; k++)
    for (let j = 0; j + 1 < n; j++) {
      const a = k * n + j;
      idx.push(a, a + 1, a + n, a + 1, a + n + 1, a + n);
    }
  const data = new VertexData();
  Object.assign(data, { positions: pos, indices: idx, normals, colors: col });
  const mesh = new Mesh('surf', scene);
  data.applyToMesh(mesh);
  mesh.isPickable = false;
  mesh.hasVertexAlpha = true;
  return mesh;
}

/** Two cones on a trunk: hundreds of these are drawn at once, so every side counts. */
function tree(scene: Scene): Mesh {
  const pos: number[] = [];
  const normals: number[] = [];
  const col: number[] = [];
  const cone = (y0: number, y1: number, r: number, sides: number, color: Rgb, top = 1.12) => {
    const lift = r / (y1 - y0);
    for (let k = 0; k < sides; k++) {
      const corner = (q: number, y: number, rad: number, light: number) => {
        const a = (q / sides) * Math.PI * 2;
        pos.push(Math.sin(a) * rad, y, Math.cos(a) * rad);
        normals.push(Math.sin(a), lift, Math.cos(a));
        col.push(color[0] * light, color[1] * light, color[2] * light, 1);
      };
      corner(k + 0.5, y1, 0, top);
      corner(k, y0, r, 0.82);
      corner(k + 1, y0, r, 0.82);
    }
  };
  cone(-1, 5, 0.55, 3, rgb('#4a3524'));
  cone(1.6, 6.6, 2.7, 6, rgb('#2b4629'));
  cone(4.4, 9.6, 1.9, 6, rgb('#33512f'));
  const data = new VertexData();
  Object.assign(data, {
    positions: pos,
    normals,
    colors: col,
    indices: Array.from({ length: pos.length / 3 }, (_, k) => k),
  });
  const mesh = new Mesh('tree', scene);
  data.applyToMesh(mesh);
  mesh.isPickable = false;
  return mesh;
}

function plant(b: Batch, world: World, cap: number): number {
  let n = 0;
  let s = 77;
  const r = () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
  const spots = world.islands.length ? world.islands : [];
  const areas = spots.map((i) => ({ x: i.x, z: i.z, w: i.r, d: i.r, flat: i.flat }));
  if (world.map === 'fjord')
    for (let k = 0; k < 6; k++) areas.push({ x: 20, z: 1410, w: 640, d: 820, flat: false });
  if (areas.length === 0) return 0;
  for (let tries = 0; tries < cap * 7 && n < cap; tries++) {
    const a = areas[tries % areas.length]!;
    const x = a.x + (r() * 2 - 1) * a.w;
    const z = a.z + (r() * 2 - 1) * a.d;
    const h = world.height(x, z);
    if (h < 6 || h > 135) continue;
    const steep = Math.abs(world.height(x + 6, z) - h) + Math.abs(world.height(x, z + 6) - h);
    const thick = noise(x / 60, z / 60);
    if (steep > 7 || thick < (a.flat ? 0.62 : 0.42)) continue;
    const size = 0.8 + r() * 0.9;
    setPose(b.matrices, n, x, h - 0.6, z, r() * 6, 0, 0, size, size * (0.85 + r() * 0.4), size);
    const v = 0.75 + r() * 0.5;
    b.colors!.set([v * (0.9 + r() * 0.25), v, v * 0.9, 1], n * 4);
    n++;
  }
  return n;
}

export function buildLand(
  scene: Scene,
  world: World,
  mats: { land: Material; surf: Material; tree: Material },
): Land {
  const meshes: Mesh[] = [];
  world.islands.forEach((i, k) => {
    const r = i.r * 1.2;
    const m = patch(
      scene,
      `island-${k}`,
      i.x - r,
      i.z - r,
      r * 2,
      r * 2,
      Math.max(8, i.r / 34),
      (x, z) => World.islandHeight(i, x, z),
      i.flat ? 60 : i.h,
    );
    m.material = mats.land;
    const s = surf(scene, i);
    s.material = mats.surf;
    meshes.push(m, s);
  });
  if (world.map === 'fjord') {
    const m = patch(scene, 'fjord', -680, 540, 1400, 1740, 15, World.fjordHeight, 210);
    m.material = mats.land;
    meshes.push(m);
  }
  const t = tree(scene);
  t.material = mats.tree;
  meshes.push(t);
  const forest = batch([t], 900, true);
  show(forest, plant(forest, world, 900));
  return {
    dispose() {
      for (const m of meshes) m.dispose();
    },
  };
}
