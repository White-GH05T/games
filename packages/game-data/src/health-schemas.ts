import { z } from 'zod';
import { DISEASE_IDS, SEASON_IDS, SKILL_IDS } from './ids.js';

const DaysRangeSchema = z
  .strictObject({ min: z.number().positive().max(60), max: z.number().positive().max(60) })
  .refine((r) => r.min <= r.max, { message: 'min must not exceed max' });

/** An illness: how it is caught, how it spreads, and what it does. */
export const DiseaseDefSchema = z.strictObject({
  id: z.enum(DISEASE_IDS),
  name: z.string().min(1),
  description: z.string().min(1),
  /** Chance per day that a healthy survivor falls ill with no risk factors. */
  chancePerDay: z.number().min(0).max(1),
  /** Multipliers on the chance per season (1 when absent). */
  seasons: z.partialRecord(z.enum(SEASON_IDS), z.number().min(0).max(20)),
  /** Multipliers on the chance when the survivor is in that state (1 when absent). */
  risks: z.strictObject({
    cold: z.number().min(1).max(20),
    hungry: z.number().min(1).max(20),
    thirsty: z.number().min(1).max(20),
    exhausted: z.number().min(1).max(20),
    homeless: z.number().min(1).max(20),
    poorDiet: z.number().min(1).max(20),
  }),
  /** Added chance per day for each sick person sharing a home or workplace. */
  contagion: z.number().min(0).max(1),
  /** How long it lasts untreated. */
  days: DaysRangeSchema,
  /** Health lost per hour while ill (treatment reduces it). */
  harmPerHour: z.number().min(0).max(10),
  /** Work speed while ill; 0 keeps them in bed. */
  workSpeed: z.number().min(0).max(1),
  /** Mood while ill. */
  mood: z.number().min(-50).max(0),
});
export type DiseaseDef = z.infer<typeof DiseaseDefSchema>;

export const HealthDefSchema = z.strictObject({
  /** Accidents at work. */
  injuries: z.strictObject({
    /** Chance per hour of work for each risky skill. */
    chancePerWorkHour: z.partialRecord(z.enum(SKILL_IDS), z.number().min(0).max(0.1)),
    /** Multiplier in weather that slows work (storms, blizzards). */
    badWeather: z.number().min(1).max(10),
    /** Health lost at once. */
    harm: z.strictObject({ min: z.number().min(0).max(80), max: z.number().min(0).max(80) }),
    days: DaysRangeSchema,
    mood: z.number().min(-50).max(0),
  }),
  /** Variety in meals: how many kinds of food were eaten yesterday. */
  diet: z.strictObject({
    /** Happiness for each kind of food beyond the first. */
    moodPerExtraFood: z.number().min(0).max(20),
    /** Most happiness variety can give. */
    maxMood: z.number().min(0).max(50),
    /** A diet of this many kinds or fewer counts as poor (raises illness). */
    poorAtMost: z.number().int().min(0).max(5),
  }),
  /** Recovery speed resting at home, compared with on one's feet. */
  bedRestRecovery: z.number().min(1).max(5),
});
export type HealthDef = z.infer<typeof HealthDefSchema>;
