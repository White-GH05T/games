import { describe, expect, it } from 'vitest';
import { Rng, RngStreams } from './rng.js';

const sample = (rng: Rng, n: number) => Array.from({ length: n }, () => rng.nextUint32());

describe('Rng', () => {
  it('is reproducible for the same seed', () => {
    expect(sample(Rng.fromSeed('alpha'), 20)).toEqual(sample(Rng.fromSeed('alpha'), 20));
  });

  it('differs between seeds', () => {
    expect(sample(Rng.fromSeed('alpha'), 20)).not.toEqual(sample(Rng.fromSeed('alphb'), 20));
  });

  it('pins known output so accidental algorithm changes are caught', () => {
    // If this fails, every existing world seed would generate a different map.
    expect(sample(Rng.fromSeed('frontier'), 3)).toMatchInlineSnapshot(`
      [
        3232489229,
        3264387845,
        2981110016,
      ]
    `);
  });

  it('resumes exactly from a saved state', () => {
    const rng = Rng.fromSeed('save-me');
    sample(rng, 7);
    const copy = new Rng(rng.getState());
    expect(sample(copy, 10)).toEqual(sample(rng, 10));
  });

  it('produces roughly uniform floats in [0, 1)', () => {
    const rng = Rng.fromSeed('uniform');
    const buckets = new Array<number>(10).fill(0);
    for (let i = 0; i < 100_000; i++) {
      const v = rng.next();
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
      buckets[Math.floor(v * 10)]! += 1;
    }
    for (const count of buckets) expect(Math.abs(count - 10_000)).toBeLessThan(500);
  });

  it('keeps int() within its half-open range', () => {
    const rng = Rng.fromSeed('ints');
    const seen = new Set<number>();
    for (let i = 0; i < 1000; i++) seen.add(rng.int(3, 7));
    expect([...seen].sort()).toEqual([3, 4, 5, 6]);
    expect(() => rng.int(5, 5)).toThrow(RangeError);
  });
});

describe('RngStreams', () => {
  it('isolates streams: drawing from one does not affect another', () => {
    const a = new RngStreams('world');
    const b = new RngStreams('world');
    sample(a.get('weather'), 50);
    expect(sample(a.get('ai'), 5)).toEqual(sample(b.get('ai'), 5));
  });

  it('round-trips through its serialized state', () => {
    const streams = new RngStreams('world');
    sample(streams.get('weather'), 3);
    sample(streams.get('combat'), 9);
    const restored = new RngStreams('world', streams.getState());
    expect(sample(restored.get('combat'), 4)).toEqual(sample(streams.get('combat'), 4));
    expect(Object.keys(streams.getState())).toEqual(['combat', 'weather']);
  });
});
