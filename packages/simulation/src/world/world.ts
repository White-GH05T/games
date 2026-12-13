import {
  BIOME_IDS,
  type BiomeId,
  type NodeKindId,
  type PoiKindId,
  type WorldSizeId,
} from '@frontier/game-data';

/** A harvestable object placed by world generation (tree, boulder, ore vein, …). */
export interface ResourceNode {
  readonly id: number;
  readonly kind: NodeKindId;
  /** Tile coordinates. */
  readonly x: number;
  readonly z: number;
  /** Whole units available at generation time. */
  readonly amount: number;
  /** 0–255 deterministic value for visual variation (rotation, scale, offset). */
  readonly variant: number;
}

export interface PointOfInterest {
  readonly id: number;
  readonly kind: PoiKindId;
  readonly x: number;
  readonly z: number;
  readonly radius: number;
}

/**
 * The generated terrain of a world. Deterministic for (seed, size, generator version) and
 * immutable: gameplay changes (harvested trees, buildings) live in simulation state.
 *
 * Grids are row-major: tile (x, z) is at index `z * size + x`; corner (x, z) at
 * `z * (size + 1) + x`. Tile (x, z) covers world space [x, x+1] × [z, z+1].
 */
export interface World {
  readonly version: number;
  readonly seed: string;
  readonly sizeId: WorldSizeId;
  readonly size: number;
  /** World units of elevation per normalized height unit. */
  readonly heightScale: number;
  /** Normalized terrain elevation at tile corners, (size + 1)². */
  readonly corners: Float32Array;
  /** Normalized elevation per tile (mean of its corners). */
  readonly elevation: Float32Array;
  /** Index into BIOME_IDS per tile. */
  readonly biome: Uint8Array;
  /** 0–255 per tile. */
  readonly moisture: Uint8Array;
  /** 0–255 per tile (0 = coldest). */
  readonly temperature: Uint8Array;
  /** 0–100 per tile. */
  readonly fertility: Uint8Array;
  /** 1 where terrain allows building (biome and slope), ignoring resource nodes. */
  readonly buildable: Uint8Array;
  /** Normalized water surface height on water tiles, -1 elsewhere. */
  readonly waterSurface: Float32Array;
  /** Index into `nodes` per tile, or -1. */
  readonly nodeAt: Int32Array;
  readonly nodes: readonly ResourceNode[];
  readonly pois: readonly PointOfInterest[];
  /** Tile indices of each river's main channel, from source to mouth (lake or map edge). */
  readonly rivers: readonly (readonly number[])[];
  /** Centre tile of the starting camp. */
  readonly start: { readonly x: number; readonly z: number };
  /** Hash of all generated data; clients compare it with the host's. */
  readonly hash: string;
}

export const tileIndex = (world: Pick<World, 'size'>, x: number, z: number): number =>
  z * world.size + x;

export const inBounds = (world: Pick<World, 'size'>, x: number, z: number): boolean =>
  x >= 0 && z >= 0 && x < world.size && z < world.size;

export function biomeAt(world: World, x: number, z: number): BiomeId {
  return BIOME_IDS[world.biome[tileIndex(world, x, z)] as number] as BiomeId;
}

/**
 * Terrain height in world units at a continuous world position, bilinearly interpolated
 * from corner elevations. Positions outside the map are clamped to its edge.
 */
export function terrainHeightAt(world: World, wx: number, wz: number): number {
  const n = world.size;
  const x = Math.min(Math.max(wx, 0), n);
  const z = Math.min(Math.max(wz, 0), n);
  const x0 = Math.min(Math.floor(x), n - 1);
  const z0 = Math.min(Math.floor(z), n - 1);
  const fx = x - x0;
  const fz = z - z0;
  const row = n + 1;
  const c = world.corners;
  const h00 = c[z0 * row + x0] as number;
  const h10 = c[z0 * row + x0 + 1] as number;
  const h01 = c[(z0 + 1) * row + x0] as number;
  const h11 = c[(z0 + 1) * row + x0 + 1] as number;
  const h = (h00 * (1 - fx) + h10 * fx) * (1 - fz) + (h01 * (1 - fx) + h11 * fx) * fz;
  return h * world.heightScale;
}
