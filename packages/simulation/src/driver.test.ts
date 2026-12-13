import { describe, expect, it } from 'vitest';
import { FixedStepDriver } from './driver.js';

describe('FixedStepDriver', () => {
  it('converts real time into whole ticks and carries the remainder', () => {
    const driver = new FixedStepDriver(10, 100);
    expect(driver.advance(250, 1, false)).toBe(2);
    expect(driver.alpha).toBeCloseTo(0.5);
    expect(driver.advance(50, 1, false)).toBe(1);
    expect(driver.alpha).toBeCloseTo(0);
  });

  it('scales with speed', () => {
    const driver = new FixedStepDriver(10, 100);
    expect(driver.advance(1000, 4, false)).toBe(40);
  });

  it('runs nothing while paused and discards accumulated time', () => {
    const driver = new FixedStepDriver(10, 100);
    driver.advance(90, 1, false);
    expect(driver.advance(1000, 1, true)).toBe(0);
    expect(driver.advance(10, 1, false)).toBe(0);
  });

  it('caps catch-up after a long stall instead of replaying the backlog', () => {
    const driver = new FixedStepDriver(10, 40);
    expect(driver.advance(60_000, 1, false)).toBe(40);
    expect(driver.alpha).toBe(0);
  });

  it('ignores zero, negative and NaN elapsed time', () => {
    const driver = new FixedStepDriver(10, 40);
    expect(driver.advance(0, 1, false)).toBe(0);
    expect(driver.advance(-50, 1, false)).toBe(0);
    expect(driver.advance(Number.NaN, 1, false)).toBe(0);
  });
});
