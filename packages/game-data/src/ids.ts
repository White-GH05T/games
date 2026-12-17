/**
 * Canonical definition IDs. Declared as const tuples so that every reference to an ID is
 * type-checked and every definition table is checked for completeness at compile time.
 */
export const RESOURCE_IDS = [
  'wood',
  'stone',
  'iron',
  'clay',
  'water',
  'food',
  'grain',
  'meat',
  'vegetables',
  'fuel',
  'tools',
  'medicine',
  'clothing',
  'steel',
] as const;
export type ResourceId = (typeof RESOURCE_IDS)[number];

/** Kinds of storage. Each resource is kept in one kind; capacity is shared per kind. */
export const STORAGE_KIND_IDS = ['stockpile', 'granary', 'warehouse', 'cistern'] as const;
export type StorageKindId = (typeof STORAGE_KIND_IDS)[number];

export const DIFFICULTY_IDS = ['easy', 'normal', 'hard'] as const;
export type DifficultyId = (typeof DIFFICULTY_IDS)[number];

export const SEASON_IDS = ['spring', 'summer', 'autumn', 'winter'] as const;
export type SeasonId = (typeof SEASON_IDS)[number];

/** Kinds of weather. Each season draws its weather from weighted spells of these. */
export const WEATHER_IDS = [
  'clear',
  'cloudy',
  'fog',
  'rain',
  'storm',
  'heatwave',
  'snow',
  'blizzard',
  'coldSnap',
] as const;
export type WeatherId = (typeof WEATHER_IDS)[number];

export const AGE_IDS = ['primitive', 'agricultural', 'industrial', 'advanced'] as const;
export type AgeId = (typeof AGE_IDS)[number];

export const BIOME_IDS = [
  'lake',
  'river',
  'shore',
  'marsh',
  'grassland',
  'meadow',
  'forest',
  'pineForest',
  'rocky',
  'mountain',
  'snow',
] as const;
export type BiomeId = (typeof BIOME_IDS)[number];

/** Harvestable things placed on the map by world generation. */
export const NODE_KIND_IDS = [
  'oak',
  'pine',
  'berryBush',
  'rock',
  'ironOre',
  'clayPit',
  'fishShoal',
] as const;
export type NodeKindId = (typeof NODE_KIND_IDS)[number];

/** Points of interest: places to explore (Phase 7) or threats (Phase 8). */
export const POI_KIND_IDS = ['ruins', 'wolfDen', 'banditCamp'] as const;
export type PoiKindId = (typeof POI_KIND_IDS)[number];

/** Buildings. `camp` is the pre-placed starting camp; the rest are built by players. */
export const BUILDING_IDS = [
  'camp',
  'shelter',
  'woodcutter',
  'quarry',
  'forager',
  'fishingHut',
  'waterCollector',
  'clayDigger',
  'toolWorkshop',
  'stockpileYard',
  'granary',
  'cistern',
  'storehouse',
  'field',
  'pen',
  'herbalist',
  'healer',
  'watchfire',
  'outpost',
  'palisade',
  'gate',
  'watchtower',
  'guardhouse',
] as const;
export type BuildingId = (typeof BUILDING_IDS)[number];

export const BUILDING_CATEGORY_IDS = [
  'camp',
  'housing',
  'gathering',
  'farming',
  'health',
  'defence',
  'territory',
  'workshop',
  'storage',
] as const;
export type BuildingCategoryId = (typeof BUILDING_CATEGORY_IDS)[number];

export const WORLD_SIZE_IDS = ['small', 'medium', 'large'] as const;
export type WorldSizeId = (typeof WORLD_SIZE_IDS)[number];

/** What survivors get better at by doing it. */
export const SKILL_IDS = [
  'construction',
  'woodcutting',
  'mining',
  'foraging',
  'fishing',
  'crafting',
  'farming',
  'herding',
  'medicine',
  'labour',
  'combat',
] as const;
export type SkillId = (typeof SKILL_IDS)[number];

/**
 * A survivor's current trade, decided by the job they hold. `labourer` is anyone without a
 * job; `builder` is anyone assigned to a construction site.
 */
export const PROFESSION_IDS = [
  'labourer',
  'builder',
  'woodcutter',
  'stonecutter',
  'forager',
  'fisher',
  'waterCarrier',
  'clayDigger',
  'toolmaker',
  'farmer',
  'herder',
  'herbalist',
  'healer',
  'guard',
] as const;
export type ProfessionId = (typeof PROFESSION_IDS)[number];

/** Crops a field can grow. */
export const CROP_IDS = ['wheat', 'vegetables'] as const;
export type CropId = (typeof CROP_IDS)[number];

/** Illnesses survivors can catch. */
export const DISEASE_IDS = ['chill', 'fever', 'flux'] as const;
export type DiseaseId = (typeof DISEASE_IDS)[number];

/** Lands beyond the valley that expeditions can travel to. */
export const DESTINATION_IDS = ['riverMeadows', 'oldQuarry', 'farWoods', 'emptyTown'] as const;
export type DestinationId = (typeof DESTINATION_IDS)[number];

/** What can go wrong on an expedition. */
export const MISHAP_IDS = ['injury', 'illness', 'lostSupplies', 'attack', 'delay'] as const;
export type MishapId = (typeof MISHAP_IDS)[number];
