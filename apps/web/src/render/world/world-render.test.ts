import { BIOME_IDS, gameData } from '@frontier/game-data';
import { generateWorld, terrainHeightAt } from '@frontier/simulation';
import { describe, expect, it } from 'vitest';
import { biomePalette, biomeSeasonColor, hexToRgb } from './palette';
import {
  buildSkirt,
  buildTerrainChunk,
  CHUNK_SIZE,
  cornerExplored,
  terrainChunkColors,
} from './terrainGeometry';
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
  it('builds two flat-shaded, upward-facing triangles per tile', () => {
    const chunk = buildTerrainChunk(world, 1, 2, biomePalette(gameData, 'summer'));
    const tiles = CHUNK_SIZE * CHUNK_SIZE;
    // Six vertices per tile: the triangles share none, so each is lit as one facet.
    expect(chunk.positions).toHaveLength(tiles * 18);
    expect(chunk.colors).toHaveLength(tiles * 24);
    expect(chunk.uvs).toHaveLength(tiles * 12);
    expect(chunk.indices).toHaveLength(tiles * 6);
    // First vertex is the south-east corner of tile (32, 64) at its corner height.
    expect(chunk.positions[0]).toBe(33);
    expect(chunk.positions[2]).toBe(64);
    expect(chunk.positions[1]).toBeCloseTo(terrainHeightAt(world, 33, 64), 5);
    // A triangle's three normals are equal (flat shading).
    expect(chunk.normals.slice(0, 3)).toEqual(chunk.normals.slice(6, 9));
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

describe('fog of war shading', () => {
  it('blends corners by how many of their tiles are explored', () => {
    const explored = new Uint8Array(4); // 2×2 tiles
    explored[0] = 1;
    expect(cornerExplored(explored, 2, 0, 0)).toBe(1);
    expect(cornerExplored(explored, 2, 1, 1)).toBe(0.25);
    expect(cornerExplored(explored, 2, 2, 2)).toBe(0);
    expect(cornerExplored(explored, 2, 1, 0)).toBe(0.5);
  });

  it('dims and greys unexplored land into a mist', () => {
    const world = generateWorld({ seed: 'fog-shade', size: 'small', data: gameData });
    const palette = biomePalette(gameData, 'summer');
    const lit = terrainChunkColors(world, 0, 0, palette);
    const dark = terrainChunkColors(world, 0, 0, palette, new Uint8Array(world.size ** 2));
    const brightness = (c: Float32Array) => c.reduce((a, b, i) => (i % 4 === 3 ? a : a + b), 0);
    expect(brightness(dark)).toBeLessThan(brightness(lit) * 0.7);
    const chroma = (c: Float32Array) => {
      let sum = 0;
      for (let i = 0; i < c.length; i += 4) {
        const rgb = [c[i]!, c[i + 1]!, c[i + 2]!];
        sum += Math.max(...rgb) - Math.min(...rgb);
      }
      return sum;
    };
    expect(chroma(dark)).toBeLessThan(chroma(lit) * 0.5);
    const all = terrainChunkColors(world, 0, 0, palette, new Uint8Array(world.size ** 2).fill(1));
    expect(all).toEqual(lit);
  });
});
