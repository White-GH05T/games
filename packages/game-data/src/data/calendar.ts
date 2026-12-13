import type { SeasonId } from '../ids.js';
import type { SeasonDef, TimingDef } from '../schemas.js';

/** Seasons in calendar order. */
export const seasons: readonly SeasonDef[] = [
  {
    id: 'spring',
    name: 'Spring',
    baseTemperatureC: 12,
    sunriseHour: 6,
    sunsetHour: 19,
    cropGrowth: 1.2,
    spoilage: 1,
    heatingFuelPerHour: 0.5,
  },
  {
    id: 'summer',
    name: 'Summer',
    baseTemperatureC: 24,
    sunriseHour: 5,
    sunsetHour: 21,
    cropGrowth: 1,
    spoilage: 1.6,
    heatingFuelPerHour: 0.2,
  },
  {
    id: 'autumn',
    name: 'Autumn',
    baseTemperatureC: 10,
    sunriseHour: 7,
    sunsetHour: 18,
    cropGrowth: 0.6,
    spoilage: 1,
    heatingFuelPerHour: 0.8,
  },
  {
    id: 'winter',
    name: 'Winter',
    baseTemperatureC: -4,
    sunriseHour: 8,
    sunsetHour: 16,
    cropGrowth: 0,
    spoilage: 0.5,
    heatingFuelPerHour: 1.6,
  },
] satisfies (SeasonDef & { id: SeasonId })[];

/**
 * 10 ticks/s × 30 game-seconds/tick ⇒ one game day lasts 4.8 real minutes at 1× speed,
 * a season (10 days) 48 minutes and a year a little over 3 hours.
 */
export const timing: TimingDef = {
  ticksPerSecond: 10,
  gameSecondsPerTick: 30,
  daysPerSeason: 10,
  startHour: 7,
  maxCatchUpTicks: 40,
};
