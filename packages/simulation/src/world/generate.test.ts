import {
  BIOME_IDS,
  gameData,
  WORLD_SIZE_IDS,
  type BiomeId,
  type WorldSizeId,
} from '@frontier/game-data';
import { describe, expect, it } from 'vitest';
import { generateWorld } from './generate.js';
import { biomeAt, terrainHeightAt, type World } from './world.js';

const cache = new Map<string, World>();
const world = (seed: string, size: WorldSizeId = 'small'): World => {
  const key = `${seed}|${size}`;
  let w = cache.get(key);
  if (!w) {
    w = generateWorld({ seed, size, data: gameData });
    cache.set(key, w);
  }
  return w;
};

const SEEDS = Array.from({ length: 16 }, (_, i) => `seed-${i}`);
const isWaterBiome = (id: BiomeId) => gameData.biomes[id].water;
const neighbours = (w: World, i: number): number[] => {
  const x = i % w.size;
  const z = (i - x) / w.size;
  const out: number[] = [];
  if (x > 0) out.push(i - 1);
  if (x < w.size - 1) out.push(i + 1);
  if (z > 0) out.push(i - w.size);
  if (z < w.size - 1) out.push(i + w.size);
  return out;
};

describe('generateWorld', () => {
  it('is deterministic for a seed and differs between seeds', () => {
    const a = generateWorld({ seed: 'determinism', size: 'small', data: gameData });
    const b = generateWorld({ seed: 'determinism', size: 'small', data: gameData });
    expect(b.hash).toBe(a.hash);
    expect(b.corners).toEqual(a.corners);
    expect(b.nodes).toEqual(a.nodes);
    expect(b.pois).toEqual(a.pois);
    expect(world('other-seed').hash).not.toBe(a.hash);
  });

  it('produces a pinned hash for a reference seed', () => {
    // If this changes, generation output changed for existing seeds: bump worldGen.version.
    expect(world('frontier').hash).toMatchInlineSnapshot(`"0f0a5a868d039d"`);
  });

  it.each(WORLD_SIZE_IDS)('builds %s worlds with consistent grid sizes', (size) => {
    const w = world('sizes', size);
    const n = gameData.worldGen.sizes[size];
    expect(w.size).toBe(n);
    expect(w.corners).toHaveLength((n + 1) * (n + 1));
    for (const grid of [
      w.elevation,
      w.biome,
      w.moisture,
      w.temperature,
      w.fertility,
      w.buildable,
    ]) {
      expect(grid).toHaveLength(n * n);
    }
    expect(w.waterSurface).toHaveLength(n * n);
    expect(w.nodeAt).toHaveLength(n * n);
    for (const c of w.corners) expect(c).toBeLessThanOrEqual(1);
  });

  it('keeps water surfaces above their beds and only on water tiles', () => {
    for (const seed of SEEDS.slice(0, 6)) {
      const w = world(seed);
      for (let i = 0; i < w.size * w.size; i++) {
        const water = isWaterBiome(BIOME_IDS[w.biome[i] as number] as BiomeId);
        const surface = w.waterSurface[i] as number;
        if (water) {
          expect(surface).toBeGreaterThan(w.elevation[i] as number);
          expect(w.buildable[i]).toBe(0);
        } else {
          expect(surface).toBe(-1);
        }
      }
    }
  });

  it('carves rivers that run downhill to a lake or the map edge', () => {
    let total = 0;
    for (const seed of SEEDS) {
      const w = world(seed);
      total += w.rivers.length;
      for (const path of w.rivers) {
        expect(path.length).toBeGreaterThanOrEqual(gameData.worldGen.rivers.minLength);
        path.forEach((i, step) => {
          expect(biomeAt(w, i % w.size, Math.floor(i / w.size))).toBe('river');
          const next = path[step + 1];
          if (next === undefined) return;
          expect(neighbours(w, i)).toContain(next);
          expect(w.waterSurface[next] as number).toBeLessThanOrEqual(w.waterSurface[i] as number);
        });
        const mouth = path[path.length - 1] as number;
        const x = mouth % w.size;
        const z = Math.floor(mouth / w.size);
        const atEdge = x === 0 || z === 0 || x === w.size - 1 || z === w.size - 1;
        const intoLake = neighbours(w, mouth).some(
          (j) => BIOME_IDS[w.biome[j] as number] === 'lake',
        );
        expect(atEdge || intoLake).toBe(true);
      }
    }
    // Most seeds get at least one river.
    expect(total).toBeGreaterThanOrEqual(SEEDS.length);
  });

  it('guarantees the essentials around the starting camp', () => {
    const s = gameData.worldGen.start;
    for (const size of WORLD_SIZE_IDS) {
      for (const seed of SEEDS.slice(0, size === 'small' ? 16 : 4)) {
        const w = world(seed, size);
        let water = 0;
        let trees = 0;
        let rocks = 0;
        let fertile = 0;
        for (let dz = -s.radius; dz <= s.radius; dz++) {
          for (let dx = -s.radius; dx <= s.radius; dx++) {
            if (dx * dx + dz * dz > s.radius * s.radius) continue;
            const x = w.start.x + dx;
            const z = w.start.z + dz;
            if (x < 0 || z < 0 || x >= w.size || z >= w.size) continue;
            const i = z * w.size + x;
            if (isWaterBiome(biomeAt(w, x, z))) water++;
            const node = w.nodes[w.nodeAt[i] as number];
            if (node?.kind === 'oak' || node?.kind === 'pine') trees++;
            if (node?.kind === 'rock') rocks++;
            if (w.buildable[i] && (w.fertility[i] as number) >= s.fertileThreshold) fertile++;
            // The camp itself is clear, flat ground.
            if (Math.abs(dx) <= 2 && Math.abs(dz) <= 2)
              expect(w.buildable[i], `${seed} camp`).toBe(1);
            if (Math.abs(dx) <= 3 && Math.abs(dz) <= 3)
              expect(w.nodeAt[i], `${seed} camp`).toBe(-1);
          }
        }
        const label = `${size}/${seed}`;
        expect(water, label).toBeGreaterThanOrEqual(s.minWaterTiles);
        expect(trees, label).toBeGreaterThanOrEqual(s.minTrees);
        expect(rocks, label).toBeGreaterThanOrEqual(s.minRocks);
        expect(fertile, label).toBeGreaterThanOrEqual(s.minFertileTiles);
      }
    }
  });

  it('places points of interest on valid ground, apart and away from the start', () => {
    for (const size of WORLD_SIZE_IDS) {
      for (const seed of SEEDS.slice(0, 6)) {
        const w = world(seed, size);
        for (const kindId of Object.keys(gameData.poiKinds) as (keyof typeof gameData.poiKinds)[]) {
          const kind = gameData.poiKinds[kindId];
          const placed = w.pois.filter((p) => p.kind === kindId);
          expect(placed.length, `${size}/${seed}/${kindId}`).toBe(kind.count[size]);
          for (const p of placed) {
            expect(kind.biomes).toContain(biomeAt(w, p.x, p.z));
            const d = Math.hypot(p.x - w.start.x, p.z - w.start.z);
            expect(d).toBeGreaterThanOrEqual(Math.min(kind.minDistanceFromStart, w.size * 0.3));
          }
        }
        for (const a of w.pois) {
          for (const b of w.pois) {
            if (a.id >= b.id) continue;
            expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeGreaterThanOrEqual(
              a.radius + b.radius + 6,
            );
          }
        }
      }
    }
  });

  it('keeps resource nodes consistent with the tile index and their definitions', () => {
    for (const seed of SEEDS.slice(0, 4)) {
      const w = world(seed, 'medium');
      const kinds = new Set<string>();
      w.nodes.forEach((node, id) => {
        expect(node.id).toBe(id);
        expect(w.nodeAt[node.z * w.size + node.x]).toBe(id);
        const def = gameData.nodeKinds[node.kind];
        expect(node.amount).toBeGreaterThanOrEqual(def.amount.min);
        expect(node.amount).toBeLessThanOrEqual(def.amount.max);
        expect(node.variant).toBeGreaterThanOrEqual(0);
        expect(node.variant).toBeLessThan(256);
        const onWater = isWaterBiome(biomeAt(w, node.x, node.z));
        expect(onWater, `${node.kind} at ${node.x},${node.z}`).toBe(node.kind === 'fishShoal');
        kinds.add(node.kind);
      });
      expect(w.nodeAt.filter((v) => v >= 0)).toHaveLength(w.nodes.length);
      for (const essential of ['oak', 'rock', 'berryBush', 'fishShoal'])
        expect(kinds).toContain(essential);
    }
  });

  it('interpolates terrain height from corners', () => {
    const w = world('heights');
    const row = w.size + 1;
    expect(terrainHeightAt(w, 3, 5)).toBeCloseTo(
      (w.corners[5 * row + 3] as number) * w.heightScale,
      5,
    );
    const mid =
      ((w.corners[0] as number) +
        (w.corners[1] as number) +
        (w.corners[row] as number) +
        (w.corners[row + 1] as number)) /
      4;
    expect(terrainHeightAt(w, 0.5, 0.5)).toBeCloseTo(mid * w.heightScale, 5);
    expect(terrainHeightAt(w, -10, -10)).toBeCloseTo((w.corners[0] as number) * w.heightScale, 5);
  });

  it('generates a large world quickly', () => {
    const t0 = performance.now();
    generateWorld({ seed: 'perf', size: 'large', data: gameData });
    // Generous bound for slow CI machines; typically ~100 ms.
    expect(performance.now() - t0).toBeLessThan(2000);
  });
});
