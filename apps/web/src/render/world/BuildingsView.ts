import type { ShadowGenerator } from '@babylonjs/core/Lights/Shadows/shadowGenerator';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { Scene } from '@babylonjs/core/scene';
import type { BuildingId, GameData } from '@frontier/game-data';
import {
  footprintSize,
  terrainHeightAt,
  type BuildingView,
  type Rotation,
  type World,
} from '@frontier/simulation';
import {
  buildingModel,
  cropLook,
  modelKey,
  siteStage,
  statusMarker,
  type BuildingModelSpec,
} from './buildingModels';
import { hexToRgb } from './palette';

export interface GhostSpec {
  type: BuildingId;
  x: number;
  z: number;
  rotation: Rotation;
  valid: boolean;
}

interface Entry {
  key: string;
  mesh: Mesh;
}

/**
 * Renders the settlement's buildings and the placement ghost. Meshes are rebuilt only
 * when what they show changes (type, level, construction stage or status marker).
 */
export class BuildingsView {
  private readonly entries = new Map<number, Entry>();
  private readonly material: StandardMaterial;
  private readonly ghostMaterial: StandardMaterial;
  private ghost: { key: string; mesh: Mesh } | null = null;
  private shadows: ShadowGenerator | null = null;

  constructor(
    private readonly scene: Scene,
    private readonly world: World,
    private readonly data: GameData,
  ) {
    this.material = new StandardMaterial('building-mat', scene);
    this.material.specularColor = Color3.Black();
    this.material.backFaceCulling = false;
    this.ghostMaterial = new StandardMaterial('building-ghost-mat', scene);
    this.ghostMaterial.specularColor = Color3.Black();
    this.ghostMaterial.alpha = 0.55;
  }

  /** Registers current and future building meshes as shadow casters (null to stop). */
  setShadowGenerator(shadows: ShadowGenerator | null): void {
    this.shadows = shadows;
    if (shadows) for (const { mesh } of this.entries.values()) shadows.addShadowCaster(mesh, false);
  }

  sync(buildings: readonly BuildingView[]): void {
    const seen = new Set<number>();
    for (const building of buildings) {
      if (building.type === 'camp') continue; // drawn by the world view
      seen.add(building.id);
      const spec = this.specFor(building);
      const key = modelKey(spec);
      const existing = this.entries.get(building.id);
      if (existing?.key === key) continue;
      existing?.mesh.dispose();
      const mesh = this.createMesh(`building-${building.id}`, spec, building, this.material);
      mesh.freezeWorldMatrix();
      this.shadows?.addShadowCaster(mesh, false);
      this.entries.set(building.id, { key, mesh });
    }
    for (const [id, entry] of this.entries) {
      if (seen.has(id)) continue;
      entry.mesh.dispose();
      this.entries.delete(id);
    }
  }

  /** Shows a translucent preview of a building about to be placed (null hides it). */
  setGhost(ghost: GhostSpec | null): void {
    if (!ghost) {
      this.ghost?.mesh.setEnabled(false);
      return;
    }
    const def = this.data.buildings[ghost.type];
    const spec: BuildingModelSpec = {
      type: ghost.type,
      width: def.footprint.width,
      depth: def.footprint.depth,
      level: 1,
      site: null,
      marker: null,
    };
    const key = modelKey(spec);
    if (this.ghost?.key !== key) {
      this.ghost?.mesh.dispose();
      const mesh = this.createMesh('building-ghost', spec, ghost, this.ghostMaterial);
      this.ghost = { key, mesh };
    } else {
      this.position(this.ghost.mesh, ghost);
    }
    this.ghostMaterial.emissiveColor = ghost.valid
      ? new Color3(0.1, 0.35, 0.12)
      : new Color3(0.5, 0.08, 0.05);
    this.ghost.mesh.setEnabled(true);
  }

  dispose(): void {
    for (const { mesh } of this.entries.values()) mesh.dispose();
    this.entries.clear();
    this.ghost?.mesh.dispose();
    this.material.dispose();
    this.ghostMaterial.dispose();
  }

  private specFor(building: BuildingView): BuildingModelSpec {
    const def = this.data.buildings[building.type];
    return {
      type: building.type,
      width: def.footprint.width,
      depth: def.footprint.depth,
      level: building.level,
      site: building.construction
        ? siteStage(building.construction.progress, building.construction.required)
        : null,
      marker: statusMarker(building.status),
      ...(building.farm
        ? {
            crop:
              building.farm.stage === 'growing' || building.farm.stage === 'ripe'
                ? cropLook(
                    hexToRgb(this.data.crops[building.farm.crop].colors.young),
                    hexToRgb(this.data.crops[building.farm.crop].colors.ripe),
                    building.farm.progress,
                    building.farm.stage === 'ripe',
                  )
                : null,
          }
        : {}),
      ...(building.herd ? { animals: building.herd.animals } : {}),
    };
  }

  private createMesh(
    name: string,
    spec: BuildingModelSpec,
    placed: { type: BuildingId; x: number; z: number; rotation: Rotation },
    material: StandardMaterial,
  ): Mesh {
    const mesh = new Mesh(name, this.scene);
    buildingModel(spec).applyToMesh(mesh);
    mesh.material = material;
    mesh.isPickable = false;
    mesh.receiveShadows = true;
    this.position(mesh, placed);
    return mesh;
  }

  /** Centres a mesh on its footprint, on the highest ground under it, turned to face. */
  private position(
    mesh: Mesh,
    placed: { type: BuildingId; x: number; z: number; rotation: Rotation },
  ): void {
    const { w, d } = footprintSize(this.data.buildings[placed.type], placed.rotation);
    let top = -Infinity;
    for (let j = 0; j <= d; j++) {
      for (let i = 0; i <= w; i++) {
        const x = Math.min(this.world.size, placed.x + i);
        const z = Math.min(this.world.size, placed.z + j);
        top = Math.max(top, terrainHeightAt(this.world, x, z));
      }
    }
    mesh.position.set(placed.x + w / 2, top, placed.z + d / 2);
    mesh.rotation.y = (placed.rotation * Math.PI) / 2;
  }
}
