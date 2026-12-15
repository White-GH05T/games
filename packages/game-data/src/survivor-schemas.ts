import { z } from 'zod';
import { PROFESSION_IDS, SKILL_IDS } from './ids.js';

const hexColor = z.string().regex(/^#[0-9a-f]{6}$/i, 'must be a #rrggbb colour');
/** Points on the 0–100 scale every survivor attribute uses. */
const points = z.number().min(0).max(100);
const rate = z.number().min(0).max(100);

export const SkillDefSchema = z.strictObject({
  id: z.enum(SKILL_IDS),
  name: z.string().min(1),
  description: z.string().min(1),
});
export type SkillDef = z.infer<typeof SkillDefSchema>;

export const ProfessionDefSchema = z.strictObject({
  id: z.enum(PROFESSION_IDS),
  name: z.string().min(1),
  /** The skill this trade trains and is judged by when filling jobs. */
  skill: z.enum(SKILL_IDS),
  /** Shirt colour of survivors in this trade. */
  color: hexColor,
});
export type ProfessionDef = z.infer<typeof ProfessionDefSchema>;

export const SurvivorDefSchema = z
  .strictObject({
    /** First names new survivors are given (picked at random, deterministically). */
    names: z.array(z.string().min(1).max(24)).min(20),
    age: z.strictObject({ min: z.number().int().min(14).max(80), max: z.number().int().max(90) }),
    /** Starting skill experience: each skill gets 0…max hours. */
    startingExperienceHours: z.number().min(0).max(1000),
    /** Experience hours needed to reach each level after the first, increasing. */
    skillLevels: z
      .array(z.number().positive())
      .min(1)
      .max(20)
      .refine((l) => l.every((h, i) => i === 0 || (l[i - 1] as number) < h), {
        message: 'must increase',
      }),
    /** Extra output per skill level above the first (0.1 = +10% per level). */
    skillBonusPerLevel: z.number().min(0).max(1),
    /** Walking speed on flat grass in tiles per game hour. */
    walkTilesPerHour: z.number().positive().max(240),
    /** Extra walking cost of a tile with a tree or boulder on it. */
    obstacleCost: z.number().min(1).max(10),
    needs: z.strictObject({
      /** Points per hour; meals bring hunger and thirst back down. */
      hungerPerHour: rate,
      thirstPerHour: rate,
      /** Points one full meal takes off hunger and thirst. */
      mealHungerRelief: points,
      mealThirstRelief: points,
      /** Energy points per hour by activity. */
      energyWorkPerHour: rate,
      energyWalkPerHour: rate,
      energyRestPerHour: rate,
      energySleepInBedPerHour: rate,
      energySleepOutsidePerHour: rate,
      /** Hunger or thirst at or above this harms health. */
      critical: points,
      /** Health points lost per hour while starving, parched, or cold at night. */
      starvationDamagePerHour: rate,
      dehydrationDamagePerHour: rate,
      coldDamagePerHour: rate,
      /** Health points regained per hour while fed and watered (doubled in bed). */
      healPerHour: rate,
      /** Below this energy survivors stop work to rest, resuming at `rested`. */
      exhausted: points,
      rested: points,
      /** Below this health survivors stay home to recover. */
      unwell: points,
      /** Hour survivors go to bed and the hour they get up (work starts later). */
      bedtimeHour: z.number().int().min(12).max(23),
      wakeHour: z.number().int().min(0).max(11),
    }),
    mood: z.strictObject({
      /** Happiness before circumstances (0–100). */
      baseHappiness: points,
      /** Happiness changes by circumstance, in points. */
      homeless: z.number().min(-100).max(0),
      hungry: z.number().min(-100).max(0),
      thirsty: z.number().min(-100).max(0),
      tired: z.number().min(-100).max(0),
      cold: z.number().min(-100).max(0),
      unwell: z.number().min(-100).max(0),
      employed: z.number().min(0).max(100),
      /** Morale lost by everyone when someone dies, recovering at `griefRecoveryPerDay`. */
      deathGrief: z.number().min(0).max(100),
      griefRecoveryPerDay: z.number().min(0).max(100),
      /** Points per hour happiness and morale move toward their targets. */
      happinessChangePerHour: rate,
      moraleChangePerHour: rate,
      /** Work speed at 0 and at 100 morale; 50 morale is in between. */
      workSpeedAtZeroMorale: z.number().positive().max(2),
      workSpeedAtFullMorale: z.number().positive().max(2),
      /** Work speed while exhausted (energy below `needs.exhausted` × 2). */
      tiredWorkSpeed: z.number().positive().max(1),
    }),
    immigration: z.strictObject({
      /** Hour of the day newcomers may arrive. */
      hour: z.number().int().min(0).max(23),
      /** Days of food and water the stockpile must hold for everyone. */
      daysOfSupplies: z.number().min(0).max(30),
      /** Average morale needed. */
      minMorale: points,
      /** Most newcomers in one day (fewer if beds run short). */
      maxPerDay: z.number().int().min(1).max(10),
      /** Newcomers appear this many tiles from the camp and walk in. */
      arrivalDistance: z.number().int().min(2).max(60),
    }),
    /** Node expansions the pathfinder may spend per tick (at least one path per tick). */
    pathBudgetPerTick: z.number().int().min(100).max(1_000_000),
    /** Node expansions after which a single search gives up. */
    maxSearchNodes: z.number().int().min(100).max(1_000_000),
  })
  .refine((d) => d.age.min <= d.age.max, { message: 'age.min must not exceed age.max' })
  .refine((d) => d.needs.exhausted < d.needs.rested, {
    message: 'needs.exhausted must be below needs.rested',
  });
export type SurvivorDef = z.infer<typeof SurvivorDefSchema>;
