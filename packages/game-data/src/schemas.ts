import { z } from 'zod';
import { AGE_IDS, DIFFICULTY_IDS, RESOURCE_IDS, SEASON_IDS, STORAGE_KIND_IDS } from './ids.js';

const positive = z.number().positive();
const fraction = z.number().min(0).max(1);

export const ResourceDefSchema = z.strictObject({
  id: z.enum(RESOURCE_IDS),
  name: z.string().min(1),
  description: z.string().min(1),
  /** Broad grouping used by the UI and by storage rules. */
  category: z.enum(['raw', 'food', 'processed', 'advanced']),
  /** Which kind of storage holds this resource (storage buildings arrive in Phase 4). */
  storage: z.enum(STORAGE_KIND_IDS),
  /** Base trade value in coins per unit, before market modifiers. */
  baseValue: z.number().int().positive(),
  /** Food energy per unit; only edible resources define it. */
  nutrition: z.number().int().positive().optional(),
  /** Fraction of the stock lost per game day without proper storage. */
  spoilagePerDay: fraction,
  /** The age in which this resource first becomes obtainable. */
  unlockedInAge: z.enum(AGE_IDS),
});
export type ResourceDef = z.infer<typeof ResourceDefSchema>;

export const DifficultyModifiersSchema = z.strictObject({
  production: positive,
  consumption: positive,
  constructionCost: positive,
  researchCost: positive,
  threatStrength: positive,
  threatFrequency: positive,
});
export type DifficultyModifiers = z.infer<typeof DifficultyModifiersSchema>;

export const DifficultyDefSchema = z.strictObject({
  id: z.enum(DIFFICULTY_IDS),
  name: z.string().min(1),
  description: z.string().min(1),
  startingSurvivors: z.number().int().min(1).max(200),
  /** Whole units of each resource in the starting stockpile. */
  startingResources: z.partialRecord(z.enum(RESOURCE_IDS), z.number().int().nonnegative()),
  modifiers: DifficultyModifiersSchema,
});
export type DifficultyDef = z.infer<typeof DifficultyDefSchema>;

export const SeasonDefSchema = z
  .strictObject({
    id: z.enum(SEASON_IDS),
    name: z.string().min(1),
    /** Temperature at the warmest hour of a clear day, in °C; nights and weather vary it. */
    baseTemperatureC: z.number().min(-40).max(50),
    sunriseHour: z.number().min(0).max(24),
    sunsetHour: z.number().min(0).max(24),
    /** Multiplier on crop growth (Phase 6). */
    cropGrowth: z.number().min(0).max(3),
    /** Multiplier on food and water spoilage (heat speeds decay). */
    spoilage: z.number().min(0).max(5),
  })
  .refine((s) => s.sunriseHour < s.sunsetHour, {
    message: 'sunriseHour must be before sunsetHour',
  });
export type SeasonDef = z.infer<typeof SeasonDefSchema>;

export const TimingDefSchema = z
  .strictObject({
    /** Simulation ticks per real second at 1× speed. */
    ticksPerSecond: z.number().int().min(1).max(60),
    /** Game seconds that elapse per tick. Must divide a day evenly. */
    gameSecondsPerTick: z.number().int().min(1).max(3600),
    daysPerSeason: z.number().int().min(1).max(120),
    /** Hour of day at which a new game begins. */
    startHour: z.number().int().min(0).max(23),
    /** Maximum ticks a host may run to catch up in one step, to avoid a spiral of death. */
    maxCatchUpTicks: z.number().int().min(1).max(1000),
    /** Ticks per real second while skipping the night (a fast-forward to sunrise). */
    nightSkipTicksPerSecond: z.number().int().min(1).max(5000),
  })
  .refine((t) => 3600 % t.gameSecondsPerTick === 0, {
    message: 'gameSecondsPerTick must divide 3600 so every hour (and day) starts on a tick',
  });
export type TimingDef = z.infer<typeof TimingDefSchema>;
