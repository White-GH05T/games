import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { Scene } from '@babylonjs/core/scene';
import type { World } from '@frontier/simulation';
import type { SuitableTile } from '../../game/placementModel';
import { overlayHeight } from './FootprintMarker';

const COLOR = [0.35, 0.95, 0.45] as const;
/** Tile opacity for the weakest and the best spots. */
const MIN_ALPHA = 0.1;
const MAX_ALPHA = 0.42;
/** Gap at each tile edge, so neighbouring tiles read as a grid. */
const INSET = 0.06;

/** Green tiles over the ground showing where the building being placed fits, and how well. */
export class SuitabilityOverlay {
  private readonly mesh: Mesh;
  private readonly material: StandardMaterial;

  constructor(
    scene: Scene,
    private readonly world: World,
  ) {
    this.mesh = new Mesh('suitability-overlay', scene);
    this.material = new StandardMaterial('suitability-overlay-mat', scene);
    this.material.disableLighting = true;
    this.material.emissiveColor = Color3.White();
    this.material.backFaceCulling = false;
    this.material.zOffset = -1;
    this.mesh.material = this.material;
    this.mesh.hasVertexAlpha = true;
    this.mesh.isPickable = false;
    this.mesh.setEnabled(false);
  }

  show(tiles: readonly SuitableTile[] | null): void {
    if (!tiles || tiles.length === 0) {
      this.mesh.setEnabled(false);
      return;
    }
    const positions: number[] = [];
    const colors: number[] = [];
    const normals: number[] = [];
    const indices: number[] = [];
    for (const { x, z, strength } of tiles) {
      const alpha = MIN_ALPHA + (MAX_ALPHA - MIN_ALPHA) * strength;
      const base = positions.length / 3;
      for (const [cx, cz] of [
        [x + INSET, z + INSET],
        [x + 1 - INSET, z + INSET],
        [x + 1 - INSET, z + 1 - INSET],
        [x + INSET, z + 1 - INSET],
      ] as const) {
        positions.push(cx, overlayHeight(this.world, cx, cz), cz);
        colors.push(COLOR[0], COLOR[1], COLOR[2], alpha);
        normals.push(0, 1, 0);
      }
      indices.push(base, base + 2, base + 1, base, base + 3, base + 2);
    }
    const vd = new VertexData();
    vd.positions = positions;
    vd.colors = colors;
    vd.normals = normals;
    vd.indices = indices;
    vd.applyToMesh(this.mesh, true);
    this.mesh.refreshBoundingInfo();
    this.mesh.setEnabled(true);
  }

  dispose(): void {
    this.mesh.dispose();
    this.material.dispose();
  }
}
