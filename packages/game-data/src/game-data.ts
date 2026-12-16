import { buildings, construction } from './data/buildings.js';
import { seasons, timing } from './data/calendar.js';
import { difficulties } from './data/difficulties.js';
import { economy } from './data/economy.js';
import { resources } from './data/resources.js';
import { professions, skills, survivors } from './data/survivors.js';
import { biomes, nodeKinds, poiKinds, worldGen } from './data/world.js';
import { weather } from './data/weather.js';
import { crops, farming } from './data/farming.js';
import { diseases, health } from './data/health.js';
import { wildlife } from './data/wildlife.js';
import { exploration } from './data/exploration.js';
import { expeditions } from './data/expeditions.js';
import { sites } from './data/discoveries.js';
import { combat } from './data/combat.js';
import type { BuildingDef, ConstructionDef } from './building-schemas.js';
import type {
  BiomeId,
  BuildingId,
  CropId,
  DiseaseId,
  DifficultyId,
  NodeKindId,
  PoiKindId,
  ProfessionId,
  ResourceId,
  SkillId,
} from './ids.js';
import type { EconomyDef } from './economy-schemas.js';
import type { ProfessionDef, SkillDef, SurvivorDef } from './survivor-schemas.js';
import type { DifficultyDef, ResourceDef, SeasonDef, TimingDef } from './schemas.js';
import type { BiomeDef, NodeKindDef, PoiKindDef, WorldGenDef } from './world-schemas.js';
import type { WeatherDef } from './weather-schemas.js';
import type { CropDef, FarmingDef } from './farm-schemas.js';
import type { DiseaseDef, HealthDef } from './health-schemas.js';
import type { WildlifeDef } from './wildlife-schemas.js';
import type { ExplorationDef } from './exploration-schemas.js';
import type { ExpeditionsDef } from './expedition-schemas.js';
import type { SiteDef } from './discovery-schemas.js';
import type { CombatDef } from './combat-schemas.js';

/** Bumped whenever definitions change in a way that affects saved games. */
export const GAME_DATA_VERSION = 19;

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
  readonly economy: EconomyDef;
  readonly buildings: Readonly<Record<BuildingId, BuildingDef>>;
  readonly construction: ConstructionDef;
  readonly skills: Readonly<Record<SkillId, SkillDef>>;
  readonly professions: Readonly<Record<ProfessionId, ProfessionDef>>;
  readonly survivors: SurvivorDef;
  readonly weather: WeatherDef;
  readonly crops: Readonly<Record<CropId, CropDef>>;
  readonly farming: FarmingDef;
  readonly diseases: Readonly<Record<DiseaseId, DiseaseDef>>;
  readonly health: HealthDef;
  readonly wildlife: WildlifeDef;
  readonly exploration: ExplorationDef;
  readonly expeditions: ExpeditionsDef;
  /** Points of interest that can be searched, by kind. */
  readonly sites: Readonly<Partial<Record<PoiKindId, SiteDef>>>;
  /** Raids and fighting. */
  readonly combat: CombatDef;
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
  economy,
  buildings,
  construction,
  skills,
  professions,
  survivors,
  weather,
  crops,
  farming,
  diseases,
  health,
  wildlife,
  exploration,
  expeditions,
  sites,
  combat,
};
