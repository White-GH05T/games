import { describe, expect, it } from 'vitest';
import { createNoise2D, fbm } from './noise.js';
import { Rng } from './rng.js';

describe('noise', () => {
  it('is deterministic for a seed and varies between seeds', () => {
    const a = createNoise2D(Rng.fromSeed('n1'));
    const b = createNoise2D(Rng.fromSeed('n1'));
    const c = createNoise2D(Rng.fromSeed('n2'));
    const points = [
      [0.5, 0.5],
      [10.3, -4.7],
      [123.45, 67.89],
    ] as const;
    expect(points.map(([x, y]) => a(x, y))).toEqual(points.map(([x, y]) => b(x, y)));
    expect(points.map(([x, y]) => a(x, y))).not.toEqual(points.map(([x, y]) => c(x, y)));
  });

  it('stays within [-1, 1], is zero on lattice points and is continuous', () => {
    const noise = createNoise2D(Rng.fromSeed('range'));
    expect(noise(3, 7)).toBe(0);
    for (let i = 0; i < 2000; i++) {
      const x = i * 0.137;
      const y = i * 0.071;
      const v = noise(x, y);
      expect(Math.abs(v)).toBeLessThanOrEqual(1);
      expect(Math.abs(noise(x + 1e-4, y) - v)).toBeLessThan(1e-2);
    }
  });

  it('fbm stays normalized', () => {
    const noise = createNoise2D(Rng.fromSeed('fbm'));
    for (let i = 0; i < 500; i++) {
      expect(Math.abs(fbm(noise, i * 0.31, i * 0.17, { octaves: 5 }))).toBeLessThanOrEqual(1);
    }
  });
});
