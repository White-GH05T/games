import { describe, expect, it } from 'vitest';
import { hashValue, stableStringify } from './hash.js';

describe('stableStringify', () => {
  it('ignores key order and undefined fields', () => {
    expect(stableStringify({ b: 1, a: [1, { y: 2, x: undefined, z: null }] })).toBe(
      stableStringify({ a: [1, { z: null, y: 2 }], b: 1 }),
    );
  });

  it('refuses non-finite numbers, which JSON would silently turn into null', () => {
    expect(() => stableStringify({ v: Number.NaN })).toThrow(TypeError);
  });
});

describe('hashValue', () => {
  it('is stable and sensitive to changes', () => {
    expect(hashValue({ a: 1 })).toBe(hashValue({ a: 1 }));
    expect(hashValue({ a: 1 })).not.toBe(hashValue({ a: 2 }));
    expect(hashValue({ a: 1 })).toMatch(/^[0-9a-f]{14}$/);
  });
});
