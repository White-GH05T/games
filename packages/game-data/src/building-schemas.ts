import { z } from 'zod';
import {
  AGE_IDS,
  BUILDING_CATEGORY_IDS,
  BUILDING_IDS,
  PROFESSION_IDS,
  NODE_KIND_IDS,
  RESOURCE_IDS,
  STORAGE_KIND_IDS,
} from './ids.js';

const amount = z.number().positive().max(10_000);
/** Whole (or fractional) units of resources, e.g. a construction cost. */
const ResourceAmountsSchema = z.partialRecord(z.enum(RESOURCE_IDS), amount);
export type ResourceAmounts = z.infer<typeof ResourceAmountsSchema>;

/** Harvests resource nodes (trees, rocks, bushes, fish) within a radius. Nodes run out. */
const GatherProductionSchema = z.strictObject({
  type: z.literal('gather'),
  nodeKinds: z.array(z.enum(NODE_KIND_IDS)).min(1),
  /** Tiles from the building's centre to a node's tile centre. */
  radius: z.number().int().min(1).max(20),
  /** Units harvested per worker per working hour, before modifiers. */
  perWorkerHour: z.number().positive().max(100),
});

/** Draws an unlimited resource from the surroundings, e.g. water from a river or lake. */
const CollectProductionSchema = z.strictObject({
  type: z.literal('collect'),
  resource: z.enum(RESOURCE_IDS),
  perWorkerHour: z.number().positive().max(100),
});

/** Turns inputs into outputs. A batch takes `workerHours` of labour. */
const CraftProductionSchema = z.strictObject({
  type: z.literal('craft'),
  inputs: ResourceAmountsSchema,
  outputs: ResourceAmountsSchema,
  workerHours: z.number().positive().max(100),
});

export const ProductionDefSchema = z.discriminatedUnion('type', [
  GatherProductionSchema,
  CollectProductionSchema,
  CraftProductionSchema,
]);
export type ProductionDef = z.infer<typeof ProductionDefSchema>;

/**
 * One level of a building. Level 1 is what gets built; later levels are upgrades. Each
 * level's numbers replace the previous level's (they are not added).
 */
export const BuildingLevelSchema = z.strictObject({
  name: z.string().min(1),
  /** Paid in full when construction (or the upgrade) is ordered. */
  cost: ResourceAmountsSchema,
  /** Labour to finish: one builder working one hour contributes one builder-hour. */
  buildHours: z.number().positive().max(1000),
  /** Most survivors that can build at once. */
  maxBuilders: z.number().int().min(1).max(20),
  /** Job slots once built. */
  workers: z.number().int().min(0).max(20),
  /** Survivors the building houses. */
  housing: z.number().int().min(0).max(100),
  /** Whole units of storage added per storage kind. */
  storage: z.partialRecord(z.enum(STORAGE_KIND_IDS), z.number().int().positive().max(100_000)),
  /** Consumed every midnight; unpaid maintenance wears the building down. */
  maintenancePerDay: ResourceAmountsSchema,
  production: ProductionDefSchema.optional(),
});
export type BuildingLevel = z.infer<typeof BuildingLevelSchema>;

export const BuildingDefSchema = z.strictObject({
  id: z.enum(BUILDING_IDS),
  name: z.string().min(1),
  description: z.string().min(1),
  category: z.enum(BUILDING_CATEGORY_IDS),
  /** False for buildings the game places itself (the starting camp). */
  buildable: z.boolean(),
  unlockedInAge: z.enum(AGE_IDS),
  /** Size in tiles before rotation: `width` along x, `depth` along z. */
  footprint: z.strictObject({
    width: z.number().int().min(1).max(8),
    depth: z.number().int().min(1).max(8),
  }),
  maxHealth: z.number().int().min(1).max(10_000),
  /** The trade of the building's workers; required when any level has jobs. */
  profession: z.enum(PROFESSION_IDS).optional(),
  /** Survivors may walk across the footprint (open camps and yards). */
  walkable: z.boolean().optional(),
  placement: z.strictObject({
    /** Requires a water tile within this many tiles of the footprint. */
    nearWater: z.number().int().min(1).max(20).optional(),
  }),
  levels: z.array(BuildingLevelSchema).min(1).max(5),
});
export type BuildingDef = z.infer<typeof BuildingDefSchema>;

export const ConstructionDefSchema = z
  .strictObject({
    /** Survivors build and work from `start` (inclusive) to `end` (exclusive), 0–24. */
    workHours: z.strictObject({
      start: z.number().int().min(0).max(23),
      end: z.number().int().min(1).max(24),
    }),
    /** Largest corner height difference (normalized) allowed across a footprint. */
    maxFootprintRise: z.number().positive().max(1),
    /** Share of everything paid into a building that demolishing it returns. */
    demolitionRefund: z.number().min(0).max(1),
    /** Share of max health restored each day maintenance is paid in full. */
    repairPerDay: z.number().min(0).max(1),
    /** Share of max health lost each day maintenance is not paid in full. */
    decayPerDay: z.number().positive().max(1),
    /**
     * Below this share of max health, output falls in proportion (at half this share,
     * half the output).
     */
    fullOutputHealth: z.number().min(0).max(1),
  })
  .refine((c) => c.workHours.start < c.workHours.end, {
    message: 'workHours.start must be before workHours.end',
    path: ['workHours'],
  });
export type ConstructionDef = z.infer<typeof ConstructionDefSchema>;
