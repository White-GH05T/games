import { SKILL_IDS, type GameData, type SkillId } from '@frontier/game-data';
import {
  skillLevel,
  type BuildingView,
  type SurvivorTask,
  type SurvivorView,
  type World,
} from '@frontier/simulation';

/** Survivor attributes arrive in milli-points; the HUD shows 0–100. */
export const points = (milli: number): number => Math.round(milli / 1000);

export const TASK_LABELS: Record<SurvivorTask, string> = {
  idle: 'Idle',
  walking: 'Walking',
  working: 'Working',
  building: 'Building',
  resting: 'Resting',
  sleeping: 'Sleeping',
  scouting: 'Scouting',
  searching: 'Searching',
  defending: 'Defending',
  fighting: 'Fighting',
};

const COMPASS = [
  'east',
  'north-east',
  'north',
  'north-west',
  'west',
  'south-west',
  'south',
  'south-east',
];

/**
 * Compass direction from one tile to another as the minimap shows it (north, +z, at the
 * top), or null when they are the same tile.
 */
export function compassDirection(
  from: { x: number; z: number },
  to: { x: number; z: number },
): string | null {
  const dx = to.x - from.x;
  const dz = to.z - from.z;
  if (dx === 0 && dz === 0) return null;
  const octant = Math.round(Math.atan2(dz, dx) / (Math.PI / 4));
  return COMPASS[(octant + 8) % 8] as string;
}

export type Tone = 'good' | 'neutral' | 'warning' | 'danger';

export interface NeedLine {
  key: 'health' | 'hunger' | 'thirst' | 'energy' | 'happiness' | 'morale';
  label: string;
  /** 0–100 as shown. */
  value: number;
  /** 0–1 of the bar filled; for hunger and thirst, how fed and watered they are. */
  fill: number;
  tone: Tone;
}

const goodWhenHigh = (v: number): Tone => (v >= 60 ? 'good' : v >= 30 ? 'warning' : 'danger');
const goodWhenLow = (v: number): Tone => (v < 50 ? 'good' : v < 80 ? 'warning' : 'danger');

/** The six attributes the inspector shows, toned by how worrying they are. */
export function needLines(s: SurvivorView): NeedLine[] {
  const high = (key: NeedLine['key'], label: string): NeedLine => {
    const value = points(s[key]);
    return { key, label, value, fill: value / 100, tone: goodWhenHigh(value) };
  };
  const low = (key: NeedLine['key'], label: string): NeedLine => {
    const value = points(s[key]);
    return { key, label, value, fill: 1 - value / 100, tone: goodWhenLow(value) };
  };
  return [
    high('health', 'Health'),
    low('hunger', 'Hunger'),
    low('thirst', 'Thirst'),
    high('energy', 'Energy'),
    high('happiness', 'Happiness'),
    high('morale', 'Morale'),
  ];
}

export interface SkillLine {
  skill: SkillId;
  name: string;
  level: number;
  /** Hours of practice. */
  hours: number;
  /** 0–1 progress towards the next level (1 at the top level). */
  progress: number;
}

/** Skills, best first (ties in definition order). */
export function skillLines(data: GameData, s: SurvivorView): SkillLine[] {
  const thresholds = data.survivors.skillLevels;
  return SKILL_IDS.map((skill) => {
    const hours = s.experience[skill] / 1000;
    const level = skillLevel(hours, data);
    const from = level === 1 ? 0 : (thresholds[level - 2] as number);
    const to = thresholds[level - 1];
    const progress = to === undefined ? 1 : Math.min(1, (hours - from) / (to - from));
    return { skill, name: data.skills[skill].name, level, hours, progress };
  }).sort((a, b) => b.hours - a.hours || SKILL_IDS.indexOf(a.skill) - SKILL_IDS.indexOf(b.skill));
}

const buildingName = (data: GameData, buildings: readonly BuildingView[], id: number | null) => {
  if (id === null) return null;
  const b = buildings.find((o) => o.id === id);
  return b ? data.buildings[b.type].name : null;
};

/** One line saying what the survivor is doing, e.g. "Walking to Woodcutter's hut". */
export function describeTask(
  data: GameData,
  buildings: readonly BuildingView[],
  s: SurvivorView,
  world?: Pick<World, 'pois'> | null,
  /** The lair the survivor's party is out to clear, if any (a point of interest id). */
  lair?: number | null,
): string {
  const siteName = (id: number | undefined | null) => {
    const poi = id === undefined || id === null ? undefined : world?.pois[id];
    return poi ? `the ${data.poiKinds[poi.kind].name.toLowerCase()}` : 'a ruin';
  };
  const place = buildingName(data, buildings, s.destination);
  if (lair !== undefined && lair !== null && (s.task === 'walking' || s.task === 'fighting')) {
    const target = siteName(lair);
    return s.task === 'walking' ? `Marching on ${target}` : `Fighting at ${target}`;
  }
  switch (s.task) {
    case 'walking':
      return place ? `Walking to ${place}` : 'Walking';
    case 'working':
      return place ? `Working at ${place}` : 'Working';
    case 'building':
      return place ? `Building ${place}` : 'Building';
    case 'resting':
      if (s.patientAt !== null && s.destination === s.patientAt) {
        return place ? `In the care of the ${place.toLowerCase()}` : "In a healer's care";
      }
      if (s.condition) return s.home === null ? 'Ill at the camp' : 'Ill in bed';
      return s.home === null ? 'Resting at the camp' : 'Resting at home';
    case 'sleeping':
      if (s.scout || s.search !== null) return 'Camping out for the night';
      return s.home === null ? 'Sleeping rough' : 'Asleep';
    case 'scouting': {
      if (s.scout?.poi !== undefined) return `On the way to search ${siteName(s.scout.poi)}`;
      const camp = buildings.find((b) => b.type === 'camp');
      const way = s.scout && camp ? compassDirection(camp, s.scout) : null;
      return way ? `Scouting the land to the ${way}` : 'Scouting';
    }
    case 'searching':
      return `Searching ${siteName(s.search)}`;
    case 'defending':
      return place ? `Manning the ${place.toLowerCase()}` : 'Standing against the raiders';
    case 'fighting':
      return 'Fighting';
    case 'idle':
      return 'Waiting for work at the camp';
  }
}

export interface PopulationSummary {
  total: number;
  employed: number;
  builders: number;
  idle: number;
  homeless: number;
  /** Averages, 0–100 (0 with nobody). */
  health: number;
  morale: number;
  /** Survivors whose health, hunger or thirst is at a dangerous level. */
  inDanger: number;
  /** Survivors with an illness, and with an injury. */
  sick: number;
  injured: number;
}

export function populationSummary(survivors: readonly SurvivorView[]): PopulationSummary {
  const total = survivors.length;
  const avg = (key: 'health' | 'morale') =>
    total === 0 ? 0 : Math.round(survivors.reduce((sum, s) => sum + points(s[key]), 0) / total);
  return {
    total,
    employed: survivors.filter((s) => s.job !== null).length,
    builders: survivors.filter((s) => s.site !== null).length,
    idle: survivors.filter((s) => s.job === null && s.site === null).length,
    homeless: survivors.filter((s) => s.home === null).length,
    health: avg('health'),
    morale: avg('morale'),
    inDanger: survivors.filter((s) => needLines(s).some((n) => n.tone === 'danger')).length,
    sick: survivors.filter((s) => s.condition && s.condition.kind !== 'injury').length,
    injured: survivors.filter((s) => s.condition?.kind === 'injury').length,
  };
}

/** Work speed as a percentage, e.g. 105. */
export const workSpeed = (s: SurvivorView): number => Math.round(s.efficiency / 10);

export interface ConditionInfo {
  name: string;
  description: string;
  /** Days until recovered at the present pace (resting, on one's feet). */
  daysLeft: number;
  /** Too ill or hurt to work. */
  bedridden: boolean;
  tone: Tone;
  advice: string;
}

/** What is wrong with a survivor, if anything. */
export function conditionInfo(data: GameData, s: SurvivorView): ConditionInfo | null {
  const condition = s.condition;
  if (!condition) return null;
  const daysLeft = Math.max(0.1, condition.left / 1000 / 24);
  const inCare = s.patientAt !== null;
  if (condition.kind === 'injury') {
    return {
      name: 'Injured',
      description: 'Hurt in an accident at work.',
      daysLeft,
      bedridden: true,
      tone: 'warning',
      advice: inCare
        ? "Recovering in a healer's care."
        : "Resting in bed. A healer's hut with medicine speeds recovery.",
    };
  }
  const disease = data.diseases[condition.kind];
  const bedridden = disease.workSpeed === 0;
  return {
    name: disease.name,
    description: disease.description,
    daysLeft,
    bedridden,
    tone: disease.harmPerHour >= 0.3 ? 'danger' : 'warning',
    advice: inCare
      ? "In a healer's care: suffering less, and healing faster with medicine."
      : bedridden
        ? "Too ill to work. A staffed healer's hut eases the harm; medicine speeds recovery."
        : `Working at ${Math.round(disease.workSpeed * 100)}% while ill.`,
  };
}
