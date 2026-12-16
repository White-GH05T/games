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
export const ResourceAmountsSchema = z.partialRecord(z.enum(RESOURCE_IDS), amount);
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

/**
 * A crop field: farmers plant, the crop grows on its own (faster when tended), and farmers
 * harvest it. Fertility, irrigation, season and weather decide how fast and how much.
 */
const FarmProductionSchema = z.strictObject({
  type: z.literal('farm'),
  /** Fields with a river or lake within this many tiles are irrigated. */
  irrigationRadius: z.number().int().min(0).max(20),
  /** Growth multiplier when irrigated. */
  irrigatedGrowth: z.number().min(1).max(3),
  /** Extra growth (share) while every job is filled and tending; partial tending in proportion. */
  tendedGrowth: z.number().min(0).max(2),
});

/**
 * Livestock: a herd that eats, breeds when cared for, gives products every day, and whose
 * surplus beyond the pen's capacity is slaughtered for meat.
 */
const HusbandryProductionSchema = z.strictObject({
  type: z.literal('husbandry'),
  /** Plural name of the animals, e.g. "Sheep". */
  animal: z.string().min(1),
  /** Animals a newly built pen starts with (caught from the wild). */
  startingAnimals: z.number().int().min(1).max(20),
  /** Most animals the pen holds. */
  capacity: z.number().int().min(1).max(100),
  /** Food the herd eats: nutrition per animal per day, taken from `feeds` in order. */
  nutritionPerAnimalPerDay: z.number().positive().max(20),
  feeds: z.array(z.enum(RESOURCE_IDS)).min(1),
  /** Worker-hours of care each animal needs per day. */
  careHoursPerAnimalPerDay: z.number().positive().max(24),
  /** Chance per animal per day of a birth, when fed and fully cared for. */
  birthsPerAnimalPerDay: z.number().min(0).max(1),
  /** Gathered every day per animal, scaled by care (e.g. wool). */
  productsPerAnimalPerDay: ResourceAmountsSchema,
  /** What slaughtering one animal yields. */
  slaughter: ResourceAmountsSchema,
});

/**
 * Treats the sick and those too ill or hurt to work: patients rest here, suffer less while
 * a healer looks after them, and recover faster when there is medicine.
 */
const CareProductionSchema = z.strictObject({
  type: z.literal('care'),
  /** Beds for patients. */
  patients: z.number().int().min(1).max(50),
  /** Recovery speed for a patient given medicine (1 = on one's feet). */
  recoveryFactor: z.number().min(1).max(10),
  /** Share of an illness's harm a patient in a healer's care still suffers. */
  harmFactor: z.number().min(0).max(1),
  /** Medicine each treated patient uses per day. */
  medicinePerPatientPerDay: z.number().min(0).max(10),
});

/**
 * Guards drill: their work trains them for fighting (nothing is produced), and when
 * raiders come they are first up the watchtowers.
 */
const DrillProductionSchema = z.strictObject({
  type: z.literal('drill'),
});

export const ProductionDefSchema = z.discriminatedUnion('type', [
  GatherProductionSchema,
  CollectProductionSchema,
  CraftProductionSchema,
  FarmProductionSchema,
  HusbandryProductionSchema,
  CareProductionSchema,
  DrillProductionSchema,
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
  /** Tiles around the building that wild animals keep away from (a fire, light, noise). */
  ward: z.number().int().min(1).max(30).optional(),
  /** How far (tiles, from the footprint's edge) the building sees through the fog of war. */
  sight: z.number().int().min(0).max(40).optional(),
  /**
   * Land the finished building claims for the settlement: every tile whose centre lies
   * within this many tiles of the footprint's centre. New buildings may only go up on
   * claimed land.
   */
  claim: z.number().int().min(1).max(256).optional(),
  /** Barriers: share of each raider's blow the finished building shrugs off. */
  armour: z.number().min(0).max(0.95).optional(),
  /** A watchtower: its crew shoot at raiders within range once a fighting round. */
  tower: z
    .strictObject({
      /** Survivors who climb it when raiders come. */
      crew: z.number().int().min(1).max(10),
      /** Tiles from the footprint's centre. */
      range: z.number().int().min(1).max(30),
      /** Chance per round that a shot finds a raider. */
      hitChance: z.number().min(0).max(1),
      damage: z
        .strictObject({ min: z.number().min(0).max(200), max: z.number().min(0).max(200) })
        .refine((r) => r.min <= r.max, { message: 'min must not exceed max' }),
    })
    .optional(),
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
  /**
   * Raiders cannot cross it (even a gate survivors walk through): they must break it down
   * or go round.
   */
  barrier: z.boolean().optional(),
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
    /** How far from the camp (in tiles) an exhausted gathering building looks for a new site. */
    relocationRadius: z.number().int().min(5).max(100),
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
