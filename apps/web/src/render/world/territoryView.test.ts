import { territoryMask } from '@frontier/simulation';
import { describe, expect, it } from 'vitest';
import { borderBands } from './TerritoryView';

describe('territory border', () => {
  it('runs along every edge between claimed and unclaimed land', () => {
    const size = 8;
    // A single claimed tile has a band on each of its four sides.
    const one = new Uint8Array(size * size);
    one[3 * size + 3] = 1;
    expect(borderBands(one, size)).toHaveLength(4);
    // Two side by side share an edge, which gets no band.
    one[3 * size + 4] = 1;
    expect(borderBands(one, size)).toHaveLength(6);
  });

  it('closes along the map edge and leaves the inside clear', () => {
    const size = 10;
    const all = new Uint8Array(size * size).fill(1);
    expect(borderBands(all, size)).toHaveLength(4 * size);
    const disc = territoryMask(size, [{ building: 1, x: 5, z: 5, r: 3 }]);
    const bands = borderBands(disc, size);
    expect(bands.length).toBeGreaterThan(0);
    expect(bands.some((b) => b.x === 5 && b.z === 5)).toBe(false);
  });
});
