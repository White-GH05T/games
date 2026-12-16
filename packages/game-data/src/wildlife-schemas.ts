import { z } from 'zod';
import { SEASON_IDS } from './ids.js';

const RangeSchema = (max: number) =>
  z
    .strictObject({ min: z.number().min(0).max(max), max: z.number().min(0).max(max) })
    .refine((r) => r.min <= r.max, { message: 'min must not exceed max' });

/**
 * Wolves: packs hunt from the wolf dens near the settlement, after people out in the open
 * and penned animals. Wards (the camp fire, watchfires) keep them away.
 */
export const WolvesDefSchema = z.strictObject({
  packSize: RangeSchema(12),
  /** Dens within this many tiles of the camp hunt the settlement. */
  denRange: z.number().int().min(5).max(300),
  /** A pack hunts prey within this many tiles of its den. */
  huntRadius: z.number().int().min(3).max(200),
  /** Chance per hour that a den's pack sets out, by day. */
  chancePerHour: z.number().min(0).max(1),
  /** Multiplier at night. */
  nightFactor: z.number().min(0).max(20),
  /** Multipliers per season (1 when absent). */
  seasons: z.partialRecord(z.enum(SEASON_IDS), z.number().min(0).max(20)),
  walkTilesPerHour: z.number().positive().max(300),
  /** A den's pack rests this long after setting out. */
  restHours: z.number().int().min(0).max(240),
  /** A hunt that has not reached its prey by then is abandoned. */
  giveUpHours: z.number().positive().max(48),
  /** How close (tiles) a pack must get to strike. */
  attackRange: z.number().positive().max(5),
  attack: z.strictObject({
    /** Health a survivor loses. */
    harm: RangeSchema(100),
    /** Days the wounds keep them in bed. */
    days: RangeSchema(30),
    /** Animals taken from a pen. */
    animals: RangeSchema(10),
  }),
});
export type WolvesDef = z.infer<typeof WolvesDefSchema>;

export const WildlifeDefSchema = z.strictObject({ wolves: WolvesDefSchema });
export type WildlifeDef = z.infer<typeof WildlifeDefSchema>;
