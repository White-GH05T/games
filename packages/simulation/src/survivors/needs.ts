import { RESOURCE_IDS, type GameData, type ResourceId } from '@frontier/game-data';

import { housingCapacity } from '../buildings/operations.js';
import { takeResource, toMilli, type EconomyState } from '../economy/economy.js';
import { recordUnmet, type FlowSource } from '../economy/ledger.js';
import { temperatureAt, weatherKind } from '../weather/weather.js';
import type { SimState } from '../state.js';
import type { SystemContext } from '../systems/system.js';
import {
  bedridden,
  careSites,
  catchIllness,
  conditionEffects,
  dietMood,
  hourOfCondition,
  inCare,
  sickContacts,
  workAccident,
} from './health.js';
import {
  clampPoints,
  MAX_POINTS,
  POINTS,
  skillFactor,
  skillHours,
  skillLevel,
  spawnSurvivor,
  toPoints,
  type Survivor,
} from './survivors.js';

/** Foods in the order survivors eat them: most perishable first, then by resource order. */
export const eatingOrder = (data: GameData): ResourceId[] =>
  RESOURCE_IDS.filter((id) => data.resources[id].nutrition !== undefined).sort(
    (a, b) =>
      data.resources[b].spoilagePerDay - data.resources[a].spoilagePerDay ||
      RESOURCE_IDS.indexOf(a) - RESOURCE_IDS.indexOf(b),
  );

/**
 * Eats `nutrition` milli-nutrition from stored food, as varied a meal as the stores allow:
 * an equal share of every food in stock, then whatever is still missing in eating order.
 * Returns the shortfall and the kinds of food eaten.
 */
export function eat(
  economy: EconomyState,
  data: GameData,
  nutrition: number,
  source: FlowSource = 'meals',
): { missing: number; foods: ResourceId[] } {
  const order = eatingOrder(data).filter((food) => economy.stock[food] > 0);
  const foods = new Set<ResourceId>();
  let remaining = nutrition;
  const take = (food: ResourceId, wanted: number) => {
    const perUnit = data.resources[food].nutrition as number;
    const eaten = takeResource(economy, food, Math.ceil(wanted / perUnit), source);
    if (eaten > 0) foods.add(food);
    remaining -= eaten * perUnit;
  };
  const share = order.length > 0 ? Math.floor(nutrition / order.length) : 0;
  for (const food of order) if (remaining > 0 && share > 0) take(food, Math.min(share, remaining));
  for (const food of order) if (remaining > 0) take(food, remaining);
  return { missing: Math.max(0, remaining), foods: [...foods] };
}

function shortage(state: SimState, ctx: SystemContext, need: 'food' | 'water', missing: number) {
  recordUnmet(state.economy.ledger, need, missing);
  state.economy.revision++;
  ctx.emit({ type: 'shortage', tick: state.tick, need, missing });
}

/**
 * A meal: everyone eats and drinks a share of the day's ration from the common stores.
 * When the stores fall short, everybody gets the same smaller portion and their hunger
 * or thirst falls by that much less.
 */
export function serveMeal(state: SimState, ctx: SystemContext, consumption: number): void {
  const { data } = ctx;
  const people = state.survivors.list;
  if (people.length === 0) return;
  const { needs } = data.economy;
  const share = people.length / needs.mealHours.length;
  const nutrition = toMilli(share * needs.nutritionPerSurvivorPerDay * consumption);
  const { missing: missingFood, foods } = eat(state.economy, data, nutrition);
  const today = state.survivors.foodsToday;
  for (const food of foods) if (!today.includes(food)) today.push(food);
  if (missingFood > 0) shortage(state, ctx, 'food', missingFood);
  const water = toMilli(share * needs.waterPerSurvivorPerDay * consumption);
  const missingWater = water - takeResource(state.economy, 'water', water, 'meals');
  if (missingWater > 0) shortage(state, ctx, 'water', missingWater);

  const fed = nutrition === 0 ? 1 : (nutrition - missingFood) / nutrition;
  const watered = water === 0 ? 1 : (water - missingWater) / water;
  const def = data.survivors.needs;
  const hungerRelief = Math.round(toPoints(def.mealHungerRelief) * fed);
  const thirstRelief = Math.round(toPoints(def.mealThirstRelief) * watered);
  for (const s of people) {
    s.hunger = clampPoints(s.hunger - hungerRelief);
    s.thirst = clampPoints(s.thirst - thirstRelief);
    ctx.survivorChanged(s.id);
  }
}

/** Whether the survivor is in their own bed (or resting at home). */
const atHome = (s: Survivor): boolean =>
  s.home !== null && s.route === null && s.goal?.purpose === 'home' && s.goal.building === s.home;

/** In a bed: their own, or one in a healer's hut. */
export const inBed = (s: Survivor): boolean => atHome(s) || inCare(s);

/** Work-speed multiplier from morale, linear between the 0 and 100 morale speeds. */
function moraleFactor(morale: number, data: GameData): number {
  const { workSpeedAtZeroMorale: low, workSpeedAtFullMorale: high } = data.survivors.mood;
  return low + ((high - low) * morale) / MAX_POINTS;
}

/**
 * Recomputes how fast a survivor works, in permille, given the weather's work speed. Skill,
 * morale, tiredness and illness all count.
 */
export function updateEfficiency(s: Survivor, data: GameData, weather = 1): void {
  const skill = data.professions[s.profession].skill;
  const level = skillLevel(skillHours(s.experience[skill], data), data);
  const tired = s.energy < toPoints(data.survivors.needs.exhausted * 2);
  const factor =
    skillFactor(level, data) *
    moraleFactor(s.morale, data) *
    (tired ? data.survivors.mood.tiredWorkSpeed : 1) *
    (s.condition ? conditionEffects(s.condition, data).workSpeed : 1) *
    weather;
  s.efficiency = Math.max(1, Math.round(1000 * factor));
}

const approach = (value: number, target: number, step: number): number =>
  value < target ? Math.min(target, value + step) : Math.max(target, value - step);

/**
 * One hour of needs for everyone: hunger and thirst rise, energy follows what they were
 * doing, health suffers from starvation, thirst, unheated nights, bitter cold outdoors,
 * illness and accidents at work (and slowly heals otherwise), illnesses run their course
 * and new ones may be caught, happiness drifts toward what their circumstances deserve
 * and morale toward happiness less the settlement's grief. Survivors whose health reaches
 * zero die.
 */
export function hourOfNeeds(state: SimState, ctx: SystemContext): void {
  const { data } = ctx;
  const def = data.survivors.needs;
  const mood = data.survivors.mood;
  const cold = state.survivors.cold;
  const weather = weatherKind(state.weather, data);
  // Bitter cold harms anyone out in it, day or night, however well the homes are heated.
  const freezing =
    temperatureAt(state.tick, state.weather.kind, data) < data.economy.heating.exposureC;
  const contacts = sickContacts(state);
  const care = careSites(state, data);
  const poorDiet = state.survivors.variety <= data.health.diet.poorAtMost;
  const diet = dietMood(state, data);
  const dead: Survivor[] = [];
  for (const s of state.survivors.list) {
    s.hunger = clampPoints(s.hunger + toPoints(def.hungerPerHour));
    s.thirst = clampPoints(s.thirst + toPoints(def.thirstPerHour));

    const bed = inBed(s);
    let energy = 0;
    switch (s.task) {
      case 'working':
      case 'building':
        energy = -def.energyWorkPerHour;
        break;
      case 'walking':
        energy = -def.energyWalkPerHour;
        break;
      case 'sleeping':
        energy = bed ? def.energySleepInBedPerHour : def.energySleepOutsidePerHour;
        break;
      case 'idle':
      case 'resting':
        energy = def.energyRestPerHour;
        break;
    }
    s.energy = clampPoints(s.energy + toPoints(energy));

    const critical = toPoints(def.critical);
    let damage = 0;
    if (s.hunger >= critical) {
      damage += toPoints(def.starvationDamagePerHour);
      s.harm = 'starvation';
    }
    if (s.thirst >= critical) {
      damage += toPoints(def.dehydrationDamagePerHour);
      s.harm = 'dehydration';
    }
    const outdoors = !bed;
    const exposed = freezing && outdoors;
    if (cold || exposed) {
      const sleepingRough = s.home === null && !inCare(s);
      const times = (cold && sleepingRough ? 2 : 1) + (exposed && cold ? 1 : 0);
      damage += toPoints(def.coldDamagePerHour) * times;
      if (s.harm === null) s.harm = 'cold';
    }
    const accident = workAccident(state, ctx, s, weather.workSpeed);
    damage += accident;
    const illness = s.condition?.kind;
    const sickness = hourOfCondition(state, ctx, s, bed, care);
    if (sickness > 0 && illness) {
      damage += sickness;
      s.harm = illness;
    }
    if (damage > 0) s.health = clampPoints(s.health - damage);
    else if (s.hunger < toPoints(50) && s.thirst < toPoints(50)) {
      s.health = clampPoints(s.health + toPoints(def.healPerHour) * (bed ? 2 : 1));
      if (s.health === MAX_POINTS && !s.condition) s.harm = null;
    }
    if (s.health <= 0) {
      dead.push(s);
      continue;
    }

    catchIllness(
      state,
      ctx,
      s,
      {
        cold: cold || exposed,
        hungry: s.hunger >= toPoints(50),
        thirsty: s.thirst >= toPoints(50),
        exhausted: s.energy < toPoints(def.exhausted * 2),
        homeless: s.home === null,
        poorDiet,
      },
      contacts,
    );

    if (bedridden(s, data) || s.energy < toPoints(def.exhausted) || s.health < toPoints(def.unwell))
      s.recovering = true;
    else if (s.recovering && s.energy >= toPoints(def.rested)) s.recovering = false;

    let happiness = mood.baseHappiness;
    if (s.home === null) happiness += mood.homeless;
    if (s.hunger >= toPoints(50)) happiness += mood.hungry;
    if (s.thirst >= toPoints(50)) happiness += mood.thirsty;
    if (s.energy < toPoints(25)) happiness += mood.tired;
    if (cold || exposed) happiness += mood.cold;
    happiness += weather.mood;
    if (s.health < toPoints(50)) happiness += mood.unwell;
    if (s.job !== null || s.site !== null) happiness += mood.employed;
    if (s.condition) happiness += conditionEffects(s.condition, data).mood;
    happiness += diet;
    s.happiness = approach(
      s.happiness,
      clampPoints(toPoints(happiness)),
      toPoints(mood.happinessChangePerHour),
    );
    s.morale = approach(
      s.morale,
      clampPoints(s.happiness - state.survivors.grief),
      toPoints(mood.moraleChangePerHour),
    );
    updateEfficiency(s, data, weather.workSpeed);
    ctx.survivorChanged(s.id);
  }
  for (const s of dead) killSurvivor(state, ctx, s);
}

export function killSurvivor(state: SimState, ctx: SystemContext, s: Survivor): void {
  const survivors = state.survivors;
  survivors.list = survivors.list.filter((other) => other !== s);
  survivors.grief = Math.min(
    toPoints(50),
    survivors.grief + toPoints(ctx.data.survivors.mood.deathGrief),
  );
  survivors.jobsDirty = true;
  state.economy.survivors = survivors.list.length;
  state.economy.revision++;
  ctx.survivorRemoved(s.id);
  ctx.emit({
    type: 'survivorDied',
    tick: state.tick,
    survivor: s.id,
    name: s.name,
    cause: s.harm ?? 'starvation',
  });
}

/** Midnight: grief fades. */
export function dayOfMourning(state: SimState, ctx: SystemContext): void {
  const recovery = toPoints(ctx.data.survivors.mood.griefRecoveryPerDay);
  state.survivors.grief = Math.max(0, state.survivors.grief - recovery);
}

/** Total milli-nutrition of stored food. */
export function storedNutrition(economy: EconomyState, data: GameData): number {
  let total = 0;
  for (const id of RESOURCE_IDS) total += economy.stock[id] * (data.resources[id].nutrition ?? 0);
  return total;
}

/**
 * Once a day, newcomers join if the settlement has spare beds, food and water for
 * everyone for a few days, and good average morale. They appear some way off and walk to
 * the camp.
 */
export function welcomeNewcomers(state: SimState, ctx: SystemContext, day: number): void {
  const { data, world } = ctx;
  const rules = data.survivors.immigration;
  const survivors = state.survivors;
  if (survivors.lastArrivalDay === day) return;
  const population = survivors.list.length;
  // A settlement that has died out attracts no one.
  if (population === 0) return;
  // People away on expeditions keep a claim on a bed.
  const away = state.expeditions.list.reduce((n, e) => n + e.members.length, 0);
  const beds = housingCapacity(state, data) - population - away;
  if (beds <= 0) return;
  const { needs } = data.economy;
  const days = rules.daysOfSupplies;
  const foodNeeded = toMilli(population * needs.nutritionPerSurvivorPerDay * days);
  const waterNeeded = toMilli(population * needs.waterPerSurvivorPerDay * days);
  if (storedNutrition(state.economy, data) < foodNeeded) return;
  if (state.economy.stock.water < waterNeeded) return;
  const morale = survivors.list.reduce((sum, s) => sum + s.morale, 0) / population;
  if (morale < toPoints(rules.minMorale)) return;

  const rng = ctx.rng.get('survivors');
  const count = Math.min(beds, rng.int(1, rules.maxPerDay));
  const camp = state.buildings.list.find((b) => b.type === 'camp');
  const cx = camp ? camp.x + 2 : world.start.x;
  const cz = camp ? camp.z + 2 : world.start.z;
  const terrain = ctx.terrain();
  let spot: { x: number; z: number } | null = null;
  for (let attempt = 0; attempt < 16 && !spot; attempt++) {
    const angle = rng.next() * Math.PI * 2;
    const x = Math.round(cx + Math.cos(angle) * rules.arrivalDistance);
    const z = Math.round(cz + Math.sin(angle) * rules.arrivalDistance);
    if (x < 0 || z < 0 || x >= world.size || z >= world.size) continue;
    if ((terrain[z * world.size + x] as number) > 0) spot = { x, z };
  }
  spot ??= { x: cx, z: cz };
  const arrivals: Survivor[] = [];
  for (let i = 0; i < count; i++) {
    const s = spawnSurvivor(survivors, data, rng, spot.x * 1000 + 500, spot.z * 1000 + 500);
    s.hunger = toPoints(rng.int(30, 50));
    s.thirst = toPoints(rng.int(30, 50));
    s.energy = toPoints(rng.int(50, 70));
    s.happiness = toPoints(70);
    s.morale = toPoints(70);
    updateEfficiency(s, data, weatherKind(state.weather, data).workSpeed);
    arrivals.push(s);
    ctx.survivorChanged(s.id);
  }
  survivors.lastArrivalDay = day;
  state.economy.survivors = survivors.list.length;
  state.economy.revision++;
  ctx.emit({
    type: 'survivorsArrived',
    tick: state.tick,
    survivors: arrivals.map((s) => s.id),
    names: arrivals.map((s) => s.name),
  });
}

/** Points to display units (0–100). */
export const fromPoints = (value: number): number => value / POINTS;
