import { gameData } from '@frontier/game-data';
import { describe, expect, it } from 'vitest';
import { computeDaylight } from './daylight';

const [spring, summer, , winter] = gameData.seasons as [
  (typeof gameData.seasons)[number],
  (typeof gameData.seasons)[number],
  (typeof gameData.seasons)[number],
  (typeof gameData.seasons)[number],
];

describe('computeDaylight', () => {
  it('lights the world from above at noon and keeps nights dark', () => {
    const noon = computeDaylight(12.5, spring);
    const midnight = computeDaylight(0, spring);
    expect(noon.lightDirection.y).toBeLessThan(-0.5);
    expect(noon.lightIntensity).toBeGreaterThan(midnight.lightIntensity * 3);
    expect(midnight.dayFactor).toBe(0);
  });

  it('puts the summer sun higher than the winter sun', () => {
    const summerNoon = computeDaylight((summer.sunriseHour + summer.sunsetHour) / 2, summer);
    const winterNoon = computeDaylight((winter.sunriseHour + winter.sunsetHour) / 2, winter);
    expect(-summerNoon.lightDirection.y).toBeGreaterThan(-winterNoon.lightDirection.y);
  });

  it('moves the sun from east to west', () => {
    const morning = computeDaylight(spring.sunriseHour + 2, spring);
    const evening = computeDaylight(spring.sunsetHour - 2, spring);
    // Light travels away from the sun: westward (−x) in the morning, eastward (+x) at dusk.
    expect(morning.lightDirection.x).toBeLessThan(0);
    expect(evening.lightDirection.x).toBeGreaterThan(0);
  });

  it('always returns a normalized light direction', () => {
    for (let h = 0; h < 24; h += 0.25) {
      const { x, y, z } = computeDaylight(h, spring).lightDirection;
      expect(Math.hypot(x, y, z)).toBeCloseTo(1, 1);
    }
  });
});
