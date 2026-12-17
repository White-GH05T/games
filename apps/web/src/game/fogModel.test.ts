import { describe, expect, it } from 'vitest';
import { FogModel } from './fogModel';

describe('FogModel', () => {
  it('loads a snapshot bitset and grows with revealed tiles', () => {
    const fog = new FogModel(8);
    // Tiles 0, 3 and 33 explored (word 0 bits 0 and 3, word 1 bit 1).
    fog.load([0b1001, 0b10]);
    expect([0, 1, 3, 33].map((i) => fog.isExplored(i))).toEqual([true, false, true, true]);
    const before = fog.revision;
    expect(fog.reveal([1, 3, 40])).toEqual([1, 40]);
    expect(fog.revision).toBe(before + 1);
    expect(fog.reveal([1])).toEqual([]);
    expect(fog.revision).toBe(before + 1);
  });

  it('handles the sign bit of a word', () => {
    const fog = new FogModel(8);
    fog.load([-1, 0]);
    expect(fog.isExplored(31)).toBe(true);
    expect(fog.isExplored(32)).toBe(false);
  });
});
