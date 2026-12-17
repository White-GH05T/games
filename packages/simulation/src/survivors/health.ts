import {
  DISEASE_IDS,
  type DiseaseDef,
  type DiseaseId,
  type GameData,
  type SeasonId,
} from '@frontier/game-data';
import { levelDef } from '../buildings/buildings.js';
import { calendarAt } from '../calendar.js';
import { takeResource, toMilli } from '../economy/economy.js';
import type { SimState } from '../state.js';
import type { SystemContext } from '../systems/system.js';
import { toPoints, type Condition, type Survivor } from './survivors.js';

/** What a condition does to a survivor while it lasts. */
export function conditionEffects(
  condition: Condition,
  data: GameData,
): { workSpeed: number; mood: number } {
  if (condition.kind === 'injury') return { workSpeed: 0, mood: data.health.injuries.mood };
  const disease = data.diseases[condition.kind];
  return { workSpeed: disease.workSpeed, mood: disease.mood };
}

/** Too ill or hurt to work: stays in bed, or in a healer's care. */
export const bedridden = (s: Survivor, data: GameData): boolean =>
  s.condition !== null && conditionEffects(s.condition, data).workSpeed === 0;

/** Whether a survivor has arrived at their place in a healer's hut. */
export const inCare = (s: Survivor): boolean =>
  s.patientAt !== null &&
  s.route === null &&
  s.goal?.purpose === 'treatment' &&
  s.goal.building === s.patientAt;

/** What raises the chance of falling ill this hour. */
export interface RiskFactors {
  readonly cold: boolean;
  readonly hungry: boolean;
  readonly thirsty: boolean;
  readonly exhausted: boolean;
  readonly homeless: boolean;
  readonly poorDiet: boolean;
}

/** Illnesses among the people each survivor lives or works with, keyed by place. */
export type Contacts = ReadonlyMap<string, readonly DiseaseId[]>;

const places = (s: Survivor): string[] => {
  const keys: string[] = [];
  if (s.home !== null) keys.push(`home:${s.home}`);
  if (s.job !== null) keys.push(`job:${s.job}`);
  if (s.site !== null) keys.push(`site:${s.site}`);
  return keys;
};

/** Who is ill with what, by home and workplace, at the start of the hour. */
export function sickContacts(state: SimState): Contacts {
  const contacts = new Map<string, DiseaseId[]>();
  for (const s of state.survivors.list) {
    const kind = s.condition?.kind;
    if (!kind || kind === 'injury') continue;
    for (const key of places(s)) {
      const list = contacts.get(key) ?? [];
      list.push(kind);
      contacts.set(key, list);
    }
  }
  return contacts;
}

const hoursBetween = (
  days: { min: number; max: number },
  rng: { int(a: number, b: number): number },
) => rng.int(Math.max(1, Math.round(days.min * 24)), Math.max(1, Math.round(days.max * 24)));

/** Chance per day of falling ill with a disease, not counting contagion. */
export function illnessChance(
  disease: DiseaseDef,
  season: SeasonId | undefined,
  risks: RiskFactors,
): number {
  let chance = disease.chancePerDay;
  if (season) chance *= disease.seasons[season] ?? 1;
  for (const risk of Object.keys(risks) as (keyof RiskFactors)[]) {
    if (risks[risk]) chance *= disease.risks[risk];
  }
  return chance;
}

/**
 * An hour's chance for a healthy survivor to fall ill: each illness has a small chance of
 * its own, raised by the season and by cold, hunger, thirst, exhaustion, sleeping rough
 * and a poor diet, plus a chance of catching it from each sick person sharing their home
 * or workplace.
 */
export function catchIllness(
  state: SimState,
  ctx: SystemContext,
  s: Survivor,
  risks: RiskFactors,
  contacts: Contacts,
): void {
  if (s.condition) return;
  const { data } = ctx;
  const season = data.seasons[calendarAt(state.tick, data).seasonIndex]?.id;
  const rng = ctx.rng.get('health');
  const nearby = places(s).flatMap((key) => contacts.get(key) ?? []);
  for (const id of DISEASE_IDS) {
    const disease = data.diseases[id];
    const base = Math.min(1, illnessChance(disease, season, risks) / 24);
    const sick = nearby.filter((kind) => kind === id).length;
    const caught = 1 - (1 - Math.min(1, disease.contagion / 24)) ** sick;
    const roll = rng.next();
    const fromContact = roll >= base;
    if (roll >= base + (1 - base) * caught) continue;
    s.condition = { kind: id, left: hoursBetween(disease.days, rng) * 1000 };
    s.harm = id;
    ctx.survivorChanged(s.id);
    ctx.emit({
      type: 'fellIll',
      tick: state.tick,
      survivor: s.id,
      name: s.name,
      disease: id,
      caught: fromContact,
    });
    return;
  }
}

/**
 * An hour of work's chance of an accident, for those felling trees, quarrying and
 * building; higher in weather that slows work. Returns the health lost.
 */
export function workAccident(
  state: SimState,
  ctx: SystemContext,
  s: Survivor,
  weatherWorkSpeed: number,
): number {
  if (s.condition || (s.task !== 'working' && s.task !== 'building')) return 0;
  const { data } = ctx;
  const rules = data.health.injuries;
  const skill = s.task === 'building' ? 'construction' : data.professions[s.profession].skill;
  const chance =
    (rules.chancePerWorkHour[skill] ?? 0) * (weatherWorkSpeed < 1 ? rules.badWeather : 1);
  if (chance <= 0) return 0;
  const rng = ctx.rng.get('health');
  if (rng.next() >= chance) return 0;
  const harm = toPoints(rng.int(rules.harm.min, rules.harm.max));
  s.condition = { kind: 'injury', left: hoursBetween(rules.days, rng) * 1000 };
  s.harm = 'injury';
  ctx.survivorChanged(s.id);
  ctx.emit({ type: 'injured', tick: state.tick, survivor: s.id, name: s.name });
  return harm;
}

/** Healer's huts in use: their care rules and whether a healer is on hand. */
export interface Care {
  readonly patients: number;
  readonly recoveryFactor: number;
  readonly harmFactor: number;
  readonly medicinePerPatientPerDay: number;
  readonly staffed: boolean;
}

/** Every finished healer's hut by id. */
export function careSites(state: SimState, data: GameData): Map<number, Care> {
  const sites = new Map<number, Care>();
  for (const b of state.buildings.list) {
    const production = levelDef(data.buildings[b.type], b.level)?.production;
    if (production?.type !== 'care') continue;
    const staffed = state.survivors.list.some((s) => s.job === b.id && !bedridden(s, data));
    sites.set(b.id, { ...production, staffed });
  }
  return sites;
}

/**
 * An hour of a condition. Illness harms health every hour (much less in a healer's
 * care); recovery runs faster in bed and faster still with medicine. Returns the health
 * lost this hour. Clears the condition once it has run its course.
 */
export function hourOfCondition(
  state: SimState,
  ctx: SystemContext,
  s: Survivor,
  inBed: boolean,
  care: ReadonlyMap<number, Care>,
): number {
  const condition = s.condition;
  if (!condition) return 0;
  const { data } = ctx;
  const site = inCare(s) && s.patientAt !== null ? care.get(s.patientAt) : undefined;
  const tended = site?.staffed === true;
  let speed = inBed || site ? data.health.bedRestRecovery : 1;
  if (tended && site) {
    const dose = toMilli(site.medicinePerPatientPerDay / 24);
    if (state.economy.stock.medicine >= dose) {
      if (dose > 0) {
        takeResource(state.economy, 'medicine', dose, 'treatment');
        state.economy.revision++;
      }
      speed = Math.max(speed, site.recoveryFactor);
    }
  }
  let harm = 0;
  if (condition.kind !== 'injury') {
    harm = toPoints(data.diseases[condition.kind].harmPerHour);
    if (tended && site) harm = Math.round(harm * site.harmFactor);
  }
  condition.left -= Math.round(1000 * speed);
  if (condition.left <= 0) {
    s.condition = null;
    s.patientAt = null;
    ctx.emit({
      type: 'recovered',
      tick: state.tick,
      survivor: s.id,
      name: s.name,
      condition: condition.kind,
    });
    state.survivors.jobsDirty = true;
  }
  ctx.survivorChanged(s.id);
  return harm;
}

/**
 * Gives those too ill or hurt to work a bed in a healer's hut with a healer on hand,
 * keeping existing patients where they are. The rest stay in their own beds.
 */
export function assignPatients(state: SimState, ctx: SystemContext): void {
  const { data } = ctx;
  const care = careSites(state, data);
  const free = new Map<number, number>();
  for (const [id, site] of care) if (site.staffed) free.set(id, site.patients);
  const set = (s: Survivor, at: number | null) => {
    if (s.patientAt === at) return;
    s.patientAt = at;
    ctx.survivorChanged(s.id);
  };
  for (const s of state.survivors.list) {
    if (s.patientAt === null) continue;
    const room = free.get(s.patientAt) ?? 0;
    if (!bedridden(s, data) || room === 0) set(s, null);
    else free.set(s.patientAt, room - 1);
  }
  for (const s of state.survivors.list) {
    if (s.patientAt !== null || !bedridden(s, data)) continue;
    for (const [id, room] of free) {
      if (room === 0) continue;
      set(s, id);
      free.set(id, room - 1);
      break;
    }
  }
}

/** Midnight: yesterday's meals set the diet, and a new day's begins. */
export function dayOfMeals(state: SimState): void {
  const survivors = state.survivors;
  survivors.variety = survivors.foodsToday.length;
  survivors.foodsToday = [];
}

/** Happiness from yesterday's diet. */
export function dietMood(state: SimState, data: GameData): number {
  const { moodPerExtraFood, maxMood } = data.health.diet;
  return Math.min(maxMood, moodPerExtraFood * Math.max(0, state.survivors.variety - 1));
}
