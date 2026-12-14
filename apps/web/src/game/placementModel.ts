import type { AgeId, BuildingDef, BuildingId, GameData } from '@frontier/game-data';
import {
  buildOccupancy,
  checkPlacement,
  footprintSize,
  remainingIn,
  type BuildingView,
  type PlacementResult,
  type Rotation,
  type World,
} from '@frontier/simulation';
import type { TileRect } from '../render/world/FootprintMarker';

/**
 * What the client knows of the settlement, enough to run the simulation's own placement
 * check locally for a live preview. The simulation still decides when the order arrives.
 */
export class SettlementModel {
  occupancy: Int32Array;
  private buildings: readonly BuildingView[] = [];
  private nodes: Readonly<Record<number, number>> = {};

  constructor(
    readonly world: World,
    readonly data: GameData,
    public age: AgeId,
  ) {
    this.occupancy = new Int32Array(world.size * world.size);
  }

  setBuildings(buildings: readonly BuildingView[]): void {
    this.buildings = buildings;
    this.occupancy = buildOccupancy(this.world.size, buildings, this.data);
  }

  /** Merges changed node amounts into what is known (deltas only carry changes). */
  updateNodes(changes: Readonly<Record<number, number>>): Readonly<Record<number, number>> {
    this.nodes = { ...this.nodes, ...changes };
    return this.nodes;
  }

  remaining(nodeId: number): number {
    return remainingIn(this.world, this.nodes, nodeId);
  }

  check(type: BuildingId, x: number, z: number, rotation: Rotation): PlacementResult {
    return checkPlacement(
      {
        world: this.world,
        data: this.data,
        age: this.age,
        occupancy: this.occupancy,
        nodeRemaining: (id) => this.remaining(id),
      },
      type,
      x,
      z,
      rotation,
    );
  }

  buildingAtTile(tile: number): BuildingView | undefined {
    const id = this.occupancy[tile] ?? 0;
    return id === 0 ? undefined : this.buildings.find((b) => b.id === id);
  }

  building(id: number): BuildingView | undefined {
    return this.buildings.find((b) => b.id === id);
  }

  rectOf(building: Pick<BuildingView, 'type' | 'x' | 'z' | 'rotation'>): TileRect {
    const { w, d } = footprintSize(this.data.buildings[building.type], building.rotation);
    return { x: building.x, z: building.z, w, d };
  }

  /** Nodes not to draw: emptied ones, and any a building stands on. */
  hiddenNodes(): Set<number> {
    const hidden = new Set<number>();
    for (const [id, left] of Object.entries(this.nodes)) if (left <= 0) hidden.add(Number(id));
    const n = this.world.size;
    for (let tile = 0; tile < n * n; tile++) {
      if (this.occupancy[tile] === 0) continue;
      const node = this.world.nodeAt[tile] as number;
      if (node >= 0) hidden.add(node);
    }
    return hidden;
  }
}

/**
 * Top-left tile of a footprint centred (as near as whole tiles allow) on the tile under
 * the pointer.
 */
export function anchorAt(
  def: BuildingDef,
  rotation: Rotation,
  tileX: number,
  tileZ: number,
): { x: number; z: number } {
  const { w, d } = footprintSize(def, rotation);
  return { x: tileX - Math.floor((w - 1) / 2), z: tileZ - Math.floor((d - 1) / 2) };
}

export const nextRotation = (rotation: Rotation): Rotation => ((rotation + 1) % 4) as Rotation;
