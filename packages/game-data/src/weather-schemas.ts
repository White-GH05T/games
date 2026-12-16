import { z } from 'zod';
import { SEASON_IDS, WEATHER_IDS } from './ids.js';

const factor = z.number().min(0).max(5);

export const WeatherKindDefSchema = z
  .strictObject({
    id: z.enum(WEATHER_IDS),
    name: z.string().min(1),
    description: z.string().min(1),
    /** Added to the season's temperature while this weather lasts, in °C. */
    temperatureC: z.number().min(-40).max(40),
    /** How long a spell lasts, in whole hours. */
    hours: z.strictObject({
      min: z.number().int().min(1).max(240),
      max: z.number().int().min(1).max(240),
    }),
    /** Multiplier on how fast survivors work. */
    workSpeed: factor,
    /** Multiplier on walking speed. */
    walkSpeed: factor.refine((v) => v > 0, { message: 'must be positive' }),
    /** Multiplier on crop growth. */
    cropGrowth: factor,
    /** Multiplier on what water collectors draw (rain fills them). */
    waterCollection: factor,
    /** Multiplier on spoilage of stored goods. */
    spoilage: factor,
    /** Share of a building's full health lost each hour while it lasts. */
    buildingWearPerHour: z.number().min(0).max(0.1),
    /** Added to everyone's happiness target, in points. */
    mood: z.number().min(-50).max(50),
    /** Announced to players when it starts. */
    warn: z.boolean(),
    /** Purely visual: what falls from the sky, cloud cover, fog and lightning. */
    visual: z.strictObject({
      precipitation: z.enum(['none', 'rain', 'snow']),
      /** 0 (none) to 1 (heavy). */
      intensity: z.number().min(0).max(1),
      clouds: z.number().min(0).max(1),
      fog: z.number().min(0).max(1),
      lightning: z.boolean(),
    }),
  })
  .refine((w) => w.hours.min <= w.hours.max, {
    message: 'hours.min must not exceed hours.max',
    path: ['hours'],
  });
export type WeatherKindDef = z.infer<typeof WeatherKindDefSchema>;

export const WeatherDefSchema = z
  .strictObject({
    kinds: z.record(z.enum(WEATHER_IDS), WeatherKindDefSchema),
    /** Relative chance of each weather when a spell ends, per season. */
    seasons: z.record(
      z.enum(SEASON_IDS),
      z.partialRecord(z.enum(WEATHER_IDS), z.number().positive().max(100)),
    ),
    /** The weather a new game starts with. */
    start: z.enum(WEATHER_IDS),
    /** How much colder the coldest hour is than the warmest, in °C. */
    dailySwingC: z.number().min(0).max(30),
    /** Hours (0–23) of the day's lowest and highest temperature. */
    coldestHour: z.number().int().min(0).max(23),
    warmestHour: z.number().int().min(0).max(23),
  })
  .refine((w) => w.coldestHour < w.warmestHour, {
    message: 'coldestHour must come before warmestHour',
  });
export type WeatherDef = z.infer<typeof WeatherDefSchema>;
