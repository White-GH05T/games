import { z } from 'zod';
import {
  DESTINATION_IDS,
  DISEASE_IDS,
  MISHAP_IDS,
  RESOURCE_IDS,
  SEASON_IDS,
  SKILL_IDS,
} from './ids.js';

const chance = z.number().min(0).max(1);
const range = z
  .strictObject({ min: z.number().min(0), max: z.number().min(0) })
  .refine((r) => r.min <= r.max, { message: 'min exceeds max' });

/** Something an expedition may bring back from a day of searching a destination. */
export const FindDefSchema = z.strictObject({
  resource: z.enum(RESOURCE_IDS),
  /** Chance per searching day that the party finds any. */
  chance,
  /** Whole units found per member on a day they find some, before the skill bonus. */
  perMember: range,
});
export type FindDef = z.infer<typeof FindDefSchema>;

/** A land beyond the valley. */
export const DestinationDefSchema = z.strictObject({
  id: z.enum(DESTINATION_IDS),
  name: z.string().min(1),
  description: z.string().min(1),
  /** Days on the road each way. */
  travelDays: z.number().min(0.25).max(10),
  /** Days spent searching once there, if the rations last. */
  searchDays: z.number().int().min(1).max(10),
  /** Chance per day away that something goes wrong, before season, skill and party size. */
  danger: chance,
  /** The skill that helps most there: the best member's level finds more and avoids harm. */
  skill: z.enum(SKILL_IDS),
  finds: z.array(FindDefSchema).min(1),
});
export type DestinationDef = z.infer<typeof DestinationDefSchema>;

export const MishapDefSchema = z.strictObject({
  id: z.enum(MISHAP_IDS),
  /** Relative weight among mishaps. */
  weight: z.number().min(0),
});
export type MishapDef = z.infer<typeof MishapDefSchema>;

/**
 * Expeditions: a party leaves the valley with food and water for a number of days, walks
 * to a land beyond it, searches there and comes back with what they found — or fewer of
 * them come back.
 */
export const ExpeditionsDefSchema = z.strictObject({
  /** Most people on one expedition. */
  maxParty: z.number().int().min(1).max(12),
  /** Most expeditions away at once. */
  maxActive: z.number().int().min(1).max(10),
  /** Most days of rations a party will carry. */
  maxSupplyDays: z.number().int().min(1).max(60),
  /** Units of finds each member can carry home. */
  carryPerMember: z.number().int().min(1).max(500),
  /** Multiplies the daily danger by season. */
  seasonDanger: z.record(z.enum(SEASON_IDS), z.number().min(0).max(10)),
  /** Danger taken off per skill level above the first of the best member (0.1 = 10%). */
  skillSafety: z.number().min(0).max(0.3),
  /** Danger taken off per member beyond the first (0.05 = 5%). */
  partySafety: z.number().min(0).max(0.3),
  mishaps: z.record(z.enum(MISHAP_IDS), MishapDefSchema),
  /** Illnesses caught on the road. */
  illnesses: z.array(z.enum(DISEASE_IDS)).min(1),
  /** Health points every member loses in an attack. */
  attackHarm: range,
  /** Share of the rations lost when supplies are lost. */
  suppliesLost: range.refine((r) => r.max <= 1, { message: 'cannot lose more than all' }),
  /** Days a delay adds to the stage of the journey under way. */
  delayDays: z.number().min(0.25).max(5),
  /** Health points lost per day on no food, and on no water (scaled by the shortfall). */
  hungerHarmPerDay: z.number().min(0).max(100),
  thirstHarmPerDay: z.number().min(0).max(100),
  /** The party turns for home when anyone's health falls below this (points). */
  turnBackHealth: z.number().min(0).max(100),
  /** Morale points the party gains from a journey that went well. */
  successMorale: z.number().min(0).max(50),
  /** Share of the time away counted as practice in the destination's skill. */
  practice: z.number().min(0).max(1),
  destinations: z.record(z.enum(DESTINATION_IDS), DestinationDefSchema),
});
export type ExpeditionsDef = z.infer<typeof ExpeditionsDefSchema>;
