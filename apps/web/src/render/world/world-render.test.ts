import { BIOME_IDS, gameData } from '@frontier/game-data';
import { generateWorld, terrainHeightAt } from '@frontier/simulation';
import { describe, expect, it } from 'vitest';
import { biomePalette, biomeSeasonColor, hexToRgb } from './palette';
import { buildSkirt, buildTerrainChunk, CHUNK_SIZE } from './terrainGeometry';
import { pickSurface, pickTile, surfaceHeightAt } from './terrainPick';

const world = generateWorld({ seed: 'render-tests', size: 'small', data: gameData });

describe('palette', () => {
  it('parses hex colours', () => {
    expect(hexToRgb('#ff8000')).toEqual([1, 128 / 255, 0]);
  });

  it('tints vegetation by season and leaves water alone', () => {
    const summer = biomeSeasonColor(gameData, 'forest', 'summer');
    expect(summer).toEqual(hexToRgb(gameData.biomes.forest.color));
    expect(biomeSeasonColor(gameData, 'forest', 'autumn')).not.toEqual(summer);
    expect(biomeSeasonColor(gameData, 'lake', 'winter')).toEqual(
      hexToRgb(gameData.biomes.lake.color),
    );
    expect(biomePalette(gameData, 'winter')).toHaveLength(BIOME_IDS.length);
  });
});

describe('terrain geometry', () => {
  it('builds four vertices and two upward-facing triangles per tile', () => {
    const chunk = buildTerrainChunk(world, 1, 2, biomePalette(gameData, 'summer'));
    const tiles = CHUNK_SIZE * CHUNK_SIZE;
    expect(chunk.positions).toHaveLength(tiles * 12);
    expect(chunk.colors).toHaveLength(tiles * 16);
    expect(chunk.indices).toHaveLength(tiles * 6);
    // First vertex is the south-west corner of tile (32, 64) at its corner height.
    expect(chunk.positions[0]).toBe(32);
    expect(chunk.positions[2]).toBe(64);
    expect(chunk.positions[1]).toBeCloseTo(terrainHeightAt(world, 32, 64), 5);
    for (let k = 1; k < chunk.normals.length; k += 3) expect(chunk.normals[k]).toBeGreaterThan(0);
  });

  it('builds a skirt quad for every edge segment', () => {
    const skirt = buildSkirt(world, -4);
    expect(skirt.positions).toHaveLength(world.size * 4 * 4 * 3);
    expect(skirt.indices).toHaveLength(world.size * 4 * 6);
  });
});

describe('terrain picking', () => {
  it('hits the tile straight below a vertical ray', () => {
    const hit = pickSurface(world, { x: 40.5, y: 100, z: 70.5 }, { x: 0, y: -1, z: 0 });
    expect(hit).not.toBeNull();
    expect(hit!.y).toBeCloseTo(surfaceHeightAt(world, 40.5, 70.5), 2);
    expect(pickTile(world, { x: 40.5, y: 100, z: 70.5 }, { x: 0, y: -1, z: 0 })).toBe(
      70 * world.size + 40,
    );
  });

  it('finds the first surface crossing of an oblique ray', () => {
    const target = { x: 64.5, z: 60.5 };
    const y = surfaceHeightAt(world, target.x, target.z);
    const dir = { x: -1, y: -1.2, z: -1 };
    const origin = { x: target.x - dir.x * 40, y: y - dir.y * 40, z: target.z - dir.z * 40 };
    const hit = pickSurface(world, origin, dir);
    expect(hit).not.toBeNull();
    // The ray may clip a ridge before the target, but never passes through terrain.
    expect(hit!.y).toBeCloseTo(surfaceHeightAt(world, hit!.x, hit!.z), 2);
  });

  it('misses when the ray never reaches the map', () => {
    expect(pickSurface(world, { x: -10, y: 50, z: -10 }, { x: -1, y: -1, z: 0 })).toBeNull();
    expect(pickSurface(world, { x: 10, y: 50, z: 10 }, { x: 0, y: 1, z: 0 })).toBeNull();
  });
});
