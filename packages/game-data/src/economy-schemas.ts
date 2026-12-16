import { z } from 'zod';
import { RESOURCE_IDS } from './ids.js';

export const EconomyDefSchema = z.strictObject({
  needs: z.strictObject({
    /** Food energy (resource `nutrition` points) each survivor eats per day. */
    nutritionPerSurvivorPerDay: z.number().positive().max(100),
    /** Whole units of water each survivor drinks per day. */
    waterPerSurvivorPerDay: z.number().positive().max(100),
    /** Hours (0–23) at which meals are eaten; each meal covers an equal share of the day. */
    mealHours: z
      .array(z.number().int().min(0).max(23))
      .min(1)
      .max(24)
      .refine((hours) => hours.every((h, i) => i === 0 || (hours[i - 1] as number) < h), {
        message: 'must be distinct and in increasing order',
      }),
  }),
  heating: z.strictObject({
    /** Resources burned to keep the camp warm, in order of preference. */
    fuels: z.array(z.enum(RESOURCE_IDS)).min(1),
    /** Homes are heated at night whenever it is colder than this, in °C. */
    comfortC: z.number().min(-20).max(30),
    /** Fuel units burned per hour for each degree below comfort. */
    fuelPerDegreeHour: z.number().positive().max(10),
    /** Below this temperature, survivors outdoors suffer from the cold even by day. */
    exposureC: z.number().min(-60).max(20),
  }),
});
export type EconomyDef = z.infer<typeof EconomyDefSchema>;
