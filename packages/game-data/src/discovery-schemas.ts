import { z } from 'zod';
import { POI_KIND_IDS, RESOURCE_IDS, SKILL_IDS } from './ids.js';

const range = z
  .strictObject({ min: z.number().int().min(0), max: z.number().int().min(0) })
  .refine((r) => r.min <= r.max, { message: 'min exceeds max' });

/** What searching a site can turn up. */
export const FindingDefSchema = z.discriminatedUnion('type', [
  z.strictObject({
    type: z.literal('goods'),
    id: z.string().min(1).max(32),
    name: z.string().min(1),
    description: z.string().min(1),
    weight: z.number().min(0),
    /** Whole units of each resource, before the searchers' skill bonus. */
    goods: z.array(z.strictObject({ resource: z.enum(RESOURCE_IDS), amount: range })).min(1),
  }),
  z.strictObject({
    /** People living in the ruins join the settlement. */
    type: z.literal('survivors'),
    id: z.string().min(1).max(32),
    name: z.string().min(1),
    description: z.string().min(1),
    weight: z.number().min(0),
    count: range,
  }),
  z.strictObject({
    /** An old map: the land around other points of interest comes out of the fog. */
    type: z.literal('map'),
    id: z.string().min(1).max(32),
    name: z.string().min(1),
    description: z.string().min(1),
    weight: z.number().min(0),
    /** Most points of interest it shows, nearest unexplored first. */
    sites: z.number().int().min(1).max(10),
    /** Tiles revealed around each. */
    radius: z.number().int().min(1).max(20),
  }),
  z.strictObject({
    type: z.literal('nothing'),
    id: z.string().min(1).max(32),
    name: z.string().min(1),
    description: z.string().min(1),
    weight: z.number().min(0),
  }),
]);
export type FindingDef = z.infer<typeof FindingDefSchema>;

/** A kind of point of interest that can be searched, once. */
export const SiteDefSchema = z.strictObject({
  kind: z.enum(POI_KIND_IDS),
  /** Hours of work (at full speed) to search it through. */
  searchHours: z.number().positive().max(500),
  /** The skill searching trains; the best searcher's level multiplies goods found. */
  skill: z.enum(SKILL_IDS),
  /** Chance per hour of searching that a searcher is hurt. */
  injuryChancePerHour: z.number().min(0).max(1),
  findings: z.array(FindingDefSchema).min(1),
});
export type SiteDef = z.infer<typeof SiteDefSchema>;
