import { z } from 'zod';
import { CROP_IDS, RESOURCE_IDS, SEASON_IDS } from './ids.js';

const hexColor = z.string().regex(/^#[0-9a-f]{6}$/i, 'must be a #rrggbb colour');

export const CropDefSchema = z.strictObject({
  id: z.enum(CROP_IDS),
  name: z.string().min(1),
  description: z.string().min(1),
  /** What the harvest yields. */
  resource: z.enum(RESOURCE_IDS),
  /** Days from planting to ripe at a growth rate of 1 (season and weather vary it). */
  growDays: z.number().positive().max(120),
  /** Whole units harvested per field tile on average soil. */
  yieldPerTile: z.number().positive().max(100),
  /** Worker-hours to plant one tile. */
  plantHoursPerTile: z.number().positive().max(24),
  /** Worker-hours to harvest one tile. */
  harvestHoursPerTile: z.number().positive().max(24),
  /** Seasons in which planting may start. */
  plantSeasons: z.array(z.enum(SEASON_IDS)).min(1),
  /** A growing or ripe crop dies when the temperature falls below this, in °C. */
  frostKillC: z.number().min(-40).max(20),
  /** Colours of the young and the ripe crop. */
  colors: z.strictObject({ young: hexColor, ripe: hexColor }),
});
export type CropDef = z.infer<typeof CropDefSchema>;

export const FarmingDefSchema = z
  .strictObject({
    /** Fields need at least this soil fertility (0–100, averaged over the footprint). */
    minFertility: z.number().min(0).max(100),
    /** Yield multiplier on the poorest farmable soil and on the richest (fertility 100). */
    yieldAtMinFertility: z.number().positive().max(5),
    yieldAtMaxFertility: z.number().positive().max(5),
    /** Share of a ripe crop lost each day it is left unharvested. */
    ripeLossPerDay: z.number().min(0).max(1),
  })
  .refine((f) => f.yieldAtMinFertility <= f.yieldAtMaxFertility, {
    message: 'yieldAtMinFertility must not exceed yieldAtMaxFertility',
  });
export type FarmingDef = z.infer<typeof FarmingDefSchema>;
