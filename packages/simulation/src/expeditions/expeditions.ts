import {
  RESOURCE_IDS,
  type DestinationId,
  type DiseaseId,
  type GameData,
  type MishapId,
  type ProfessionId,
  type ResourceId,
  type SeasonDef,
} from '@frontier/game-data';
import { calendarAt, ticksPerDay } from '../calendar.js';
import { addResource, takeResource, toMilli } from '../economy/economy.js';
import type { SimEvent } from '../events.js';
import type { Rng } from '../rng.js';
import type { SimState } from '../state.js';
import type { SystemContext } from '../systems/system.js';
import { bedridden } from '../survivors/health.js';
import { eat, eatingOrder, storedNutrition, updateEfficiency } from '../survivors/needs.js';
import {
  clampPoints,
  skillFactor,
  skillHours,
  skillLevel,
  toPoints,
  type DeathCause,
  type Survivor,
} from '../survivors/survivors.js';

/** On the road there, searching, or on the road home. */
export type ExpeditionPhase = 'outbound' | 'searching' | 'returning';

/** Why a party came home before searching as long as planned. */
export type TurnBackReason = 'recalled' | 'supplies' | 'hurt';

/** How a journey ended for those who came home. */
export type ExpeditionOutcome = 'success' | 'cutShort' | 'losses';

export type ExpeditionLogKind = MishapId | 'arrived' | 'found' | 'died' | 'turnedBack';

/** One thing that happened on the journey, for the expedition's log. */
export interface ExpeditionLogEntry {
  readonly tick: number;
  readonly kind: ExpeditionLogKind;
  /** Who it happened to, if anyone in particular. */
  readonly name: string | null;
  /** A disease, a turn-back reason or a resource, depending on the kind. */
  readonly detail: string | null;
}

export interface Expedition {
  readonly id: number;
  readonly destination: DestinationId;
  /** Those still on the journey (full survivor records: they are not in the settlement). */
  members: Survivor[];
  /** Everyone who set out. */
  readonly party: readonly { readonly id: number; readonly name: string }[];
  phase: ExpeditionPhase;
  readonly departed: number;
  /** Ticks the current stage began and is due to end. */
  stageStart: number;
  stageEnd: number;
  /** Tick the next day on the road is reckoned (rations, mishaps, finds). */
  nextDay: number;
  /** Rations carried: milli-units of each food, and of water. */
  food: Partial<Record<ResourceId, number>>;
  water: number;
  /** What they found, in milli-units. */
  haul: Partial<Record<ResourceId, number>>;
  turnedBack: TurnBackReason | null;
  /** Days of searching done. */
  searched: number;
  log: ExpeditionLogEntry[];
}

export interface ExpeditionsState {
  list: Expedition[];
  nextId: number;
  /** Bumped whenever an expedition changes, so deltas carry them. */
  revision: number;
}

/** What clients receive about someone away on an expedition. */
export interface ExpeditionMemberView {
  readonly id: number;
  readonly name: string;
  readonly profession: ProfessionId;
  readonly health: number;
  readonly condition: DiseaseId | 'injury' | null;
}

export interface ExpeditionView {
  readonly id: number;
  readonly destination: DestinationId;
  readonly members: readonly ExpeditionMemberView[];
  /** Names of those who set out but died on the way. */
  readonly lost: readonly string[];
  readonly phase: ExpeditionPhase;
  readonly departed: number;
  readonly stageEnd: number;
  /** When they are expected home if nothing changes. */
  readonly expectedBack: number;
  /** Days the rations last for those still on the journey. */
  readonly rationDays: number;
  readonly haul: Readonly<Partial<Record<ResourceId, number>>>;
  readonly turnedBack: TurnBackReason | null;
  readonly log: readonly ExpeditionLogEntry[];
}

/** Log entries kept per expedition. */
const LOG_LIMIT = 16;

export const createExpeditionsState = (): ExpeditionsState => ({
  list: [],
  nextId: 1,
  revision: 0,
});

/** Milli-nutrition and milli-water `people` need for `days`. */
export function rationsFor(people: number, days: number, data: GameData) {
  const { needs } = data.economy;
  return {
    nutrition: toMilli(people * days * needs.nutritionPerSurvivorPerDay),
    water: toMilli(people * days * needs.waterPerSurvivorPerDay),
  };
}

/** Milli-nutrition in a set of carried foods. */
function nutritionIn(food: Partial<Record<ResourceId, number>>, data: GameData): number {
  let total = 0;
  for (const [id, amount] of Object.entries(food)) {
    total += (amount ?? 0) * (data.resources[id as ResourceId].nutrition ?? 0);
  }
  return total;
}

/** How many days the carried rations last the members still on the journey. */
export function rationDays(e: Expedition, data: GameData): number {
  if (e.members.length === 0) return 0;
  const perDay = rationsFor(e.members.length, 1, data);
  return Math.min(nutritionIn(e.food, data) / perDay.nutrition, e.water / perDay.water);
}

/** The least rations a party must carry: enough to get there and back. */
export const minSupplyDays = (destination: DestinationId, data: GameData): number =>
  Math.ceil(data.expeditions.destinations[destination].travelDays * 2);

/** Rations for the whole journey as planned: there, the full search and back. */
export const plannedSupplyDays = (destination: DestinationId, data: GameData): number => {
  const dest = data.expeditions.destinations[destination];
  return Math.ceil(dest.travelDays * 2 + dest.searchDays);
};

/** The best skill level among the members in the destination's skill. */
function bestLevel(e: Expedition, data: GameData): number {
  const skill = data.expeditions.destinations[e.destination].skill;
  let best = 1;
  for (const s of e.members) {
    best = Math.max(best, skillLevel(skillHours(s.experience[skill], data), data));
  }
  return best;
}

/** Chance that something goes wrong on a day away, given season, skill and party size. */
export function dangerPerDay(e: Expedition, tick: number, data: GameData): number {
  const rules = data.expeditions;
  const season = data.seasons[calendarAt(tick, data).seasonIndex] as SeasonDef;
  const skill = Math.max(0, 1 - rules.skillSafety * (bestLevel(e, data) - 1));
  const party = Math.max(0, 1 - rules.partySafety * (e.members.length - 1));
  return rules.destinations[e.destination].danger * rules.seasonDanger[season.id] * skill * party;
}

/** When the party is expected home if nothing changes. */
export function expectedBack(e: Expedition, data: GameData): number {
  const dest = data.expeditions.destinations[e.destination];
  const tpd = ticksPerDay(data);
  const travel = Math.round(dest.travelDays * tpd);
  if (e.phase === 'returning') return e.stageEnd;
  if (e.phase === 'searching') return e.stageEnd + travel;
  return e.stageEnd + dest.searchDays * tpd + travel;
}

export function expeditionView(e: Expedition, data: GameData): ExpeditionView {
  const here = new Set(e.members.map((s) => s.id));
  return {
    id: e.id,
    destination: e.destination,
    members: e.members.map((s) => ({
      id: s.id,
      name: s.name,
      profession: s.profession,
      health: s.health,
      condition: s.condition?.kind ?? null,
    })),
    lost: e.party.filter((p) => !here.has(p.id)).map((p) => p.name),
    phase: e.phase,
    departed: e.departed,
    stageEnd: e.stageEnd,
    expectedBack: expectedBack(e, data),
    rationDays: Math.round(rationDays(e, data) * 10) / 10,
    haul: { ...e.haul },
    turnedBack: e.turnedBack,
    log: e.log.map((entry) => ({ ...entry })),
  };
}

/** What a command handler can report back to the simulation. */
export interface LaunchHooks {
  emit(event: SimEvent): void;
  survivorRemoved(id: number): void;
}

/**
 * Sends a party out: checks the party and rations, packs the rations from the stores
 * and takes the members out of the settlement. Returns a player-facing reason on failure.
 */
export function launchExpedition(
  state: SimState,
  data: GameData,
  hooks: LaunchHooks,
  destination: string,
  memberIds: readonly number[],
  supplyDays: number,
): { ok: true; expedition: Expedition } | { ok: false; reason: string } {
  const rules = data.expeditions;
  if (!(destination in rules.destinations)) {
    return { ok: false, reason: `Unknown destination "${destination}".` };
  }
  const dest = rules.destinations[destination as DestinationId];
  if (state.expeditions.list.length >= rules.maxActive) {
    return {
      ok: false,
      reason: `No more than ${rules.maxActive} expeditions can be away at once.`,
    };
  }
  if (memberIds.length === 0) return { ok: false, reason: 'Choose who is to go.' };
  if (memberIds.length > rules.maxParty) {
    return { ok: false, reason: `At most ${rules.maxParty} can go on one expedition.` };
  }
  if (new Set(memberIds).size !== memberIds.length) {
    return { ok: false, reason: 'Someone was chosen twice.' };
  }
  const members: Survivor[] = [];
  for (const id of memberIds) {
    const s = state.survivors.list.find((v) => v.id === id);
    if (!s) return { ok: false, reason: 'One of them is no longer in the settlement.' };
    if (s.condition || s.patientAt !== null || s.recovering) {
      return { ok: false, reason: `${s.name} is in no state for a long journey.` };
    }
    members.push(s);
  }
  if (state.survivors.list.length === members.length) {
    return { ok: false, reason: 'Someone has to stay behind to keep the settlement going.' };
  }
  const least = minSupplyDays(dest.id, data);
  if (!Number.isInteger(supplyDays) || supplyDays < least || supplyDays > rules.maxSupplyDays) {
    return {
      ok: false,
      reason: `Pack between ${least} and ${rules.maxSupplyDays} days of rations for ${dest.name.toLowerCase()}.`,
    };
  }
  const need = rationsFor(members.length, supplyDays, data);
  if (storedNutrition(state.economy, data) < need.nutrition) {
    return { ok: false, reason: `There is not enough food for ${supplyDays} days of rations.` };
  }
  if (state.economy.stock.water < need.water) {
    return { ok: false, reason: `There is not enough water for ${supplyDays} days of rations.` };
  }

  // Pack: the same mix of foods a meal would use, taken from the stores.
  const before: Partial<Record<ResourceId, number>> = {};
  for (const id of RESOURCE_IDS) before[id] = state.economy.stock[id];
  eat(state.economy, data, need.nutrition, 'expeditions');
  const food: Partial<Record<ResourceId, number>> = {};
  for (const id of RESOURCE_IDS) {
    const packed = (before[id] ?? 0) - state.economy.stock[id];
    if (packed > 0) food[id] = packed;
  }
  const water = takeResource(state.economy, 'water', need.water, 'expeditions');

  const ids = new Set(memberIds);
  state.survivors.list = state.survivors.list.filter((s) => !ids.has(s.id));
  for (const s of members) {
    s.job = null;
    s.site = null;
    s.home = null;
    s.patientAt = null;
    s.scout = null;
    s.search = null;
    s.goal = null;
    s.route = null;
    s.needsPath = false;
    s.unreachable = null;
    s.task = 'idle';
    hooks.survivorRemoved(s.id);
  }
  state.survivors.jobsDirty = true;
  state.economy.survivors = state.survivors.list.length;
  state.economy.revision++;

  const tpd = ticksPerDay(data);
  const expedition: Expedition = {
    id: state.expeditions.nextId++,
    destination: dest.id,
    members,
    party: members.map((s) => ({ id: s.id, name: s.name })),
    phase: 'outbound',
    departed: state.tick,
    stageStart: state.tick,
    stageEnd: state.tick + Math.round(dest.travelDays * tpd),
    nextDay: state.tick + tpd,
    food,
    water,
    haul: {},
    turnedBack: null,
    searched: 0,
    log: [],
  };
  state.expeditions.list.push(expedition);
  state.expeditions.revision++;
  hooks.emit({
    type: 'expeditionDeparted',
    tick: state.tick,
    expedition: expedition.id,
    destination: dest.id,
    names: members.map((s) => s.name),
  });
  return { ok: true, expedition };
}

/** Turns the party for home: back the way they came, as far as they had gone. */
export function turnBack(
  state: SimState,
  e: Expedition,
  data: GameData,
  reason: TurnBackReason,
  emit: (event: SimEvent) => void,
): void {
  if (e.phase === 'returning') return;
  const travel = Math.round(
    data.expeditions.destinations[e.destination].travelDays * ticksPerDay(data),
  );
  const elapsed = e.phase === 'outbound' ? state.tick - e.stageStart : travel;
  e.phase = 'returning';
  e.stageStart = state.tick;
  e.stageEnd = state.tick + elapsed;
  e.turnedBack = reason;
  log(e, state.tick, 'turnedBack', null, reason);
  state.expeditions.revision++;
  emit({
    type: 'expeditionTurnedBack',
    tick: state.tick,
    expedition: e.id,
    destination: e.destination,
    reason,
  });
}

function log(
  e: Expedition,
  tick: number,
  kind: ExpeditionLogKind,
  name: string | null,
  detail: string | null,
): void {
  e.log.push({ tick, kind, name, detail });
  if (e.log.length > LOG_LIMIT) e.log.splice(0, e.log.length - LOG_LIMIT);
}

const between = (r: { min: number; max: number }, rng: Rng): number =>
  rng.int(Math.round(r.min), Math.round(r.max) + 1);

/** Eats a day's rations from what the party carries; returns the shares met (0…1). */
function eatRations(e: Expedition, data: GameData): { fed: number; watered: number } {
  const need = rationsFor(e.members.length, 1, data);
  let remaining = need.nutrition;
  for (const id of eatingOrder(data)) {
    const have = e.food[id] ?? 0;
    if (remaining <= 0 || have <= 0) continue;
    const perUnit = data.resources[id].nutrition as number;
    const eaten = Math.min(have, Math.ceil(remaining / perUnit));
    e.food[id] = have - eaten;
    if (e.food[id] === 0) delete e.food[id];
    remaining -= eaten * perUnit;
  }
  const drunk = Math.min(e.water, need.water);
  e.water -= drunk;
  return {
    fed:
      need.nutrition === 0
        ? 1
        : Math.min(1, (need.nutrition - Math.max(0, remaining)) / need.nutrition),
    watered: need.water === 0 ? 1 : drunk / need.water,
  };
}

/** Rolls for something going wrong; returns whether the day was lost to a delay. */
function mishap(state: SimState, ctx: SystemContext, e: Expedition, rng: Rng): boolean {
  const { data } = ctx;
  const rules = data.expeditions;
  if (rng.next() >= dangerPerDay(e, state.tick, data)) return false;
  const kinds = Object.values(rules.mishaps).filter((m) => m.weight > 0);
  let roll = rng.next() * kinds.reduce((sum, m) => sum + m.weight, 0);
  let kind: MishapId = (kinds[kinds.length - 1] as (typeof kinds)[number]).id;
  for (const m of kinds) {
    roll -= m.weight;
    if (roll < 0) {
      kind = m.id;
      break;
    }
  }
  const healthy = e.members.filter((s) => s.condition === null);
  if ((kind === 'injury' || kind === 'illness') && healthy.length === 0) kind = 'delay';
  let name: string | null = null;
  let detail: string | null = null;
  let delayed = false;
  switch (kind) {
    case 'injury': {
      const s = rng.pick(healthy);
      const injuries = data.health.injuries;
      s.health = clampPoints(s.health - toPoints(between(injuries.harm, rng)));
      s.condition = {
        kind: 'injury',
        left:
          Math.max(1, between({ min: injuries.days.min * 24, max: injuries.days.max * 24 }, rng)) *
          1000,
      };
      s.harm = 'injury';
      name = s.name;
      break;
    }
    case 'illness': {
      const s = rng.pick(healthy);
      const disease = rng.pick(rules.illnesses);
      const days = data.diseases[disease].days;
      s.condition = {
        kind: disease,
        left: Math.max(1, between({ min: days.min * 24, max: days.max * 24 }, rng)) * 1000,
      };
      s.harm = disease;
      name = s.name;
      detail = disease;
      break;
    }
    case 'lostSupplies': {
      const keep =
        1 -
        (rules.suppliesLost.min + rng.next() * (rules.suppliesLost.max - rules.suppliesLost.min));
      for (const id of Object.keys(e.food) as ResourceId[]) {
        e.food[id] = Math.floor((e.food[id] ?? 0) * keep);
        if (e.food[id] === 0) delete e.food[id];
      }
      e.water = Math.floor(e.water * keep);
      break;
    }
    case 'attack': {
      for (const s of e.members) {
        s.health = clampPoints(s.health - toPoints(between(rules.attackHarm, rng)));
        s.harm = 'injury';
      }
      break;
    }
    case 'delay': {
      // On the road a delay pushes the stage back; while searching it costs the day.
      if (e.phase === 'searching') delayed = true;
      else e.stageEnd += Math.round(rules.delayDays * ticksPerDay(data));
      break;
    }
  }
  log(e, state.tick, kind, name, detail);
  ctx.emit({
    type: 'expeditionMishap',
    tick: state.tick,
    expedition: e.id,
    destination: e.destination,
    mishap: kind,
    name,
  });
  return delayed;
}

/** A day of searching: each find the party comes across, up to what they can carry. */
function search(state: SimState, ctx: SystemContext, e: Expedition, rng: Rng): void {
  const { data } = ctx;
  const rules = data.expeditions;
  const dest = rules.destinations[e.destination];
  const factor = skillFactor(bestLevel(e, data), data);
  let carried = Object.values(e.haul).reduce((sum, v) => sum + (v ?? 0), 0);
  const capacity = toMilli(rules.carryPerMember * e.members.length);
  for (const find of dest.finds) {
    if (rng.next() >= find.chance) continue;
    let units = 0;
    for (let i = 0; i < e.members.length; i++) units += between(find.perMember, rng);
    const amount = Math.min(toMilli(Math.floor(units * factor)), Math.max(0, capacity - carried));
    if (amount <= 0) continue;
    e.haul[find.resource] = (e.haul[find.resource] ?? 0) + amount;
    carried += amount;
    log(e, state.tick, 'found', null, find.resource);
  }
  e.searched++;
}

/** Someone dies on the road: the settlement grieves as for a death at home. */
function dieOnTheRoad(state: SimState, ctx: SystemContext, e: Expedition, s: Survivor): void {
  e.members = e.members.filter((m) => m !== s);
  const survivors = state.survivors;
  survivors.grief = Math.min(
    toPoints(50),
    survivors.grief + toPoints(ctx.data.survivors.mood.deathGrief),
  );
  log(e, state.tick, 'died', s.name, s.harm);
  const cause: DeathCause = s.harm ?? 'injury';
  ctx.emit({ type: 'survivorDied', tick: state.tick, survivor: s.id, name: s.name, cause });
}

/**
 * A day away: the party eats and drinks from its rations, illnesses and injuries run
 * their course, something may go wrong, a searching party looks for finds, the dead are
 * mourned, and the party turns for home when hurt or short of rations.
 */
function dayAway(state: SimState, ctx: SystemContext, e: Expedition): void {
  const { data } = ctx;
  const rules = data.expeditions;
  const rng = ctx.rng.get('expeditions');
  const tpd = ticksPerDay(data);
  e.nextDay += tpd;

  const { fed, watered } = eatRations(e, data);
  for (const s of e.members) {
    let harm = (1 - fed) * rules.hungerHarmPerDay + (1 - watered) * rules.thirstHarmPerDay;
    s.hunger = toPoints(25 + 60 * (1 - fed));
    s.thirst = toPoints(25 + 60 * (1 - watered));
    if (fed < 1) s.harm = 'starvation';
    if (watered < 1) s.harm = 'dehydration';
    const condition = s.condition;
    if (condition) {
      if (condition.kind !== 'injury') harm += data.diseases[condition.kind].harmPerHour * 24;
      condition.left -= 24_000;
      if (condition.left <= 0) {
        s.condition = null;
        ctx.emit({
          type: 'recovered',
          tick: state.tick,
          survivor: s.id,
          name: s.name,
          condition: condition.kind,
        });
      }
    }
    s.health = clampPoints(s.health - toPoints(harm));
  }

  const delayed = mishap(state, ctx, e, rng);
  if (e.phase === 'searching' && !delayed) search(state, ctx, e, rng);

  for (const s of [...e.members]) if (s.health <= 0) dieOnTheRoad(state, ctx, e, s);
  state.expeditions.revision++;
  if (e.members.length === 0) return;

  if (e.phase === 'returning') return;
  const turnAt = toPoints(rules.turnBackHealth);
  if (e.members.some((s) => s.health < turnAt || bedridden(s, data))) {
    turnBack(state, e, data, 'hurt', ctx.emit);
    return;
  }
  const dest = rules.destinations[e.destination];
  const days = rationDays(e, data);
  const left = (e.stageEnd - state.tick) / tpd;
  // Going on must still leave enough for another day's search (if one is ahead) and the
  // way back.
  const needed =
    e.phase === 'outbound' ? left + 1 + dest.travelDays : dest.travelDays + (left > 0 ? 1 : 0);
  if (days < needed) turnBack(state, e, data, 'supplies', ctx.emit);
}

/** The party walks back into the camp with whatever they carry. */
function comeHome(state: SimState, ctx: SystemContext, e: Expedition): void {
  const { data } = ctx;
  const rules = data.expeditions;
  const rng = ctx.rng.get('expeditions');
  const camp = state.buildings.list.find((b) => b.type === 'camp');
  const { width, depth } = data.buildings.camp.footprint;
  const cx = camp ? camp.x : ctx.world.start.x - 2;
  const cz = camp ? camp.z : ctx.world.start.z - 2;
  const outcome: ExpeditionOutcome =
    e.members.length < e.party.length ? 'losses' : e.turnedBack ? 'cutShort' : 'success';
  const skill = rules.destinations[e.destination].skill;
  const practice = Math.round((state.tick - e.departed) * rules.practice);
  for (const s of e.members) {
    s.x = (cx + rng.int(0, width)) * 1000 + rng.int(150, 850);
    s.z = (cz + rng.int(0, depth)) * 1000 + rng.int(150, 850);
    s.task = 'idle';
    s.energy = Math.min(s.energy, toPoints(45));
    s.experience[skill] += practice;
    if (outcome === 'success') s.morale = clampPoints(s.morale + toPoints(rules.successMorale));
    updateEfficiency(s, data);
    state.survivors.list.push(s);
    ctx.survivorChanged(s.id);
  }
  state.survivors.list.sort((a, b) => a.id - b.id);
  state.survivors.jobsDirty = true;
  state.economy.survivors = state.survivors.list.length;

  const haul: Partial<Record<ResourceId, number>> = {};
  for (const [id, amount] of Object.entries(e.haul) as [ResourceId, number][]) {
    if (amount > 0) {
      addResource(state.economy, data, id, amount, 'expeditions');
      haul[id] = amount;
    }
  }
  // Uneaten rations go back into the stores.
  for (const [id, amount] of Object.entries(e.food) as [ResourceId, number][]) {
    if (amount > 0) addResource(state.economy, data, id, amount, 'expeditions');
  }
  if (e.water > 0) addResource(state.economy, data, 'water', e.water, 'expeditions');
  state.economy.revision++;

  const here = new Set(e.members.map((s) => s.id));
  state.expeditions.list = state.expeditions.list.filter((other) => other !== e);
  state.expeditions.revision++;
  ctx.emit({
    type: 'expeditionReturned',
    tick: state.tick,
    expedition: e.id,
    destination: e.destination,
    outcome,
    reason: e.turnedBack,
    names: e.members.map((s) => s.name),
    lost: e.party.filter((p) => !here.has(p.id)).map((p) => p.name),
    haul,
  });
}

/** Moves an expedition on: days away, arrival, the end of the search and the way home. */
export function updateExpedition(state: SimState, ctx: SystemContext, e: Expedition): void {
  const { data } = ctx;
  if (state.tick >= e.nextDay) {
    dayAway(state, ctx, e);
    if (e.members.length === 0) {
      state.expeditions.list = state.expeditions.list.filter((other) => other !== e);
      state.expeditions.revision++;
      ctx.emit({
        type: 'expeditionLost',
        tick: state.tick,
        expedition: e.id,
        destination: e.destination,
        names: e.party.map((p) => p.name),
      });
      return;
    }
  }
  if (state.tick < e.stageEnd) return;
  const dest = data.expeditions.destinations[e.destination];
  const tpd = ticksPerDay(data);
  if (e.phase === 'outbound') {
    e.phase = 'searching';
    e.stageStart = state.tick;
    e.stageEnd = state.tick + dest.searchDays * tpd;
    log(e, state.tick, 'arrived', null, null);
    state.expeditions.revision++;
    ctx.emit({
      type: 'expeditionArrived',
      tick: state.tick,
      expedition: e.id,
      destination: e.destination,
    });
  } else if (e.phase === 'searching') {
    e.phase = 'returning';
    e.stageStart = state.tick;
    e.stageEnd = state.tick + Math.round(dest.travelDays * tpd);
    state.expeditions.revision++;
  } else {
    comeHome(state, ctx, e);
  }
}
