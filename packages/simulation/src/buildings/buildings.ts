import type {
  BuildingDef,
  BuildingId,
  BuildingLevel,
  GameData,
  ResourceAmounts,
  ResourceId,
} from '@frontier/game-data';
import { toMilli } from '../economy/economy.js';
import {
  farmView,
  herdView,
  type FarmState,
  type FarmView,
  type HerdState,
  type HerdView,
} from './farming.js';

export type Rotation = 0 | 1 | 2 | 3;

/**
 * What a building is doing, as of the last working hour.
 * - `constructing` / `waitingForBuilders`: a site (or upgrade) with or without builders.
 * - `operating`: producing; `noWorkers`: has job slots but nobody assigned.
 * - `exhausted`: no harvestable nodes left in range; `missingInputs`: a workshop lacks
 *   materials; `storageFull`: nowhere to put the output.
 * - `unreachable`: survivors cannot find a way to it (it is retried when buildings change
 *   and every midnight).
 * - `passive`: storage or housing, which work without workers.
 */
export type BuildingStatus =
  | 'constructing'
  | 'waitingForBuilders'
  | 'operating'
  | 'noWorkers'
  | 'exhausted'
  | 'missingInputs'
  | 'storageFull'
  | 'unreachable'
  | 'fallow'
  | 'growing'
  | 'empty'
  | 'passive';

export interface Construction {
  /** Level being built (1 for a new building). */
  targetLevel: number;
  /** Milli builder-hours done. */
  progress: number;
  /** What was paid for this construction, refunded in full if it is demolished first. */
  paid: Partial<Record<ResourceId, number>>;
}

export interface Building {
  readonly id: number;
  readonly type: BuildingId;
  /** Top-left tile of the (rotated) footprint. */
  readonly x: number;
  readonly z: number;
  readonly rotation: Rotation;
  /** Completed levels: 0 while the first construction is underway. */
  level: number;
  construction: Construction | null;
  /** Survivors employed in the building's jobs (kept in step by job assignment). */
  workers: number;
  /** How many of the building's jobs the player wants filled. */
  workerTarget: number;
  /** Survivors assigned to build here. */
  builders: number;
  /**
   * Labour delivered since the last working hour, in worker-ticks × efficiency permille:
   * one survivor at full speed for an hour adds 1000 × ticks per hour.
   */
  labour: number;
  /** Labour delivered to the construction (same units). */
  buildLabour: number;
  /** A survivor could not find a path here. */
  unreachable: boolean;
  health: number;
  /** Milli-units paid for completed levels; demolition refunds a share of it. */
  invested: Partial<Record<ResourceId, number>>;
  /** Milli worker-hours towards the next workshop batch. */
  craftProgress: number;
  /** Crop fields only. */
  farm: FarmState | null;
  /** Livestock pens only. */
  herd: HerdState | null;
  /** Gathering buildings: move to a new site when nothing is left in reach. */
  autoRelocate: boolean;
  /** Why the last automatic move failed (announced once), or null. */
  relocateBlocked: string | null;
  status: BuildingStatus;
}

export interface BuildingsState {
  list: Building[];
  nextId: number;
  /** Incremented on every change; hosts use it to decide when to send buildings. */
  revision: number;
}

/** What clients receive about a building. */
export interface BuildingView {
  readonly id: number;
  readonly type: BuildingId;
  readonly x: number;
  readonly z: number;
  readonly rotation: Rotation;
  readonly level: number;
  readonly construction: {
    readonly targetLevel: number;
    readonly progress: number;
    readonly required: number;
  } | null;
  readonly workers: number;
  readonly workerTarget: number;
  readonly builders: number;
  readonly health: number;
  readonly maxHealth: number;
  readonly status: BuildingStatus;
  readonly farm?: FarmView;
  readonly herd?: HerdView;
  /** Gathering buildings only: whether it moves itself when its resources run out. */
  readonly autoRelocate?: boolean;
}

/** Footprint size after rotation: quarter turns swap width and depth. */
export function footprintSize(def: BuildingDef, rotation: Rotation): { w: number; d: number } {
  const { width, depth } = def.footprint;
  return rotation % 2 === 0 ? { w: width, d: depth } : { w: depth, d: width };
}

/** Definition of a level, 1-based. */
export function levelDef(def: BuildingDef, level: number): BuildingLevel | undefined {
  return def.levels[level - 1];
}

/** The level whose numbers currently apply (the last completed one). */
export const activeLevel = (building: Building, data: GameData): BuildingLevel | undefined =>
  building.level > 0 ? levelDef(data.buildings[building.type], building.level) : undefined;

/** Milli-unit cost of a level after the difficulty's construction modifier. */
export function levelCost(
  data: GameData,
  def: BuildingDef,
  level: number,
  constructionFactor: number,
): Partial<Record<ResourceId, number>> {
  return scaleAmounts(levelDef(def, level)?.cost ?? {}, constructionFactor);
}

/** Converts whole units to milli-units, scaled and rounded, dropping zeros. */
export function scaleAmounts(
  amounts: ResourceAmounts,
  factor = 1,
): Partial<Record<ResourceId, number>> {
  const out: Partial<Record<ResourceId, number>> = {};
  for (const [id, units] of Object.entries(amounts) as [ResourceId, number][]) {
    const milli = toMilli(units * factor);
    if (milli > 0) out[id] = milli;
  }
  return out;
}

export function buildingView(building: Building, data: GameData): BuildingView {
  const def = data.buildings[building.type];
  const target = building.construction
    ? levelDef(def, building.construction.targetLevel)
    : undefined;
  return {
    id: building.id,
    type: building.type,
    x: building.x,
    z: building.z,
    rotation: building.rotation,
    level: building.level,
    construction:
      building.construction && target
        ? {
            targetLevel: building.construction.targetLevel,
            progress: building.construction.progress,
            required: toMilli(target.buildHours),
          }
        : null,
    workers: building.workers,
    workerTarget: building.workerTarget,
    builders: building.builders,
    health: building.health,
    maxHealth: def.maxHealth,
    status: building.status,
    ...(building.farm ? { farm: farmView(building, building.farm, data) } : {}),
    ...(building.herd ? { herd: herdView(building.herd) } : {}),
    ...(def.levels[0]?.production?.type === 'gather'
      ? { autoRelocate: building.autoRelocate }
      : {}),
  };
}

/** Anything with a type, position and rotation: state buildings and client views alike. */
export type Placed = Pick<Building, 'id' | 'type' | 'x' | 'z' | 'rotation'>;

/** Building id per tile (0 = free), for collision checks and picking. */
export function buildOccupancy(size: number, buildings: readonly Placed[], data: GameData) {
  const grid = new Int32Array(size * size);
  for (const b of buildings) {
    const { w, d } = footprintSize(data.buildings[b.type], b.rotation);
    for (let z = b.z; z < b.z + d; z++) {
      for (let x = b.x; x < b.x + w; x++) {
        if (x >= 0 && z >= 0 && x < size && z < size) grid[z * size + x] = b.id;
      }
    }
  }
  return grid;
}
