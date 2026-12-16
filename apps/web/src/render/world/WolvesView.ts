import '@babylonjs/core/Meshes/thinInstanceMesh';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Matrix, Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { ShadowGenerator } from '@babylonjs/core/Lights/Shadows/shadowGenerator';
import type { Scene } from '@babylonjs/core/scene';
import {
  positionAt,
  segmentAt,
  terrainHeightAt,
  type PackView,
  type World,
} from '@frontier/simulation';
import { box, mergeParts, type Part } from './models';
import type { Rgb } from './palette';

const FUR: Rgb = [0.42, 0.4, 0.38];
const DARK_FUR: Rgb = [0.27, 0.25, 0.24];
const PALE: Rgb = [0.62, 0.59, 0.55];
/** Drawn a little larger than life, like the survivors, to read from the strategy camera. */
const SCALE = 1.3;

/** Where each wolf trots relative to the pack's position (tiles: across, behind). */
const FORMATION: readonly (readonly [number, number])[] = [
  [0, 0],
  [-0.45, -0.55],
  [0.45, -0.6],
  [0, -1.1],
  [-0.6, -1.3],
  [0.6, -1.35],
];

/** One wolf, facing +z: body, head and snout, ears, tail and four legs. */
function wolfParts(): Part[] {
  const parts: Part[] = [
    { data: box(0.16, 0.15, 0.46), color: FUR, at: [0, 0.26, 0] },
    { data: box(0.17, 0.14, 0.16), color: PALE, at: [0, 0.25, 0.17] },
    { data: box(0.12, 0.12, 0.13), color: FUR, at: [0, 0.34, 0.3] },
    { data: box(0.07, 0.06, 0.1), color: DARK_FUR, at: [0, 0.31, 0.4] },
    { data: box(0.03, 0.06, 0.03), color: DARK_FUR, at: [-0.04, 0.42, 0.28] },
    { data: box(0.03, 0.06, 0.03), color: DARK_FUR, at: [0.04, 0.42, 0.28] },
    { data: box(0.05, 0.05, 0.2), color: DARK_FUR, at: [0, 0.27, -0.3], rotation: [0.6, 0, 0] },
  ];
  for (const [x, z] of [
    [-0.05, 0.16],
    [0.05, 0.16],
    [-0.05, -0.16],
    [0.05, -0.16],
  ] as const) {
    parts.push({ data: box(0.04, 0.2, 0.04), color: DARK_FUR, at: [x, 0.1, z] });
  }
  return parts;
}

/**
 * Draws the wolf packs out hunting, each wolf a thin instance of one small mesh. Packs
 * trot along their routes in a loose file, positions interpolated at the fractional tick.
 */
export class WolvesView {
  private readonly mesh: Mesh;
  private readonly material: StandardMaterial;
  private packs: PackView[] = [];
  private matrices = new Float32Array(16 * 8);
  private readonly lastHeading = new Map<number, number>();
  private time = 0;
  private readonly q = new Quaternion();
  private readonly v = new Vector3();
  private readonly s = new Vector3(SCALE, SCALE, SCALE);
  private readonly m = new Matrix();

  constructor(
    scene: Scene,
    private readonly world: World,
  ) {
    this.material = new StandardMaterial('wolf-mat', scene);
    this.material.specularColor = Color3.Black();
    this.mesh = new Mesh('wolf', scene);
    mergeParts(wolfParts()).applyToMesh(this.mesh);
    this.mesh.material = this.material;
    this.mesh.isPickable = false;
    this.mesh.alwaysSelectAsActiveMesh = true;
    this.mesh.thinInstanceSetBuffer('matrix', new Float32Array(0), 16, false);
  }

  sync(packs: readonly PackView[]): void {
    this.packs = [...packs];
    const live = new Set(packs.map((p) => p.id));
    for (const id of this.lastHeading.keys()) if (!live.has(id)) this.lastHeading.delete(id);
  }

  setShadowGenerator(shadows: ShadowGenerator | null): void {
    shadows?.addShadowCaster(this.mesh, false);
  }

  /**
   * Draws the packs at `tick`. With `seen`, only packs at a spot someone can see (tile
   * coordinates) are drawn: wolves out in the fog of war stay hidden.
   */
  update(tick: number, dt: number, seen?: (x: number, z: number) => boolean): void {
    this.time += dt;
    const total = this.packs.reduce((n, p) => n + Math.min(p.size, FORMATION.length), 0);
    if (this.matrices.length < total * 16) this.matrices = new Float32Array(total * 32);
    let i = 0;
    for (const pack of this.packs) {
      const at = pack.route ? positionAt(pack.route, tick) : { x: pack.x, z: pack.z };
      if (seen && !seen(at.x / 1000, at.z / 1000)) continue;
      const moving = pack.route !== null && segmentAt(pack.route, tick) >= 0;
      const yaw = this.heading(pack, tick);
      const sin = Math.sin(yaw);
      const cos = Math.cos(yaw);
      for (let w = 0; w < Math.min(pack.size, FORMATION.length); w++) {
        const [across, behind] = FORMATION[w] as readonly [number, number];
        const x = at.x / 1000 + across * cos + behind * sin;
        const z = at.z / 1000 - across * sin + behind * cos;
        // A trotting bob while on the move.
        const bob = moving ? Math.abs(Math.sin(this.time * 9 + w * 1.7)) * 0.04 : 0;
        Quaternion.RotationYawPitchRollToRef(yaw, 0, 0, this.q);
        this.v.set(x, terrainHeightAt(this.world, x, z) + bob, z);
        Matrix.ComposeToRef(this.s, this.q, this.v, this.m);
        this.m.copyToArray(this.matrices, i * 16);
        i++;
      }
    }
    this.mesh.thinInstanceSetBuffer('matrix', this.matrices.subarray(0, i * 16), 16, false);
  }

  dispose(): void {
    this.mesh.dispose();
    this.material.dispose();
  }

  private heading(pack: PackView, tick: number): number {
    if (pack.route) {
      const seg = segmentAt(pack.route, tick);
      if (seg >= 0) {
        const p = pack.route.points;
        const dx = (p[seg * 2 + 2] as number) - (p[seg * 2] as number);
        const dz = (p[seg * 2 + 3] as number) - (p[seg * 2 + 1] as number);
        if (dx !== 0 || dz !== 0) {
          const heading = Math.atan2(dx, dz);
          this.lastHeading.set(pack.id, heading);
          return heading;
        }
      }
    }
    return this.lastHeading.get(pack.id) ?? 0;
  }
}
