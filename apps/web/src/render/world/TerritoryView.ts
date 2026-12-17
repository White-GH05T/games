import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { Scene } from '@babylonjs/core/scene';
import type { World } from '@frontier/simulation';
import { overlayHeight } from './FootprintMarker';

const COLOR = [0.98, 0.78, 0.36] as const;
/** Opacity normally, and while a building is being placed. */
const ALPHA = 0.55;
const STRONG_ALPHA = 0.9;
/** Width of the border band, inside the claimed tiles. */
const WIDTH = 0.26;

/** The sides of a tile, as (neighbour offset, band corners relative to the tile). */
const SIDES = [
  // West, east, north (−z), south (+z).
  {
    dx: -1,
    dz: 0,
    corners: [
      [0, 0],
      [WIDTH, 0],
      [WIDTH, 1],
      [0, 1],
    ],
  },
  {
    dx: 1,
    dz: 0,
    corners: [
      [1 - WIDTH, 0],
      [1, 0],
      [1, 1],
      [1 - WIDTH, 1],
    ],
  },
  {
    dx: 0,
    dz: -1,
    corners: [
      [0, 0],
      [1, 0],
      [1, WIDTH],
      [0, WIDTH],
    ],
  },
  {
    dx: 0,
    dz: 1,
    corners: [
      [0, 1 - WIDTH],
      [1, 1 - WIDTH],
      [1, 1],
      [0, 1],
    ],
  },
] as const;

/**
 * Quads for a band along every edge between claimed and unclaimed land (or the map's
 * edge), on the inside of the claimed tiles. Pure, for testing.
 */
export function borderBands(
  mask: Uint8Array,
  size: number,
): { x: number; z: number; corners: readonly (readonly [number, number])[] }[] {
  const bands: { x: number; z: number; corners: readonly (readonly [number, number])[] }[] = [];
  for (let z = 0; z < size; z++) {
    for (let x = 0; x < size; x++) {
      if (mask[z * size + x] !== 1) continue;
      for (const side of SIDES) {
        const nx = x + side.dx;
        const nz = z + side.dz;
        const inside = nx >= 0 && nz >= 0 && nx < size && nz < size;
        if (inside && mask[nz * size + nx] === 1) continue;
        bands.push({ x, z, corners: side.corners });
      }
    }
  }
  return bands;
}

/** A golden band along the edge of the settlement's territory. */
export class TerritoryView {
  private readonly mesh: Mesh;
  private readonly material: StandardMaterial;
  private key = '';

  constructor(
    scene: Scene,
    private readonly world: World,
  ) {
    this.mesh = new Mesh('territory-border', scene);
    this.material = new StandardMaterial('territory-border-mat', scene);
    this.material.disableLighting = true;
    this.material.emissiveColor = new Color3(COLOR[0], COLOR[1], COLOR[2]);
    this.material.backFaceCulling = false;
    this.material.zOffset = -1;
    this.material.alpha = ALPHA;
    this.mesh.material = this.material;
    this.mesh.isPickable = false;
    this.mesh.setEnabled(false);
  }

  /** Redraws the border for a territory, identified by `key` (nothing to do if unchanged). */
  setTerritory(mask: Uint8Array, key: string): void {
    if (key === this.key) return;
    this.key = key;
    const positions: number[] = [];
    const normals: number[] = [];
    const indices: number[] = [];
    for (const { x, z, corners } of borderBands(mask, this.world.size)) {
      const base = positions.length / 3;
      for (const [cx, cz] of corners) {
        positions.push(x + cx, overlayHeight(this.world, x + cx, z + cz), z + cz);
        normals.push(0, 1, 0);
      }
      indices.push(base, base + 2, base + 1, base, base + 3, base + 2);
    }
    if (indices.length === 0) {
      this.mesh.setEnabled(false);
      return;
    }
    const vd = new VertexData();
    vd.positions = positions;
    vd.normals = normals;
    vd.indices = indices;
    vd.applyToMesh(this.mesh, true);
    this.mesh.refreshBoundingInfo();
    this.mesh.setEnabled(true);
  }

  /** Makes the border stand out, while a building is being placed. */
  setEmphasis(strong: boolean): void {
    this.material.alpha = strong ? STRONG_ALPHA : ALPHA;
  }

  dispose(): void {
    this.mesh.dispose();
    this.material.dispose();
  }
}
