import type { GameData, ResourceId } from '@frontier/game-data';
import type { BuildingView, SurvivorView } from '@frontier/simulation';

/*
 * Which floating icons the world shows, decided from game state alone (no Babylon), so
 * the rules are unit-tested. IconsView draws them.
 */

/** Resources with an icon of their own. */
export const RESOURCE_ICONS = [
  'wood',
  'stone',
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
  'iron',
] as const satisfies readonly ResourceId[];
export type ResourceIcon = (typeof RESOURCE_ICONS)[number];

export const STATUS_ICONS = [
  'warning',
  'danger',
  'noWorkers',
  'storageFull',
  'sleep',
  'sick',
  'foodShort',
  'waterShort',
  'growing',
] as const;
export type StatusIcon = (typeof STATUS_ICONS)[number];

/** Steps the construction progress ring is drawn in. */
export const PROGRESS_STEPS = 8;
/** Largest worker count a badge is drawn for. */
export const MAX_BADGE_WORKERS = 6;

export type IconId =
  ResourceIcon | StatusIcon | `progress${number}` | `workers${number}of${number}`;

export interface IconSpec {
  id: IconId;
  /**
   * `alert`: a problem, always shown and pulsing; `info`: what the building is doing,
   * gently bobbing; `detail`: worker counts, only when the camera is close.
   */
  role: 'alert' | 'info' | 'detail';
}

/** The resource a building produces, for its activity icon. */
export function producedResource(b: BuildingView, data: GameData): ResourceIcon | null {
  const level = data.buildings[b.type].levels[b.level - 1];
  const production = level?.production;
  if (!production) return null;
  let resource: ResourceId | null = null;
  switch (production.type) {
    case 'gather': {
      const kind = production.nodeKinds[0];
      resource = kind ? data.nodeKinds[kind].resource : null;
      break;
    }
    case 'collect':
      resource = production.resource;
      break;
    case 'craft':
      resource = (Object.keys(production.outputs)[0] as ResourceId | undefined) ?? null;
      break;
    case 'farm':
      resource = 'grain';
      break;
    case 'husbandry':
      resource = 'meat';
      break;
    case 'care':
      resource = 'medicine';
      break;
    case 'drill':
      resource = null;
      break;
  }
  return resource && (RESOURCE_ICONS as readonly string[]).includes(resource)
    ? (resource as ResourceIcon)
    : null;
}

/** The progress ring step (0 … PROGRESS_STEPS − 1) for construction progress. */
export const progressStep = (progress: number, required: number): number =>
  Math.min(PROGRESS_STEPS - 1, Math.floor((progress / Math.max(1, required)) * PROGRESS_STEPS));

/**
 * Icons over a building: a problem if it has one; otherwise its construction progress, or
 * what it is producing while staffed; plus its worker count (filled / wanted) for when
 * the camera is close.
 */
export function buildingIcons(b: BuildingView, data: GameData): IconSpec[] {
  const icons: IconSpec[] = [];
  switch (b.status) {
    case 'noWorkers':
      icons.push({ id: 'noWorkers', role: 'alert' });
      break;
    case 'storageFull':
      icons.push({ id: 'storageFull', role: 'alert' });
      break;
    case 'missingInputs':
    case 'unreachable':
    case 'waitingForBuilders':
      icons.push({ id: 'warning', role: 'alert' });
      break;
    case 'exhausted':
    case 'empty':
      icons.push({ id: 'danger', role: 'alert' });
      break;
    default:
      break;
  }
  if (b.construction) {
    // A site waiting for builders shows both: the warning first, then how far it got.
    icons.push({
      id: `progress${progressStep(b.construction.progress, b.construction.required)}`,
      role: 'info',
    });
  } else if (icons.length === 0) {
    if (b.status === 'growing' || b.status === 'fallow') {
      icons.push({ id: b.status === 'growing' ? 'growing' : 'grain', role: 'info' });
    } else if (b.status === 'operating' && b.workers > 0) {
      const resource = producedResource(b, data);
      if (resource) icons.push({ id: resource, role: 'info' });
    }
  }
  if (!b.construction && b.workerTarget > 0) {
    const wanted = Math.min(MAX_BADGE_WORKERS, b.workerTarget);
    icons.push({ id: `workers${Math.min(b.workers, wanted)}of${wanted}`, role: 'detail' });
  }
  return icons;
}

/** Icons over the camp: shortages of food or water, the two things survivors die of. */
export function campIcons(foodDays: number | null, waterDays: number | null): IconSpec[] {
  const icons: IconSpec[] = [];
  if (foodDays !== null && foodDays < 2) icons.push({ id: 'foodShort', role: 'alert' });
  if (waterDays !== null && waterDays < 2) icons.push({ id: 'waterShort', role: 'alert' });
  if (icons.length === 0) icons.push({ id: 'food', role: 'detail' });
  return icons;
}

/** An icon over a survivor: ill or hurt, or asleep in the open. */
export function survivorIcon(s: Pick<SurvivorView, 'condition' | 'task'>): IconId | null {
  if (s.condition) return 'sick';
  if (s.task === 'sleeping') return 'sleep';
  return null;
}
