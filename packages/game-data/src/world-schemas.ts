import { z } from 'zod';
import { BIOME_IDS, NODE_KIND_IDS, POI_KIND_IDS, RESOURCE_IDS, WORLD_SIZE_IDS } from './ids.js';

const unit = z.number().min(0).max(1);
const hexColor = z.string().regex(/^#[0-9a-f]{6}$/i, 'must be a #rrggbb colour');

export const BiomeDefSchema = z.strictObject({
  id: z.enum(BIOME_IDS),
  name: z.string().min(1),
  description: z.string().min(1),
  /** Base colour used by terrain, minimap and UI. */
  color: hexColor,
  /** Buildings may be placed here (slope permitting). */
  buildable: z.boolean(),
  /** Survivors can walk here. */
  passable: z.boolean(),
  /** Tile is covered by water. */
  water: z.boolean(),
  /** Base agricultural fertility, 0–100, before moisture and river bonuses. */
  baseFertility: z.number().int().min(0).max(100),
  /** Relative walking cost (1 = open ground). Used by pathfinding in Phase 5. */
  movementCost: z.number().min(1).max(10),
});
export type BiomeDef = z.infer<typeof BiomeDefSchema>;

export const NodeKindDefSchema = z.strictObject({
  id: z.enum(NODE_KIND_IDS),
  name: z.string().min(1),
  resource: z.enum(RESOURCE_IDS),
  /** Whole units available when the node is generated. */
  amount: z.strictObject({ min: z.number().int().positive(), max: z.number().int().positive() }),
  /** Whether the node blocks walking and building on its tile. */
  blocking: z.boolean(),
  /** Share of its generated amount a harvested node grows back each day (bushes, fish). */
  regrowPerDay: z.number().min(0).max(1).optional(),
});
export type NodeKindDef = z.infer<typeof NodeKindDefSchema>;

export const PoiKindDefSchema = z.strictObject({
  id: z.enum(POI_KIND_IDS),
  name: z.string().min(1),
  description: z.string().min(1),
  /** Dangerous places spawn threats (Phase 8); others reward exploration (Phase 7). */
  dangerous: z.boolean(),
  /** Radius in tiles of the area the point of interest affects. */
  radius: z.number().int().min(1).max(20),
  /** How many to place on each world size. */
  count: z.record(z.enum(WORLD_SIZE_IDS), z.number().int().min(0).max(40)),
  biomes: z.array(z.enum(BIOME_IDS)).min(1),
  /** Minimum distance in tiles from the starting camp. */
  minDistanceFromStart: z.number().int().min(0),
});
export type PoiKindDef = z.infer<typeof PoiKindDefSchema>;

const FieldNoiseSchema = z.strictObject({
  /** Noise cycles per tile (lower = larger features). */
  frequency: z.number().positive().max(1),
  octaves: z.number().int().min(1).max(8),
});

export const WorldGenDefSchema = z
  .strictObject({
    /** Bumped whenever generation output changes for an existing seed. */
    version: z.number().int().positive(),
    /** Map edge length in tiles; a multiple of the 32-tile render chunk. */
    sizes: z.record(
      z.enum(WORLD_SIZE_IDS),
      z
        .number()
        .int()
        .min(64)
        .max(512)
        .refine((n) => n % 32 === 0, 'must be a multiple of 32'),
    ),
    /** World units of elevation for a normalized height of 1. */
    heightScale: z.number().positive().max(100),
    height: FieldNoiseSchema.extend({
      /** Ridged-noise mountain ranges. */
      mountainFrequency: z.number().positive().max(1),
      mountainStrength: unit,
    }),
    moisture: FieldNoiseSchema,
    temperature: FieldNoiseSchema.extend({
      /** How much colder the north edge is than the south (0–1). */
      latitudeGradient: unit,
      /** How much colder the highest peaks are (0–1). */
      elevationCooling: unit,
    }),
    /** Normalized elevation thresholds, in increasing order. */
    levels: z.strictObject({
      lake: unit,
      shore: unit,
      rocky: unit,
      mountain: unit,
      snow: unit,
    }),
    /** Moisture/temperature thresholds for biome classification. */
    climate: z.strictObject({
      marshMoisture: unit,
      forestMoisture: unit,
      meadowMoisture: unit,
      coldTemperature: unit,
    }),
    rivers: z.strictObject({
      count: z.record(z.enum(WORLD_SIZE_IDS), z.number().int().min(0).max(40)),
      /** Normalized source elevation range. */
      sourceMin: unit,
      sourceMax: unit,
      minLength: z.number().int().min(2),
      /** Normalized depth carved below the banks. */
      carveDepth: unit,
      /** Tiles of flow after which a river widens to two tiles. */
      widenAfter: z.number().int().min(1),
    }),
    /** Maximum normalized height difference across a tile for it to be buildable. */
    maxBuildableSlope: unit,
    /** Probability per tile of each node kind, by biome. */
    vegetation: z.array(
      z.strictObject({ biome: z.enum(BIOME_IDS), node: z.enum(NODE_KIND_IDS), density: unit }),
    ),
    /** Clustered mineral and clay deposits driven by their own noise fields. */
    deposits: z.array(
      z.strictObject({
        node: z.enum(NODE_KIND_IDS),
        biomes: z.array(z.enum(BIOME_IDS)).min(1),
        frequency: z.number().positive().max(1),
        /** Noise value above which the deposit exists. */
        threshold: z.number().min(-1).max(1),
        /** Probability of a node on each tile inside the deposit. */
        density: unit,
      }),
    ),
    start: z.strictObject({
      /** Radius in tiles of the starting area that must contain the essentials. */
      radius: z.number().int().min(4).max(40),
      minWaterTiles: z.number().int().min(1),
      minTrees: z.number().int().min(0),
      minRocks: z.number().int().min(0),
      minFertileTiles: z.number().int().min(0),
      /** Fertility (0–100) a tile needs to count as farmland. */
      fertileThreshold: z.number().int().min(0).max(100),
    }),
  })
  .refine(
    (w) =>
      w.levels.lake < w.levels.shore &&
      w.levels.shore < w.levels.rocky &&
      w.levels.rocky < w.levels.mountain &&
      w.levels.mountain < w.levels.snow,
    { message: 'levels must be strictly increasing: lake < shore < rocky < mountain < snow' },
  )
  .refine((w) => w.rivers.sourceMin < w.rivers.sourceMax, {
    message: 'rivers.sourceMin must be below sourceMax',
  });
export type WorldGenDef = z.infer<typeof WorldGenDefSchema>;
