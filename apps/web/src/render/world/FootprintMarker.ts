import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { CreateLines } from '@babylonjs/core/Meshes/Builders/linesBuilder';
import type { LinesMesh } from '@babylonjs/core/Meshes/linesMesh';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { Scene } from '@babylonjs/core/scene';
import { terrainHeightAt, type World } from '@frontier/simulation';

/** A rectangle of tiles: top-left tile and size. */
export interface TileRect {
  x: number;
  z: number;
  w: number;
  d: number;
}

export type MarkerTone = 'hover' | 'select' | 'valid' | 'invalid';

const TONES: Record<MarkerTone, { fill: Color3; line: Color3; alpha: number }> = {
  hover: { fill: new Color3(1, 0.85, 0.45), line: new Color3(1, 0.9, 0.55), alpha: 0.2 },
  select: { fill: new Color3(1, 0.85, 0.45), line: new Color3(1, 0.92, 0.6), alpha: 0.32 },
  valid: { fill: new Color3(0.35, 0.95, 0.45), line: new Color3(0.5, 1, 0.55), alpha: 0.32 },
  invalid: { fill: new Color3(1, 0.3, 0.25), line: new Color3(1, 0.4, 0.35), alpha: 0.36 },
};

const LIFT = 0.05;
const WATER_OFFSET = 0.02;

/** Height for an overlay on the tile grid at (cx, cz): just above the ground or water. */
export function overlayHeight(world: World, cx: number, cz: number): number {
  const n = world.size;
  const tx = Math.min(n - 1, Math.max(0, Math.floor(cx)));
  const tz = Math.min(n - 1, Math.max(0, Math.floor(cz)));
  const water = world.waterSurface[tz * n + tx] as number;
  return water >= 0
    ? water * world.heightScale + WATER_OFFSET + LIFT
    : terrainHeightAt(world, cx, cz) + LIFT;
}
/** Extra lift for markers around buildings: their slabs rise up to ~0.11 above the ground. */
const RAISED_LIFT = 0.09;

/** A translucent tile-rectangle overlay that follows the terrain, with an outline. */
export class FootprintMarker {
  private readonly mesh: Mesh;
  private readonly material: StandardMaterial;
  private outline: LinesMesh | null = null;
  private tone: MarkerTone = 'hover';

  constructor(
    private readonly scene: Scene,
    private readonly world: World,
    name: string,
  ) {
    this.mesh = new Mesh(name, scene);
    this.material = new StandardMaterial(`${name}-mat`, scene);
    this.material.disableLighting = true;
    this.material.backFaceCulling = false;
    this.material.zOffset = -2;
    this.mesh.material = this.material;
    this.mesh.isPickable = false;
    this.mesh.setEnabled(false);
    this.applyTone('hover');
  }

  /**
   * Shows the marker over `rect`. `raised` lifts it above a building's foundation slab so
   * it stays visible around buildings.
   */
  show(rect: TileRect | null, tone: MarkerTone = 'hover', raised = false): void {
    if (!rect) {
      this.mesh.setEnabled(false);
      this.outline?.setEnabled(false);
      return;
    }
    if (tone !== this.tone) this.applyTone(tone);
    const { x, z, w, d } = rect;
    const extra = raised ? RAISED_LIFT : 0;
    const height = (cx: number, cz: number) => this.heightAt(cx, cz) + extra;

    const positions: number[] = [];
    const indices: number[] = [];
    const normals: number[] = [];
    for (let j = 0; j <= d; j++) {
      for (let i = 0; i <= w; i++) {
        positions.push(x + i, height(x + i, z + j), z + j);
        normals.push(0, 1, 0);
      }
    }
    const row = w + 1;
    for (let j = 0; j < d; j++) {
      for (let i = 0; i < w; i++) {
        const a = j * row + i;
        indices.push(a + 1, a + row + 1, a + row, a, a + 1, a + row);
      }
    }
    const vd = new VertexData();
    vd.positions = positions;
    vd.indices = indices;
    vd.normals = normals;
    vd.applyToMesh(this.mesh, true);
    this.mesh.refreshBoundingInfo();
    this.mesh.setEnabled(true);

    const loop: Vector3[] = [];
    const edge = (fromX: number, fromZ: number, dx: number, dz: number, steps: number) => {
      for (let k = 0; k < steps; k++) {
        const px = fromX + dx * k;
        const pz = fromZ + dz * k;
        loop.push(new Vector3(px, height(px, pz) + 0.01, pz));
      }
    };
    edge(x, z, 1, 0, w);
    edge(x + w, z, 0, 1, d);
    edge(x + w, z + d, -1, 0, w);
    edge(x, z + d, 0, -1, d);
    loop.push(loop[0] as Vector3);
    this.outline?.dispose();
    this.outline = CreateLines(`${this.mesh.name}-outline`, { points: loop }, this.scene);
    this.outline.color = TONES[this.tone].line;
    this.outline.isPickable = false;
  }

  dispose(): void {
    this.outline?.dispose();
    this.mesh.dispose();
    this.material.dispose();
  }

  private heightAt(cx: number, cz: number): number {
    return overlayHeight(this.world, cx, cz);
  }

  private applyTone(tone: MarkerTone): void {
    this.tone = tone;
    const t = TONES[tone];
    this.material.emissiveColor = t.fill;
    this.material.alpha = t.alpha;
    if (this.outline) this.outline.color = t.line;
  }
}
