import {
  BUILDING_CATEGORY_IDS,
  BUILDING_IDS,
  STORAGE_KIND_IDS,
  type BuildingCategoryId,
  type BuildingDef,
  type BuildingId,
  type BuildingLevel,
  type DifficultyId,
  type GameData,
  type ProductionDef,
  type ResourceId,
} from '@frontier/game-data';
import {
  levelCost,
  type BuildingStatus,
  type BuildingView,
  type EconomyView,
} from '@frontier/simulation';
import { STORAGE_LABELS, formatAmount } from './economyModel';

export const CATEGORY_LABELS: Record<BuildingCategoryId, string> = {
  camp: 'Camp',
  housing: 'Housing',
  gathering: 'Gathering',
  farming: 'Farming',
  health: 'Health',
  defence: 'Defence',
  territory: 'Territory',
  workshop: 'Workshops',
  storage: 'Storage',
};

export interface StatusInfo {
  label: string;
  tone: 'good' | 'neutral' | 'warning' | 'danger';
  /** What the player can do about it. */
  hint?: string;
}

export const STATUS_INFO: Record<BuildingStatus, StatusInfo> = {
  constructing: { label: 'Under construction', tone: 'neutral' },
  waitingForBuilders: {
    label: 'Waiting for builders',
    tone: 'warning',
    hint: 'Survivors without a job build between 07:00 and 18:00. Lower the workers wanted elsewhere to free some.',
  },
  operating: { label: 'Working', tone: 'good' },
  noWorkers: {
    label: 'No workers',
    tone: 'warning',
    hint: 'Nobody is free for these jobs. Raise the workers wanted, or wait for newcomers.',
  },
  exhausted: {
    label: 'Nothing left to gather',
    tone: 'danger',
    hint: 'Everything in range has been harvested. It moves itself at midnight if "Move when resources run out" is on, or press Move now.',
  },
  missingInputs: {
    label: 'Missing materials',
    tone: 'warning',
    hint: 'Stock the materials this workshop consumes.',
  },
  storageFull: {
    label: 'Storage full',
    tone: 'warning',
    hint: 'Build storage for what this building produces.',
  },
  unreachable: {
    label: 'Unreachable',
    tone: 'danger',
    hint: 'Survivors cannot find a way here. It is tried again when buildings change and at midnight.',
  },
  fallow: {
    label: 'Fallow',
    tone: 'neutral',
    hint: 'Nothing can be sown this season. Planting starts when the season allows the chosen crop.',
  },
  growing: { label: 'Growing', tone: 'good' },
  empty: {
    label: 'No animals',
    tone: 'danger',
    hint: 'The flock is gone. Demolish and rebuild the pen to catch new animals.',
  },
  passive: { label: 'In use', tone: 'good' },
};

export interface CostLine {
  resource: ResourceId;
  name: string;
  /** Milli-units. */
  amount: number;
  affordable: boolean;
}

/** A level's cost after the difficulty's construction modifier, against current stock. */
export function costLines(
  data: GameData,
  def: BuildingDef,
  level: number,
  difficulty: DifficultyId,
  economy: EconomyView | null,
): CostLine[] {
  const factor = data.difficulties[difficulty].modifiers.constructionCost;
  return (Object.entries(levelCost(data, def, level, factor)) as [ResourceId, number][]).map(
    ([resource, amount]) => ({
      resource,
      name: data.resources[resource].name,
      amount,
      affordable: (economy?.stock[resource] ?? 0) >= amount,
    }),
  );
}

export const formatCost = (lines: readonly CostLine[]): string =>
  lines.length === 0
    ? 'Free'
    : lines.map((l) => `${formatAmount(l.amount)} ${l.name.toLowerCase()}`).join(', ');

/** Buildings the player can order, grouped by category in data order. */
export function buildMenu(
  data: GameData,
): { category: BuildingCategoryId; buildings: BuildingDef[] }[] {
  return BUILDING_CATEGORY_IDS.map((category) => ({
    category,
    buildings: BUILDING_IDS.map((id) => data.buildings[id]).filter(
      (def) => def.buildable && def.category === category,
    ),
  })).filter((group) => group.buildings.length > 0);
}

const list = (names: readonly string[]): string =>
  names.length <= 1
    ? (names[0] ?? '')
    : `${names.slice(0, -1).join(', ')} or ${names[names.length - 1]}`;

const amounts = (data: GameData, values: Partial<Record<ResourceId, number>>): string =>
  (Object.entries(values) as [ResourceId, number][])
    .map(([id, n]) => `${n} ${data.resources[id].name.toLowerCase()}`)
    .join(' + ');

/** One line on what a level produces, per worker. */
/** How many of a kind of building the settlement has: standing, and still going up. */
export interface BuildingCount {
  readonly built: number;
  readonly underway: number;
}

/** Buildings by type: those finished at least once, and first constructions underway. */
export function countByType(buildings: readonly BuildingView[]): Map<BuildingId, BuildingCount> {
  const counts = new Map<BuildingId, BuildingCount>();
  for (const b of buildings) {
    const c = counts.get(b.type) ?? { built: 0, underway: 0 };
    counts.set(
      b.type,
      b.level >= 1 ? { ...c, built: c.built + 1 } : { ...c, underway: c.underway + 1 },
    );
  }
  return counts;
}

export function describeProduction(data: GameData, production: ProductionDef): string {
  switch (production.type) {
    case 'gather': {
      const kinds = production.nodeKinds.map((k) => data.nodeKinds[k]);
      const resources = [
        ...new Set(kinds.map((k) => data.resources[k.resource].name.toLowerCase())),
      ];
      return `Gathers ${list(resources)} from ${list(kinds.map((k) => k.name.toLowerCase()))} within ${production.radius} tiles · ${production.perWorkerHour} per worker-hour`;
    }
    case 'collect':
      return `Collects ${data.resources[production.resource].name.toLowerCase()} · ${production.perWorkerHour} per worker-hour`;
    case 'craft':
      return `Makes ${amounts(data, production.outputs)} from ${amounts(data, production.inputs)} every ${production.workerHours} worker-hours`;
    case 'farm':
      return `Grows crops · irrigated by water within ${production.irrigationRadius} tiles (+${Math.round((production.irrigatedGrowth - 1) * 100)}% growth) · tending adds up to +${Math.round(production.tendedGrowth * 100)}%`;
    case 'husbandry':
      return `Keeps up to ${production.capacity} ${production.animal.toLowerCase()} · ${amounts(data, production.productsPerAnimalPerDay)} each per day · surplus gives ${amounts(data, production.slaughter)}`;
    case 'care':
      return `Beds for ${production.patients} patients · a healer cuts illness's harm to ${Math.round(production.harmFactor * 100)}% · with ${production.medicinePerPatientPerDay} medicine per patient a day they recover ${production.recoveryFactor}× as fast`;
    case 'drill':
      return 'Guards drill here and grow skilled at fighting · they are first up the watchtowers when raiders come';
  }
}

/** What a level provides: housing, storage, jobs, production, upkeep. */
export function describeLevel(data: GameData, level: BuildingLevel): string[] {
  const lines: string[] = [];
  if (level.housing > 0) lines.push(`Houses ${level.housing} survivors`);
  const storage = STORAGE_KIND_IDS.filter((k) => (level.storage[k] ?? 0) > 0).map(
    (k) => `${level.storage[k]} ${STORAGE_LABELS[k].toLowerCase()}`,
  );
  if (storage.length) lines.push(`Stores ${storage.join(', ')}`);
  if (level.production) lines.push(describeProduction(data, level.production));
  if (level.claim) lines.push(`Claims the land ${level.claim} tiles around`);
  if (level.ward) lines.push(`Keeps wolves ${level.ward} tiles away`);
  if (level.armour !== undefined) {
    lines.push(
      level.armour > 0
        ? `Raiders must break through it · shrugs off ${Math.round(level.armour * 100)}% of their blows`
        : 'Raiders must break through it',
    );
  }
  if (level.tower) {
    lines.push(
      `A crew of ${level.tower.crew} shoots at raiders up to ${level.tower.range} tiles away`,
    );
  }
  if (level.workers > 0) lines.push(`${level.workers} job${level.workers === 1 ? '' : 's'}`);
  const upkeep = amounts(data, level.maintenancePerDay);
  if (upkeep) lines.push(`Upkeep ${upkeep} a day`);
  return lines;
}

export interface Labour {
  survivors: number;
  /** Employed in building jobs. */
  workers: number;
  /** Assigned to construction sites. */
  builders: number;
  /** Neither employed nor building. */
  idle: number;
  /** Beds in finished buildings. */
  housing: number;
}

export function labour(
  data: GameData,
  buildings: readonly BuildingView[],
  survivors: number,
): Labour {
  let workers = 0;
  let builders = 0;
  let housing = 0;
  for (const b of buildings) {
    workers += b.workers;
    builders += b.builders;
    housing += data.buildings[b.type].levels[b.level - 1]?.housing ?? 0;
  }
  return {
    survivors,
    workers,
    builders,
    idle: Math.max(0, survivors - workers - builders),
    housing,
  };
}

/** The level whose numbers apply now (undefined while the first construction runs). */
export const currentLevel = (data: GameData, b: BuildingView): BuildingLevel | undefined =>
  data.buildings[b.type].levels[b.level - 1];

/** The next level, if the building can be upgraded. */
export const nextLevel = (data: GameData, b: BuildingView): BuildingLevel | undefined =>
  data.buildings[b.type].levels[b.level];

export const FARM_STAGE_LABELS = {
  fallow: 'Fallow',
  planting: 'Planting',
  growing: 'Growing',
  ripe: 'Ripe, harvesting',
} as const;

/** Lines describing a field for its panel. */
export function farmLines(data: GameData, farm: NonNullable<BuildingView['farm']>): string[] {
  const crop = data.crops[farm.crop];
  const lines = [
    `Soil fertility ${farm.fertility} of 100 · ${farm.irrigated ? 'irrigated' : 'not irrigated'}`,
  ];
  if (farm.stage === 'ripe')
    lines.push(
      `${farm.yieldLeft} ${data.resources[crop.resource].name.toLowerCase()} still in the field`,
    );
  lines.push(
    `${crop.name}: sown in ${crop.plantSeasons.join(', ')} · ripens in about ${crop.growDays} days · killed by frost below ${crop.frostKillC} °C`,
  );
  return lines;
}
