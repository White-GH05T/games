import type { z } from 'zod';
import type { GameData } from './game-data.js';
import { BuildingDefSchema, ConstructionDefSchema } from './building-schemas.js';
import { EconomyDefSchema } from './economy-schemas.js';
import { ProfessionDefSchema, SkillDefSchema, SurvivorDefSchema } from './survivor-schemas.js';
import { SEASON_IDS, STORAGE_KIND_IDS } from './ids.js';
import { WeatherDefSchema } from './weather-schemas.js';
import { CropDefSchema, FarmingDefSchema } from './farm-schemas.js';
import { DiseaseDefSchema, HealthDefSchema } from './health-schemas.js';
import { WildlifeDefSchema } from './wildlife-schemas.js';
import { ExplorationDefSchema } from './exploration-schemas.js';
import { ExpeditionsDefSchema } from './expedition-schemas.js';
import { CombatDefSchema } from './combat-schemas.js';
import { SiteDefSchema } from './discovery-schemas.js';
import {
  BiomeDefSchema,
  NodeKindDefSchema,
  PoiKindDefSchema,
  WorldGenDefSchema,
} from './world-schemas.js';
import {
  DifficultyDefSchema,
  ResourceDefSchema,
  SeasonDefSchema,
  TimingDefSchema,
} from './schemas.js';

/**
 * Validates every definition against its schema and checks cross-references between
 * definitions. Returns a list of human-readable problems; an empty list means valid.
 */
export function validateGameData(data: GameData): string[] {
  const issues: string[] = [];

  const check = (where: string, schema: z.ZodType, value: unknown): void => {
    const parsed = schema.safeParse(value);
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        issues.push(
          `${where}${issue.path.length ? '.' + issue.path.join('.') : ''}: ${issue.message}`,
        );
      }
    }
  };

  for (const [key, def] of Object.entries(data.resources)) {
    check(`resources.${key}`, ResourceDefSchema, def);
    if (def.id !== key) issues.push(`resources.${key}: id "${def.id}" does not match its key`);
    if (def.category === 'food' && def.nutrition === undefined) {
      issues.push(`resources.${key}: food resources must define nutrition`);
    }
    if (def.category !== 'food' && def.nutrition !== undefined) {
      issues.push(`resources.${key}: only food resources may define nutrition`);
    }
  }

  for (const [key, def] of Object.entries(data.difficulties)) {
    check(`difficulties.${key}`, DifficultyDefSchema, def);
    if (def.id !== key) issues.push(`difficulties.${key}: id "${def.id}" does not match its key`);
    for (const resourceId of Object.keys(def.startingResources)) {
      if (!(resourceId in data.resources)) {
        issues.push(`difficulties.${key}.startingResources: unknown resource "${resourceId}"`);
      }
    }
  }

  data.seasons.forEach((season, i) => check(`seasons[${i}]`, SeasonDefSchema, season));
  const seasonOrder = data.seasons.map((s) => s.id).join(',');
  if (seasonOrder !== SEASON_IDS.join(',')) {
    issues.push(`seasons: expected order ${SEASON_IDS.join(',')}, got ${seasonOrder}`);
  }

  check('timing', TimingDefSchema, data.timing);

  check('economy', EconomyDefSchema, data.economy);
  for (const fuel of data.economy.heating.fuels) {
    if (!(fuel in data.resources)) issues.push(`economy.heating.fuels: unknown resource "${fuel}"`);
  }
  // Every difficulty's starting stockpile must fit in the camp's storage.
  for (const [key, def] of Object.entries(data.difficulties)) {
    for (const kind of STORAGE_KIND_IDS) {
      let total = 0;
      for (const [resourceId, amount] of Object.entries(def.startingResources)) {
        const resource = data.resources[resourceId as keyof typeof data.resources];
        if (resource?.storage === kind) total += amount ?? 0;
      }
      const capacity = data.buildings.camp?.levels[0]?.storage[kind] ?? 0;
      if (total > capacity) {
        issues.push(
          `difficulties.${key}.startingResources: ${total} units need ${kind} storage but the camp holds ${capacity}`,
        );
      }
    }
  }

  const keyed = <T extends { id: string }>(
    table: string,
    records: Record<string, T>,
    schema: z.ZodType,
  ) => {
    for (const [key, def] of Object.entries(records)) {
      check(`${table}.${key}`, schema, def);
      if (def.id !== key) issues.push(`${table}.${key}: id "${def.id}" does not match its key`);
    }
  };
  keyed('biomes', data.biomes, BiomeDefSchema);
  keyed('nodeKinds', data.nodeKinds, NodeKindDefSchema);
  keyed('poiKinds', data.poiKinds, PoiKindDefSchema);
  check('worldGen', WorldGenDefSchema, data.worldGen);

  for (const [key, node] of Object.entries(data.nodeKinds)) {
    if (!(node.resource in data.resources)) {
      issues.push(`nodeKinds.${key}: unknown resource "${node.resource}"`);
    }
    if (node.amount.min > node.amount.max)
      issues.push(`nodeKinds.${key}: amount.min exceeds amount.max`);
  }
  for (const [key, poi] of Object.entries(data.poiKinds)) {
    for (const biome of poi.biomes) {
      if (data.biomes[biome]?.water)
        issues.push(`poiKinds.${key}: cannot be placed on water biome "${biome}"`);
    }
  }
  data.worldGen.vegetation.forEach((rule, i) => {
    const biome = data.biomes[rule.biome];
    const node = data.nodeKinds[rule.node];
    if (biome && node && biome.water !== (node.id === 'fishShoal')) {
      issues.push(`worldGen.vegetation[${i}]: "${rule.node}" does not belong on "${rule.biome}"`);
    }
  });
  const perBiome = new Map<string, number>();
  for (const rule of data.worldGen.vegetation) {
    perBiome.set(rule.biome, (perBiome.get(rule.biome) ?? 0) + rule.density);
  }
  for (const [biome, total] of perBiome) {
    if (total > 1) issues.push(`worldGen.vegetation: densities for "${biome}" sum to more than 1`);
  }

  check('construction', ConstructionDefSchema, data.construction);
  keyed('buildings', data.buildings, BuildingDefSchema);
  for (const [key, def] of Object.entries(data.buildings)) {
    if (def.buildable === (key === 'camp')) {
      issues.push(
        `buildings.${key}: ${key === 'camp' ? 'the starting camp must not be buildable' : 'must be buildable'}`,
      );
    }
    def.levels?.forEach((level, i) => {
      const where = `buildings.${key}.levels[${i}]`;
      if (level.workers > 0 !== (level.production !== undefined)) {
        issues.push(`${where}: buildings have workers exactly when they produce something`);
      }
      if (i > 0 && Object.keys(level.cost).length === 0) {
        issues.push(`${where}: upgrades must cost something`);
      }
      const production = level.production;
      if (production?.type === 'craft') {
        if (Object.keys(production.inputs).length === 0)
          issues.push(`${where}: craft needs inputs`);
        if (Object.keys(production.outputs).length === 0)
          issues.push(`${where}: craft needs outputs`);
      }
      if ((production?.type === 'drill') !== (def.profession === 'guard')) {
        issues.push(`${where}: guards work exactly where they drill`);
      }
      if (level.armour !== undefined && !def.barrier) {
        issues.push(`${where}: only walls and gates have armour`);
      }
      if (level.tower && def.walkable) {
        issues.push(`${where}: a watchtower cannot be walked through`);
      }
      if (level.workers > 0 && !def.profession) {
        issues.push(`${where}: buildings with jobs must name the profession of their workers`);
      }
      if (
        production?.type === 'collect' &&
        production.resource === 'water' &&
        def.placement.nearWater === undefined
      ) {
        issues.push(`${where}: water collectors must be placed near water`);
      }
    });
  }
  for (const [key, def] of Object.entries(data.buildings)) {
    if (def.profession === 'labourer' || def.profession === 'builder') {
      issues.push(`buildings.${key}: "${def.profession}" is not a building trade`);
    }
  }

  keyed('skills', data.skills, SkillDefSchema);
  keyed('professions', data.professions, ProfessionDefSchema);
  check('survivors', SurvivorDefSchema, data.survivors);
  if (data.professions.builder?.skill !== 'construction') {
    issues.push('professions.builder: builders must train construction');
  }
  const { bedtimeHour, wakeHour } = data.survivors.needs;
  const { start, end } = data.construction.workHours;
  if (!(wakeHour <= start && end <= bedtimeHour)) {
    issues.push('survivors.needs: survivors must be awake through the working hours');
  }
  const names = new Set(data.survivors.names);
  if (names.size !== data.survivors.names.length) issues.push('survivors.names: duplicate names');

  check('weather', WeatherDefSchema, data.weather);
  for (const [key, def] of Object.entries(data.weather.kinds)) {
    if (def.id !== key) issues.push(`weather.kinds.${key}: id "${def.id}" does not match its key`);
  }
  for (const season of SEASON_IDS) {
    const weights = data.weather.seasons[season];
    if (!weights || Object.keys(weights).length === 0) {
      issues.push(`weather.seasons.${season}: needs at least one kind of weather`);
    }
  }

  keyed('crops', data.crops, CropDefSchema);
  check('farming', FarmingDefSchema, data.farming);
  keyed('diseases', data.diseases, DiseaseDefSchema);
  check('health', HealthDefSchema, data.health);
  check('wildlife', WildlifeDefSchema, data.wildlife);
  check('exploration', ExplorationDefSchema, data.exploration);
  check('expeditions', ExpeditionsDefSchema, data.expeditions);
  check('combat', CombatDefSchema, data.combat);
  if (data.combat.fight.woundedHealth > data.combat.fight.minHealth) {
    issues.push('combat.fight: woundedHealth must not exceed minHealth');
  }
  const armed = new Set<string>();
  for (const arms of data.combat.arms) {
    if (armed.has(arms.resource)) issues.push(`combat.arms: ${arms.resource} arms twice`);
    armed.add(arms.resource);
  }
  for (const id of data.combat.raids.loot) {
    if (id === 'water') issues.push('combat.raids.loot: raiders cannot carry off water');
  }
  for (const [key, def] of Object.entries(data.expeditions.destinations)) {
    if (def.id !== key)
      issues.push(`expeditions.destinations.${key}: id "${def.id}" does not match its key`);
    if (def.travelDays * 2 > data.expeditions.maxSupplyDays) {
      issues.push(
        `expeditions.destinations.${key}: too far to reach on the most rations a party carries`,
      );
    }
  }
  for (const [key, def] of Object.entries(data.expeditions.mishaps)) {
    if (def.id !== key)
      issues.push(`expeditions.mishaps.${key}: id "${def.id}" does not match its key`);
  }
  for (const [key, site] of Object.entries(data.sites)) {
    if (!site) continue;
    check(`sites.${key}`, SiteDefSchema, site);
    if (site.kind !== key) issues.push(`sites.${key}: kind "${site.kind}" does not match its key`);
    if (data.poiKinds[site.kind]?.dangerous) {
      issues.push(`sites.${key}: dangerous places cannot be searched (yet)`);
    }
    if (site.findings.every((f) => f.weight === 0)) {
      issues.push(`sites.${key}: at least one finding must have weight`);
    }
    const ids = new Set(site.findings.map((f) => f.id));
    if (ids.size !== site.findings.length) issues.push(`sites.${key}: duplicate finding ids`);
  }
  if (Object.values(data.expeditions.mishaps).every((m) => m.weight === 0)) {
    issues.push('expeditions.mishaps: at least one mishap must have weight');
  }
  for (const [key, crop] of Object.entries(data.crops)) {
    if (data.resources[crop.resource]?.category !== 'food') {
      issues.push(`crops.${key}: must yield a food resource`);
    }
  }
  for (const [key, def] of Object.entries(data.buildings)) {
    for (const [i, level] of def.levels.entries()) {
      const p = level.production;
      if (p?.type === 'husbandry') {
        if (p.startingAnimals > p.capacity) {
          issues.push(`buildings.${key}.levels[${i}]: startingAnimals exceeds capacity`);
        }
        for (const feed of p.feeds) {
          if (data.resources[feed]?.nutrition === undefined) {
            issues.push(`buildings.${key}.levels[${i}]: feed "${feed}" is not food`);
          }
        }
      }
      if (
        p &&
        (p.type === 'farm' || p.type === 'husbandry') &&
        def.levels.some((l) => l.production?.type !== p.type)
      ) {
        issues.push(`buildings.${key}: every level must farm the same way`);
      }
    }
  }

  const camp = data.buildings.camp;
  if (camp && (camp.footprint.width > 5 || camp.footprint.depth > 5)) {
    issues.push('buildings.camp: footprint must fit the 5×5 flat area world generation clears');
  }
  // Nothing can be built without claimed land, which starts as the camp's.
  if (camp && !camp.levels.every((l) => (l.claim ?? 0) > 0)) {
    issues.push('buildings.camp: every level must claim land');
  }
  for (const [key, def] of Object.entries(data.buildings)) {
    const claims = def.levels.map((l) => l.claim ?? 0);
    if (claims.some((c, i) => i > 0 && c < (claims[i - 1] as number))) {
      issues.push(`buildings.${key}: an upgrade must not claim less land`);
    }
  }

  return issues;
}

/** Throws with every problem listed if the data is invalid. */
export function assertValidGameData(data: GameData): void {
  const issues = validateGameData(data);
  if (issues.length > 0) {
    throw new Error(`Invalid game data:\n  - ${issues.join('\n  - ')}`);
  }
}
