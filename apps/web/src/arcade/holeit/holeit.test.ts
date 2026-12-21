import { describe, expect, it } from 'vitest';
import { START_RADIUS, canSwallow, grow, sizeLevel } from './hole';
import { CELL, ROAD, WORLD, generateCity } from './world';

describe('hole it city', () => {
  it('is deterministic for a seed', () => {
    const a = generateCity(42);
    const b = generateCity(42);
    expect(a.objects.length).toBe(b.objects.length);
    expect(a.objects.slice(0, 50)).toEqual(b.objects.slice(0, 50));
    expect(generateCity(43).objects).not.toEqual(a.objects);
  });

  it('fills the city with a range of sizes inside its limits', () => {
    const city = generateCity(7);
    expect(city.blocks.some((b) => b.kind === 'park')).toBe(true);
    expect(city.objects.length).toBeGreaterThan(800);
    const kinds = new Set(city.objects.map((o) => o.kind));
    for (const k of ['person', 'car', 'house', 'tree']) expect(kinds.has(k as never)).toBe(true);
    for (const o of city.objects) {
      expect(o.x).toBeGreaterThan(-1);
      expect(o.x).toBeLessThan(WORLD + 1);
      expect(o.points).toBeGreaterThan(0);
    }
  });

  it('keeps buildings off the roads', () => {
    const city = generateCity(3);
    for (const o of city.objects.filter(
      (o) => o.kind === 'office' || o.kind === 'tower' || o.kind === 'house',
    )) {
      expect(o.x % CELL).toBeGreaterThan(ROAD);
      expect(o.y % CELL).toBeGreaterThan(ROAD);
    }
  });
});

describe('black hole rules', () => {
  it('swallows only what fits and sits over it', () => {
    expect(canSwallow(START_RADIUS, 5, 0)).toBe(true);
    expect(canSwallow(START_RADIUS, 5, START_RADIUS + 5)).toBe(false);
    expect(canSwallow(START_RADIUS, 40, 0)).toBe(false);
  });

  it('grows with every meal and levels up', () => {
    let r = START_RADIUS;
    for (let i = 0; i < 100; i++) r = grow(r, 22);
    expect(r).toBeGreaterThan(START_RADIUS * 2);
    expect(sizeLevel(START_RADIUS)).toBe(1);
    expect(sizeLevel(r)).toBeGreaterThan(2);
  });
});
