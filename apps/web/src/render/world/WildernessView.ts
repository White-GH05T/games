import '@babylonjs/core/Meshes/thinInstanceMesh';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Matrix, Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { Scene } from '@babylonjs/core/scene';
import { terrainHeightAt, type World } from '@frontier/simulation';
import { wildPineModel } from './models';
import { tileNoise } from './palette';
import { valueNoise } from './terrainGeometry';

/** How far the wilderness reaches beyond the map, in tiles. */
export const WILDERNESS_WIDTH = 56;
/** Grid spacing of the wilderness ground, in tiles. */
const STEP = 2;
/** Spacing of the wild pines, in tiles. */
const TREE_SPACING = 2;
/** Side of a square sector of wild pines drawn (and culled) as one mesh, in tiles. */
const SECTOR = 32;

/** Colour of the misty ground beyond the map; also used for the sky at the horizon. */
export const WILD_GROUND: readonly [number, number, number] = [0.15, 0.19, 0.17];

/**
 * The uncharted wilderness surrounding the playable map: a misty band of ground and dense,
 * dark conifers, so the world reads as a clearing in a vast forest rather than a board
 * floating in space. Never pickable, never part of the game.
 */
export class WildernessView {
  private readonly ground: Mesh;
  private readonly trees: Mesh[] = [];
  private readonly groundMat: StandardMaterial;
  private readonly treeMat: StandardMaterial;

  constructor(scene: Scene, world: World) {
    const n = world.size;
    const w = WILDERNESS_WIDTH;
    const lo = -w;
    const hi = n + w;
    // Ground: a grid over the whole square minus the map, its inner edge meeting the
    // map's edge heights and its outer parts rolling gently.
    const positions: number[] = [];
    const colors: number[] = [];
    const indices: number[] = [];
    const heightAt = (x: number, z: number) => {
      const cx = Math.min(n, Math.max(0, x));
      const cz = Math.min(n, Math.max(0, z));
      const edge = terrainHeightAt(world, cx, cz);
      const away = Math.hypot(x - cx, z - cz);
      const t = Math.min(1, away / 18);
      const roll = (valueNoise(x, z, 14, 11) - 0.5) * 3;
      // Dips a little at the seam so it never pokes through the map's edge.
      return edge * (1 - t) + (edge * 0.6 + roll) * t - 0.08;
    };
    const verts = Math.round((hi - lo) / STEP) + 1;
    for (let j = 0; j < verts; j++) {
      for (let i = 0; i < verts; i++) {
        const x = lo + i * STEP;
        const z = lo + j * STEP;
        positions.push(x, heightAt(x, z), z);
        const v = 0.8 + valueNoise(x, z, 8, 12) * 0.4;
        colors.push(WILD_GROUND[0] * v, WILD_GROUND[1] * v, WILD_GROUND[2] * v, 1);
      }
    }
    for (let j = 0; j < verts - 1; j++) {
      for (let i = 0; i < verts - 1; i++) {
        const x = lo + i * STEP;
        const z = lo + j * STEP;
        // Leave out cells that lie entirely inside the map.
        if (x >= 0 && z >= 0 && x + STEP <= n && z + STEP <= n) continue;
        const a = j * verts + i;
        const b = a + 1;
        const c = a + verts;
        const d = c + 1;
        indices.push(b, d, c, a, b, c);
      }
    }
    this.ground = new Mesh('wilderness-ground', scene);
    const vd = new VertexData();
    vd.positions = positions;
    vd.colors = colors;
    vd.indices = indices;
    const normals: number[] = [];
    VertexData.ComputeNormals(positions, indices, normals);
    vd.normals = normals;
    vd.applyToMesh(this.ground);
    this.groundMat = new StandardMaterial('wilderness-ground-mat', scene);
    this.groundMat.specularColor = Color3.Black();
    this.ground.material = this.groundMat;
    this.ground.isPickable = false;
    this.ground.receiveShadows = true;
    this.ground.freezeWorldMatrix();

    // Trees: a dense, irregular forest, thinning in clearings, in sectors so the ones
    // off screen are culled.
    const sectors = new Map<string, { matrices: number[]; tints: number[] }>();
    const m = new Matrix();
    const q = new Quaternion();
    const s = new Vector3();
    const p = new Vector3();
    for (let z = lo; z < hi; z += TREE_SPACING) {
      for (let x = lo; x < hi; x += TREE_SPACING) {
        const jx = x + (tileNoise(Math.round(x * 3), Math.round(z * 5)) - 0.5) * 1.4;
        const jz = z + (tileNoise(Math.round(x * 7), Math.round(z * 3)) - 0.5) * 1.4;
        // Not on the map itself, and not hugging its edge.
        const outside = Math.max(-jx, -jz, jx - n, jz - n);
        if (outside < 1.2) continue;
        if (valueNoise(jx, jz, 10, 13) < 0.3) continue; // clearings
        const k = 0.9 + tileNoise(Math.round(jx * 11), Math.round(jz * 13)) * 0.8;
        s.set(k, k * (0.9 + tileNoise(Math.round(jz * 5), Math.round(jx * 2)) * 0.5), k);
        Quaternion.RotationYawPitchRollToRef(jx * 1.7 + jz, 0, 0, q);
        p.set(jx, heightAt(jx, jz), jz);
        Matrix.ComposeToRef(s, q, p, m);
        const key = `${Math.floor(jx / SECTOR)},${Math.floor(jz / SECTOR)}`;
        let sector = sectors.get(key);
        if (!sector) sectors.set(key, (sector = { matrices: [], tints: [] }));
        for (let e = 0; e < 16; e++) sector.matrices.push(m.m[e] as number);
        // Darker and greyer the farther into the mist.
        const fade = Math.max(0.35, 1 - outside / (w * 0.9));
        const v = (0.6 + tileNoise(Math.round(jx * 3), Math.round(jz * 3)) * 0.3) * fade;
        sector.tints.push(v * 0.9, v, v * 0.95, 1);
      }
    }
    this.treeMat = new StandardMaterial('wilderness-tree-mat', scene);
    this.treeMat.specularColor = Color3.Black();
    for (const [key, sector] of sectors) {
      const mesh = new Mesh(`wilderness-trees-${key}`, scene);
      // Each sector owns its geometry: thin-instanced meshes must not share one.
      wildPineModel().applyToMesh(mesh);
      mesh.material = this.treeMat;
      mesh.isPickable = false;
      mesh.thinInstanceSetBuffer('matrix', Float32Array.from(sector.matrices), 16, true);
      mesh.thinInstanceSetBuffer('color', Float32Array.from(sector.tints), 4, true);
      mesh.thinInstanceRefreshBoundingInfo();
      this.trees.push(mesh);
    }
  }

  dispose(): void {
    this.ground.dispose();
    for (const mesh of this.trees) mesh.dispose();
    this.groundMat.dispose();
    this.treeMat.dispose();
  }
}
