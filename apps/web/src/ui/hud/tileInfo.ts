import { BIOME_IDS, type BiomeId, type GameData } from '@frontier/game-data';
import type { PointOfInterest, World } from '@frontier/simulation';

export interface TileInfo {
  x: number;
  z: number;
  biome: BiomeId;
  biomeName: string;
  water: boolean;
  /** Terrain elevation in world units. */
  elevation: number;
  /** 0–100. */
  moisture: number;
  /** Relative climate of the tile, from its generated temperature. */
  climate: 'Cold' | 'Cool' | 'Mild' | 'Warm';
  fertility: number;
  buildable: boolean;
  /** Why the tile cannot be built on, when it cannot. */
  blockedBy: string | null;
  node: { name: string; resource: string; amount: number } | null;
  poi: { name: string; description: string; dangerous: boolean } | null;
}

/** Point of interest whose area covers a tile, nearest first. */
export function poiAt(world: World, x: number, z: number): PointOfInterest | null {
  let best: PointOfInterest | null = null;
  let bestDistance = Infinity;
  for (const poi of world.pois) {
    const d = Math.hypot(poi.x - x, poi.z - z);
    if (d <= poi.radius && d < bestDistance) {
      best = poi;
      bestDistance = d;
    }
  }
  return best;
}

/** Everything the inspector shows about a tile, derived from the generated world. */
export function describeTile(world: World, data: GameData, tile: number): TileInfo {
  const x = tile % world.size;
  const z = Math.floor(tile / world.size);
  const biome = BIOME_IDS[world.biome[tile] as number] as BiomeId;
  const biomeDef = data.biomes[biome];
  const nodeIndex = world.nodeAt[tile] as number;
  const node = nodeIndex >= 0 ? world.nodes[nodeIndex] : undefined;
  const nodeDef = node ? data.nodeKinds[node.kind] : undefined;
  const poi = poiAt(world, x, z);
  const temperature = (world.temperature[tile] as number) / 255;
  const terrainBuildable = world.buildable[tile] === 1;
  const blockedByNode = nodeDef?.blocking ?? false;

  let blockedBy: string | null = null;
  if (!biomeDef.buildable) blockedBy = biomeDef.water ? 'Water' : `${biomeDef.name} terrain`;
  else if (!terrainBuildable) blockedBy = 'Too steep';
  else if (blockedByNode && nodeDef) blockedBy = nodeDef.name;

  return {
    x,
    z,
    biome,
    biomeName: biomeDef.name,
    water: biomeDef.water,
    elevation: (world.elevation[tile] as number) * world.heightScale,
    moisture: Math.round(((world.moisture[tile] as number) / 255) * 100),
    climate:
      temperature < 0.33
        ? 'Cold'
        : temperature < 0.48
          ? 'Cool'
          : temperature < 0.62
            ? 'Mild'
            : 'Warm',
    fertility: world.fertility[tile] as number,
    buildable: blockedBy === null,
    blockedBy,
    node:
      node && nodeDef
        ? {
            name: nodeDef.name,
            resource: data.resources[nodeDef.resource].name,
            amount: node.amount,
          }
        : null,
    poi: poi
      ? {
          name: data.poiKinds[poi.kind].name,
          description: data.poiKinds[poi.kind].description,
          dangerous: data.poiKinds[poi.kind].dangerous,
        }
      : null,
  };
}
