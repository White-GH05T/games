import {
  SKILL_IDS,
  type DiseaseId,
  type GameData,
  type ProfessionId,
  type ResourceId,
  type SkillId,
} from '@frontier/game-data';
import type { Rng } from '../rng.js';
import type { Route } from './routes.js';

/** Survivor attributes are kept in milli-points: 0 … 100 000 stands for 0 … 100. */
export const POINTS = 1000;
export const MAX_POINTS = 100 * POINTS;

/**
 * What a survivor is doing right now.
 * - `walking`: on the way somewhere (see `goal`).
 * - `working` / `building`: at their job or construction site during working hours.
 * - `idle`: awake with nothing to do, waiting at the camp.
 * - `resting`: at home outside working hours, recovering from exhaustion or illness, or
 *   in a healer's care.
 * - `sleeping`: at night; in a bed if they have a home (a scout camps where they are).
 * - `scouting`: out exploring, on the way to the spot they were sent to.
 * - `searching`: searching a ruin they were sent to.
 * - `defending`: standing with the others against raiders.
 */
export type SurvivorTask =
  | 'idle'
  | 'walking'
  | 'working'
  | 'building'
  | 'resting'
  | 'sleeping'
  | 'scouting'
  | 'searching'
  | 'defending'
  | 'fighting';

/** Why a survivor heads somewhere; decides what they do on arrival. */
export type GoalPurpose =
  'work' | 'build' | 'home' | 'camp' | 'treatment' | 'scout' | 'search' | 'defend' | 'assault';

export interface Goal {
  readonly purpose: GoalPurpose;
  /** The building the goal belongs to (workplace, site, home or camp); -1 for tile goals. */
  readonly building: number;
  /** For gatherers: the resource node they work at, if any. */
  readonly node: number | null;
  /** For scouts, searchers and defenders: the tile index they head for. */
  readonly tile?: number;
}

export type DeathCause =
  'starvation' | 'dehydration' | 'cold' | 'injury' | 'wolves' | 'raiders' | DiseaseId;

/** An illness or injury a survivor is recovering from. */
export interface Condition {
  readonly kind: DiseaseId | 'injury';
  /** Milli-hours of recovery still needed; rest and treatment shorten it. */
  left: number;
}

export interface Survivor {
  readonly id: number;
  readonly name: string;
  /** Years. */
  age: number;
  /** Milli-points (0 … 100 000). High hunger and thirst are bad; the rest are good. */
  health: number;
  hunger: number;
  thirst: number;
  energy: number;
  happiness: number;
  morale: number;
  profession: ProfessionId;
  /** Ticks of practice per skill (see `skillHours`). */
  experience: Record<SkillId, number>;
  /** Building the survivor is employed at. */
  job: number | null;
  /** Construction site the survivor is assigned to. */
  site: number | null;
  /** Housing building with the survivor's bed. */
  home: number | null;
  task: SurvivorTask;
  goal: Goal | null;
  /** Position in milli-tiles: where they stand, or where their route began. */
  x: number;
  z: number;
  route: Route | null;
  /** Waiting for the pathfinder. */
  needsPath: boolean;
  /** A goal the pathfinder could not reach; not retried until the next hour. */
  unreachable: Goal | null;
  /** Off work to recover from exhaustion or poor health. */
  recovering: boolean;
  /** Work speed in permille, recalculated hourly. */
  efficiency: number;
  /** What last harmed the survivor's health, reported if they die. */
  harm: DeathCause | null;
  /** Illness or injury, if any. */
  condition: Condition | null;
  /** Healer's hut the survivor is a patient at. */
  patientAt: number | null;
  /**
   * The tile the survivor was sent to, until they reach it or turn back; with `poi`, a
   * site they are to search once there.
   */
  scout: { x: number; z: number; poi?: number } | null;
  /** The point of interest the survivor is searching, once there. */
  search: number | null;
}

export interface SurvivorsState {
  list: Survivor[];
  nextId: number;
  /** Set when jobs, homes or buildings changed; assignment then runs on the next tick. */
  jobsDirty: boolean;
  /** Settlement-wide morale loss from recent deaths, in milli-points. */
  grief: number;
  /** No heating fuel this hour. */
  cold: boolean;
  /** Day the last newcomers arrived (at most one group a day). */
  lastArrivalDay: number;
  /** Building layout the unreachable flags were judged against. */
  layout: string;
  /** Kinds of food served today. */
  foodsToday: ResourceId[];
  /** Kinds of food served yesterday: the diet everyone's mood and health follow. */
  variety: number;
}

/** What clients receive about a survivor. */
export interface SurvivorView {
  readonly id: number;
  readonly name: string;
  readonly age: number;
  readonly health: number;
  readonly hunger: number;
  readonly thirst: number;
  readonly energy: number;
  readonly happiness: number;
  readonly morale: number;
  readonly profession: ProfessionId;
  /** Milli-hours of practice per skill. */
  readonly experience: Readonly<Record<SkillId, number>>;
  readonly job: number | null;
  readonly site: number | null;
  readonly home: number | null;
  readonly task: SurvivorTask;
  /** Building the survivor is heading to or staying at. */
  readonly destination: number | null;
  readonly x: number;
  readonly z: number;
  readonly route: Route | null;
  readonly efficiency: number;
  readonly condition: { readonly kind: DiseaseId | 'injury'; readonly left: number } | null;
  readonly patientAt: number | null;
  /** The tile the survivor is out scouting toward. */
  readonly scout: { readonly x: number; readonly z: number; readonly poi?: number } | null;
  /** The point of interest the survivor is searching. */
  readonly search: number | null;
}

export const toPoints = (value: number): number => Math.round(value * POINTS);
export const clampPoints = (value: number): number => Math.min(MAX_POINTS, Math.max(0, value));

/** Hours of practice from ticks. */
export const skillHours = (ticks: number, data: GameData): number =>
  (ticks * data.timing.gameSecondsPerTick) / 3600;

/** Skill level (1 + thresholds passed) from hours of practice. */
export function skillLevel(hours: number, data: GameData): number {
  let level = 1;
  for (const threshold of data.survivors.skillLevels) if (hours >= threshold) level++;
  return level;
}

/** Work-speed multiplier a skill level gives. */
export const skillFactor = (level: number, data: GameData): number =>
  1 + data.survivors.skillBonusPerLevel * (level - 1);

export function createSurvivorsState(): SurvivorsState {
  return {
    list: [],
    nextId: 1,
    jobsDirty: true,
    grief: 0,
    cold: false,
    lastArrivalDay: 0,
    layout: '',
    foodsToday: [],
    variety: 1,
  };
}

/** Picks a first name not yet in use, numbering repeats once the list runs out. */
function pickName(state: SurvivorsState, data: GameData, rng: Rng): string {
  const used = new Set(state.list.map((s) => s.name));
  const free = data.survivors.names.filter((n) => !used.has(n));
  if (free.length > 0) return rng.pick(free);
  const base = rng.pick(data.survivors.names);
  for (let i = 2; ; i++) if (!used.has(`${base} ${i}`)) return `${base} ${i}`;
}

/** Creates a survivor standing at (x, z) milli-tiles and adds them to the settlement. */
export function spawnSurvivor(
  state: SurvivorsState,
  data: GameData,
  rng: Rng,
  x: number,
  z: number,
): Survivor {
  const def = data.survivors;
  const ticksPerHour = 3600 / data.timing.gameSecondsPerTick;
  const experience = {} as Record<SkillId, number>;
  for (const skill of SKILL_IDS) {
    experience[skill] = rng.int(0, Math.floor(def.startingExperienceHours * ticksPerHour));
  }
  const survivor: Survivor = {
    id: state.nextId++,
    name: pickName(state, data, rng),
    age: rng.int(def.age.min, def.age.max),
    health: toPoints(rng.int(85, 100)),
    hunger: toPoints(rng.int(10, 30)),
    thirst: toPoints(rng.int(10, 30)),
    energy: toPoints(rng.int(70, 90)),
    happiness: toPoints(rng.int(55, 75)),
    morale: toPoints(rng.int(55, 65)),
    profession: 'labourer',
    experience,
    job: null,
    site: null,
    home: null,
    task: 'idle',
    goal: null,
    x,
    z,
    route: null,
    needsPath: false,
    unreachable: null,
    recovering: false,
    efficiency: 1000,
    harm: null,
    condition: null,
    patientAt: null,
    scout: null,
    search: null,
  };
  state.list.push(survivor);
  state.jobsDirty = true;
  return survivor;
}

export function survivorView(survivor: Survivor, data: GameData): SurvivorView {
  const toMilliHours = (ticks: number) => Math.round(skillHours(ticks, data) * 1000);
  const experience = {} as Record<SkillId, number>;
  for (const skill of SKILL_IDS) experience[skill] = toMilliHours(survivor.experience[skill]);
  return {
    id: survivor.id,
    name: survivor.name,
    age: survivor.age,
    health: survivor.health,
    hunger: survivor.hunger,
    thirst: survivor.thirst,
    energy: survivor.energy,
    happiness: survivor.happiness,
    morale: survivor.morale,
    profession: survivor.profession,
    experience,
    job: survivor.job,
    site: survivor.site,
    home: survivor.home,
    task: survivor.task,
    destination: survivor.goal && survivor.goal.building >= 0 ? survivor.goal.building : null,
    x: survivor.x,
    z: survivor.z,
    route: survivor.route,
    efficiency: survivor.efficiency,
    condition: survivor.condition ? { ...survivor.condition } : null,
    patientAt: survivor.patientAt,
    scout: survivor.scout ? { ...survivor.scout } : null,
    search: survivor.search,
  };
}
