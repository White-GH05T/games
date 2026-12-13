import { seasons, timing } from './data/calendar.js';
import { difficulties } from './data/difficulties.js';
import { resources } from './data/resources.js';
import { biomes, nodeKinds, poiKinds, worldGen } from './data/world.js';
import type { BiomeId, DifficultyId, NodeKindId, PoiKindId, ResourceId } from './ids.js';
import type { DifficultyDef, ResourceDef, SeasonDef, TimingDef } from './schemas.js';
import type { BiomeDef, NodeKindDef, PoiKindDef, WorldGenDef } from './world-schemas.js';

/** Bumped whenever definitions change in a way that affects saved games. */
export const GAME_DATA_VERSION = 2;

export interface GameData {
  readonly version: number;
  readonly resources: Readonly<Record<ResourceId, ResourceDef>>;
  readonly difficulties: Readonly<Record<DifficultyId, DifficultyDef>>;
  readonly seasons: readonly SeasonDef[];
  readonly timing: TimingDef;
  readonly biomes: Readonly<Record<BiomeId, BiomeDef>>;
  readonly nodeKinds: Readonly<Record<NodeKindId, NodeKindDef>>;
  readonly poiKinds: Readonly<Record<PoiKindId, PoiKindDef>>;
  readonly worldGen: WorldGenDef;
}

/** The built-in game definitions. Validated by `validateGameData` in tests and at startup. */
export const gameData: GameData = {
  version: GAME_DATA_VERSION,
  resources,
  difficulties,
  seasons,
  timing,
  biomes,
  nodeKinds,
  poiKinds,
  worldGen,
};
