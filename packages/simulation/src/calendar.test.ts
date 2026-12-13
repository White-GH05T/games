import { gameData, type GameData } from '@frontier/game-data';
import { describe, expect, it } from 'vitest';
import { calendarAt, ticksPerDay } from './calendar.js';

const data: GameData = {
  ...gameData,
  timing: { ...gameData.timing, gameSecondsPerTick: 3600, startHour: 6, daysPerSeason: 2 },
};

describe('calendarAt', () => {
  it('starts on day 1 of spring, year 1, at the configured hour', () => {
    expect(calendarAt(0, data)).toMatchObject({
      day: 1,
      year: 1,
      season: 'spring',
      dayOfSeason: 1,
      hour: 6,
      minute: 0,
    });
  });

  it('rolls over days, seasons and years', () => {
    expect(calendarAt(18, data)).toMatchObject({
      day: 2,
      season: 'spring',
      dayOfSeason: 2,
      hour: 0,
    });
    expect(calendarAt(18 + 24, data)).toMatchObject({ day: 3, season: 'summer', dayOfSeason: 1 });
    // 4 seasons × 2 days = 8 days per year; day 9 is year 2, spring.
    expect(calendarAt(18 + 24 * 7, data)).toMatchObject({ day: 9, year: 2, season: 'spring' });
  });

  it('computes daylight from the season', () => {
    // Spring sunrise 6:00, sunset 19:00.
    expect(calendarAt(0, data).isDaylight).toBe(true); // 06:00
    expect(calendarAt(13, data).isDaylight).toBe(false); // 19:00
    expect(calendarAt(17, data).isDaylight).toBe(false); // 23:00
  });

  it('reports ticks per day for the built-in timing', () => {
    expect(ticksPerDay(gameData)).toBe(86_400 / gameData.timing.gameSecondsPerTick);
  });
});
