import { SKILL_IDS, type GameData, type SkillId } from '@frontier/game-data';
import {
  skillLevel,
  type BuildingView,
  type SurvivorTask,
  type SurvivorView,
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
};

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
): string {
  const place = buildingName(data, buildings, s.destination);
  switch (s.task) {
    case 'walking':
      return place ? `Walking to ${place}` : 'Walking';
    case 'working':
      return place ? `Working at ${place}` : 'Working';
    case 'building':
      return place ? `Building ${place}` : 'Building';
    case 'resting':
      return s.home === null ? 'Resting at the camp' : 'Resting at home';
    case 'sleeping':
      return s.home === null ? 'Sleeping rough' : 'Asleep';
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
  };
}

/** Work speed as a percentage, e.g. 105. */
export const workSpeed = (s: SurvivorView): number => Math.round(s.efficiency / 10);
