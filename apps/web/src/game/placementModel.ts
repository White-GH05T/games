import type { AgeId, BuildingDef, BuildingId, GameData } from '@frontier/game-data';
import {
  buildOccupancy,
  checkPlacement,
  footprintSize,
  remainingIn,
  siteValue,
  territoryOf,
  type BuildingView,
  type PlacementContext,
  type PlacementResult,
  type Rotation,
  type Territory,
  type World,
} from '@frontier/simulation';
import type { TileRect } from '../render/world/FootprintMarker';

/** A tile where the building being placed would fit, and how good a spot it is. */
export interface SuitableTile {
  readonly x: number;
  readonly z: number;
  /** In (0, 1]: 1 is the best spot in view. */
  readonly strength: number;
}

/**
 * What the client knows of the settlement, enough to run the simulation's own placement
 * check locally for a live preview. The simulation still decides when the order arrives.
 */
export class SettlementModel {
  occupancy: Int32Array;
  private buildings: readonly BuildingView[] = [];
  private nodes: Readonly<Record<number, number>> = {};
  /** Explored tiles; until set, all land counts as explored. */
  private explored: Uint8Array | null = null;
  /** The settlement's land, as claimed by the buildings last set. */
  territory: Territory;

  constructor(
    readonly world: World,
    readonly data: GameData,
    public age: AgeId,
  ) {
    this.occupancy = new Int32Array(world.size * world.size);
    this.territory = territoryOf(world, data, []);
  }

  /** Uses the fog of war (shared, updated in place) in placement checks. */
  setExplored(explored: Uint8Array): void {
    this.explored = explored;
  }

  setBuildings(buildings: readonly BuildingView[]): void {
    this.buildings = buildings;
    this.occupancy = buildOccupancy(this.world.size, buildings, this.data);
    this.territory = territoryOf(this.world, this.data, buildings);
  }

  /** Merges changed node amounts into what is known (deltas only carry changes). */
  updateNodes(changes: Readonly<Record<number, number>>): Readonly<Record<number, number>> {
    this.nodes = { ...this.nodes, ...changes };
    return this.nodes;
  }

  remaining(nodeId: number): number {
    return remainingIn(this.world, this.nodes, nodeId);
  }

  /** The context the simulation's placement functions take, from what the client knows. */
  context(): PlacementContext {
    return {
      world: this.world,
      data: this.data,
      age: this.age,
      occupancy: this.occupancy,
      nodeRemaining: (id) => this.remaining(id),
      ...(this.explored ? { explored: (tile: number) => this.explored?.[tile] === 1 } : {}),
      claimed: (tile: number) => this.territory.mask[tile] === 1,
    };
  }

  check(type: BuildingId, x: number, z: number, rotation: Rotation): PlacementResult {
    return checkPlacement(this.context(), type, x, z, rotation);
  }

  /**
   * Tiles within `radius` of a centre where pointing would place the building validly,
   * each with a strength in (0, 1]: for gathering buildings and fields, how good the spot
   * is (resources in reach, soil) relative to the best one shown; otherwise 1.
   */
  suitableTiles(
    type: BuildingId,
    rotation: Rotation,
    centre: { x: number; z: number },
    radius: number,
  ): SuitableTile[] {
    const def = this.data.buildings[type];
    const ctx = this.context();
    const graded = ['gather', 'farm'].includes(def.levels[0]?.production?.type ?? '');
    const found: { x: number; z: number; value: number }[] = [];
    const n = this.world.size;
    for (let tz = Math.max(0, centre.z - radius); tz <= Math.min(n - 1, centre.z + radius); tz++) {
      for (
        let tx = Math.max(0, centre.x - radius);
        tx <= Math.min(n - 1, centre.x + radius);
        tx++
      ) {
        const dx = tx - centre.x;
        const dz = tz - centre.z;
        if (dx * dx + dz * dz > radius * radius) continue;
        const anchor = anchorAt(def, rotation, tx, tz);
        if (!checkPlacement(ctx, type, anchor.x, anchor.z, rotation).ok) continue;
        const value = graded ? siteValue(ctx, type, anchor.x, anchor.z, rotation) : 1;
        found.push({ x: tx, z: tz, value });
      }
    }
    const best = Math.max(1, ...found.map((f) => f.value));
    return found.map(({ x, z, value }) => ({
      x,
      z,
      strength: graded ? 0.25 + 0.75 * (value / best) : 1,
    }));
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
