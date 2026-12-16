import type { GameData, SeasonDef, SeasonId } from '@frontier/game-data';

const SECONDS_PER_DAY = 86_400;

/** Calendar values derived from a tick. Never stored: always recomputed, so it cannot drift. */
export interface Calendar {
  readonly tick: number;
  /** 1-based absolute day number. */
  readonly day: number;
  /** 1-based year number. */
  readonly year: number;
  readonly seasonIndex: number;
  readonly season: SeasonId;
  /** 1-based day within the current season. */
  readonly dayOfSeason: number;
  readonly hour: number;
  readonly minute: number;
  /** Seconds since midnight. */
  readonly secondOfDay: number;
  /** True between the season's sunrise and sunset. */
  readonly isDaylight: boolean;
}

/** Game seconds since the start of day 1 at midnight, for a given tick. */
export function gameSecondsAt(tick: number, data: GameData): number {
  return data.timing.startHour * 3600 + tick * data.timing.gameSecondsPerTick;
}

export function calendarAt(tick: number, data: GameData): Calendar {
  const totalSeconds = gameSecondsAt(tick, data);
  const dayIndex = Math.floor(totalSeconds / SECONDS_PER_DAY);
  const secondOfDay = totalSeconds - dayIndex * SECONDS_PER_DAY;
  const { daysPerSeason } = data.timing;
  const seasonsPerYear = data.seasons.length;
  const seasonCount = Math.floor(dayIndex / daysPerSeason);
  const seasonIndex = seasonCount % seasonsPerYear;
  const season = data.seasons[seasonIndex] as SeasonDef;
  const hour = Math.floor(secondOfDay / 3600);
  const minute = Math.floor((secondOfDay % 3600) / 60);
  const hourFraction = secondOfDay / 3600;
  return {
    tick,
    day: dayIndex + 1,
    year: Math.floor(seasonCount / seasonsPerYear) + 1,
    seasonIndex,
    season: season.id,
    dayOfSeason: (dayIndex % daysPerSeason) + 1,
    hour,
    minute,
    secondOfDay,
    isDaylight: hourFraction >= season.sunriseHour && hourFraction < season.sunsetHour,
  };
}

/** Number of ticks in one game day. */
export const ticksPerDay = (data: GameData): number =>
  SECONDS_PER_DAY / data.timing.gameSecondsPerTick;

/** The first tick at or after `tick` that falls in daylight (sunrise hours are whole). */
export function nextSunrise(tick: number, data: GameData): number {
  const perHour = 3600 / data.timing.gameSecondsPerTick;
  const second = gameSecondsAt(tick, data) % 3600;
  let t = second === 0 ? tick : tick + (3600 - second) / data.timing.gameSecondsPerTick;
  for (let i = 0; i < 48 && !calendarAt(t, data).isDaylight; i++) t += perHour;
  return t;
}
