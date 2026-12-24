import { splitProblem } from '@frontier/shared/madness-chess';
import { describe, expect, it } from 'vitest';
import { adjust, randomSplit, saved, SPLITS } from './splits';

describe('ready-made splits', () => {
  it('are all allowed, and leave different amounts in storage', () => {
    for (const coins of Object.values(SPLITS)) expect(splitProblem(coins)).toBeNull();
    expect(saved(SPLITS.saver)).toBeGreaterThan(saved(SPLITS.balanced));
    expect(saved(SPLITS.balanced)).toBeGreaterThan(saved(SPLITS.loyal));
  });

  it('are always allowed when random, and hardly ever the same', () => {
    const seen = new Set<string>();
    for (let i = 0; i < 300; i++) {
      const coins = randomSplit();
      expect(splitProblem(coins)).toBeNull();
      seen.add(coins.join());
    }
    expect(seen.size).toBeGreaterThan(290);
    expect(splitProblem(randomSplit(() => 0))).toBeNull();
    expect(splitProblem(randomSplit(() => 0.999999))).toBeNull();
  });
});

describe('changing a split', () => {
  const pawns = [8, 9, 10, 11, 12, 13, 14, 15];

  it('stops at 5 coins and at an empty storage', () => {
    expect(adjust(SPLITS.saver, [3], -100)[3]).toBe(5);
    const rich = adjust(SPLITS.loyal, [3], 100);
    expect(saved(rich)).toBe(0);
    expect(splitProblem(rich)).toBeNull();
    expect(adjust(rich, [3], 1)).toEqual(rich);
  });

  it('treats several pieces alike, even when the coins run out', () => {
    const more = adjust(SPLITS.loyal, pawns, 5);
    expect(new Set(pawns.map((i) => more[i])).size).toBe(1);
    expect(more[8]).toBe(10);
    expect(splitProblem(more)).toBeNull();
  });
});
