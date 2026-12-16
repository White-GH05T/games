import type { CropId, GameData, SeasonDef } from '@frontier/game-data';
import type { Calendar } from '../calendar.js';
import { addResource, freeSpaceFor, takeResource, toMilli } from '../economy/economy.js';
import type { SimState } from '../state.js';
import type { SystemContext } from '../systems/system.js';
import { temperatureAt, weatherKind } from '../weather/weather.js';
import type { World } from '../world/world.js';
import { footprintSize, levelDef, scaleAmounts, type Building } from './buildings.js';
import { averageFertility, waterWithin } from './placement.js';

/** Growth is counted in millionths of a full crop. */
export const FULL_GROWTH = 1_000_000;

export type FarmStage = 'fallow' | 'planting' | 'growing' | 'ripe';

/** A crop field's state. */
export interface FarmState {
  /** The crop the farmers plant next (and the one in the ground, unless fallow). */
  crop: CropId;
  stage: FarmStage;
  /** Milli worker-hours of planting or harvesting done in this stage. */
  work: number;
  /** Millionths of a full crop grown. */
  growth: number;
  /** Milli-units the ripe crop will still yield. */
  yieldLeft: number;
  /** Mean soil fertility (0–100), fixed when the field is laid out. */
  fertility: number;
  /** A river or lake is within the level's irrigation radius. */
  irrigated: boolean;
}

/** A pen's flock. */
export interface HerdState {
  animals: number;
  /** Milli worker-hours of care given today. */
  care: number;
  /** The herd went short of food at the last feeding. */
  hungry: boolean;
  /** Share of the care the herd needed yesterday that it got, in permille. */
  cared: number;
}

export interface FarmView {
  readonly crop: CropId;
  readonly stage: FarmStage;
  /** Permille of the current stage done (planting, growing or harvesting). */
  readonly progress: number;
  /** Whole units the ripe crop still holds (0 until ripe). */
  readonly yieldLeft: number;
  readonly fertility: number;
  readonly irrigated: boolean;
}

export interface HerdView {
  readonly animals: number;
  readonly hungry: boolean;
  readonly cared: number;
}

const tiles = (building: Building, data: GameData): number => {
  const { w, d } = footprintSize(data.buildings[building.type], building.rotation);
  return w * d;
};

/** Milli worker-hours a stage needs. */
export function stageWork(building: Building, farm: FarmState, data: GameData): number {
  const crop = data.crops[farm.crop];
  const n = tiles(building, data);
  if (farm.stage === 'planting') return toMilli(crop.plantHoursPerTile * n);
  if (farm.stage === 'ripe') return toMilli(crop.harvestHoursPerTile * n);
  return 0;
}

export function farmView(building: Building, farm: FarmState, data: GameData): FarmView {
  let progress = 0;
  if (farm.stage === 'growing') progress = Math.floor(farm.growth / 1000);
  else if (farm.stage !== 'fallow') {
    const needed = stageWork(building, farm, data);
    progress = needed > 0 ? Math.min(1000, Math.floor((farm.work * 1000) / needed)) : 0;
  }
  return {
    crop: farm.crop,
    stage: farm.stage,
    progress,
    yieldLeft: Math.floor(farm.yieldLeft / 1000),
    fertility: Math.round(farm.fertility),
    irrigated: farm.irrigated,
  };
}

export const herdView = (herd: HerdState): HerdView => ({
  animals: herd.animals,
  hungry: herd.hungry,
  cared: herd.cared,
});

/** Lays out a newly finished field (soil and water are measured once). */
export function createFarm(world: World, data: GameData, building: Building): FarmState {
  const def = data.buildings[building.type];
  const production = levelDef(def, Math.max(1, building.level))?.production;
  const { w, d } = footprintSize(def, building.rotation);
  const radius = production?.type === 'farm' ? production.irrigationRadius : 0;
  return {
    crop: 'wheat',
    stage: 'fallow',
    work: 0,
    growth: 0,
    yieldLeft: 0,
    fertility: averageFertility(world, building.x, building.z, w, d),
    irrigated: radius > 0 && waterWithin({ world, data }, building.x, building.z, w, d, radius),
  };
}

/** Re-measures irrigation after an upgrade widens its reach. */
export function refreshIrrigation(world: World, data: GameData, building: Building): void {
  const farm = building.farm;
  const production = levelDef(data.buildings[building.type], building.level)?.production;
  if (!farm || production?.type !== 'farm') return;
  const { w, d } = footprintSize(data.buildings[building.type], building.rotation);
  farm.irrigated = waterWithin(
    { world, data },
    building.x,
    building.z,
    w,
    d,
    production.irrigationRadius,
  );
}

export const createHerd = (animals: number): HerdState => ({
  animals,
  care: 0,
  hungry: false,
  cared: 1000,
});

/** Yield multiplier from soil fertility, linear from the poorest farmable soil to 100. */
export function fertilityYield(fertility: number, data: GameData): number {
  const { minFertility, yieldAtMinFertility: low, yieldAtMaxFertility: high } = data.farming;
  const t = Math.min(1, Math.max(0, (fertility - minFertility) / (100 - minFertility)));
  return low + (high - low) * t;
}

/** Growth per hour (millionths) of an untended crop in the current season and weather. */
export function hourlyGrowth(
  building: Building,
  farm: FarmState,
  state: SimState,
  season: SeasonDef,
  data: GameData,
): number {
  const production = levelDef(data.buildings[building.type], building.level)?.production;
  const irrigation = farm.irrigated && production?.type === 'farm' ? production.irrigatedGrowth : 1;
  const rate =
    (season.cropGrowth * weatherKind(state.weather, data).cropGrowth * irrigation) /
    (data.crops[farm.crop].growDays * 24);
  return Math.round(rate * FULL_GROWTH);
}

/**
 * The hour's growing for every field, day and night: crops grow, ripen and die of frost;
 * fallow fields start planting when the season allows.
 */
export function farmHour(
  state: SimState,
  ctx: SystemContext,
  calendar: Calendar,
  /** Output multiplier for a building (difficulty and condition). */
  outputFactor: (building: Building) => number,
): void {
  const { data } = ctx;
  const season = data.seasons[calendar.seasonIndex] as SeasonDef;
  const temperature = temperatureAt(state.tick, state.weather.kind, data);
  for (const building of state.buildings.list) {
    const farm = building.farm;
    if (!farm || building.level === 0) continue;
    const crop = data.crops[farm.crop];
    const before = `${farm.stage}:${farm.growth}`;
    if ((farm.stage === 'growing' || farm.stage === 'ripe') && temperature < crop.frostKillC) {
      ctx.emit({
        type: 'cropFailed',
        tick: state.tick,
        building: building.id,
        crop: farm.crop,
      });
      clearField(farm);
    } else if (farm.stage === 'fallow' && crop.plantSeasons.includes(season.id)) {
      farm.stage = 'planting';
      farm.work = 0;
    } else if (farm.stage === 'growing') {
      farm.growth = Math.min(
        FULL_GROWTH,
        farm.growth + hourlyGrowth(building, farm, state, season, data),
      );
      if (farm.growth >= FULL_GROWTH) ripen(building, farm, outputFactor(building), data);
    }
    if (`${farm.stage}:${farm.growth}` !== before) {
      state.buildings.revision++;
      if (farm.stage === 'fallow') building.status = 'fallow';
      else if (farm.stage === 'growing') building.status = 'growing';
    }
  }
}

function clearField(farm: FarmState): void {
  farm.stage = 'fallow';
  farm.work = 0;
  farm.growth = 0;
  farm.yieldLeft = 0;
}

function ripen(
  building: Building,
  farm: FarmState,
  productionFactor: number,
  data: GameData,
): void {
  const crop = data.crops[farm.crop];
  farm.stage = 'ripe';
  farm.work = 0;
  farm.yieldLeft = toMilli(
    crop.yieldPerTile *
      tiles(building, data) *
      fertilityYield(farm.fertility, data) *
      productionFactor,
  );
}

/** Ripe crops left in the field lose a share each day. */
export function farmDay(state: SimState, data: GameData): void {
  for (const building of state.buildings.list) {
    const farm = building.farm;
    if (farm?.stage !== 'ripe') continue;
    farm.yieldLeft = Math.floor(farm.yieldLeft * (1 - data.farming.ripeLossPerDay));
    state.buildings.revision++;
  }
}

/**
 * An hour of the farmers' labour (milli worker-hours): planting, tending a growing crop
 * (extra growth), or harvesting into the granary. Returns the field's status.
 */
export function farmWork(
  state: SimState,
  ctx: SystemContext,
  building: Building,
  farm: FarmState,
  labour: number,
  calendar: Calendar,
  /** Output multiplier (difficulty and condition). */
  factor: number,
): Building['status'] {
  const { data } = ctx;
  const crop = data.crops[farm.crop];
  const level = levelDef(data.buildings[building.type], building.level);
  const production = level?.production;
  switch (farm.stage) {
    case 'fallow':
      return 'fallow';
    case 'planting': {
      if (labour === 0) return 'noWorkers';
      farm.work += labour;
      state.buildings.revision++;
      if (farm.work >= stageWork(building, farm, data)) {
        farm.stage = 'growing';
        farm.work = 0;
        farm.growth = 0;
        return 'growing';
      }
      return 'operating';
    }
    case 'growing': {
      if (labour > 0 && production?.type === 'farm' && level) {
        // Weeding and watering: a fully staffed day adds `tendedGrowth` of a day's growth.
        const { start, end } = data.construction.workHours;
        const share = Math.min(1, labour / toMilli(Math.max(1, level.workers)));
        const season = data.seasons[calendar.seasonIndex] as SeasonDef;
        const bonus =
          (hourlyGrowth(building, farm, state, season, data) *
            24 *
            production.tendedGrowth *
            share) /
          (end - start);
        farm.growth = Math.min(FULL_GROWTH, farm.growth + Math.round(bonus));
        if (farm.growth >= FULL_GROWTH) ripen(building, farm, factor, data);
        state.buildings.revision++;
      }
      return 'growing';
    }
    case 'ripe': {
      if (labour === 0) return 'noWorkers';
      const room = freeSpaceFor(state.economy, data, crop.resource);
      if (room === 0) return 'storageFull';
      const needed = stageWork(building, farm, data);
      const remainingWork = Math.max(1, needed - farm.work);
      const done = Math.min(labour, remainingWork);
      // Each worker-hour brings in its share of what is left.
      const amount = Math.min(room, Math.round((farm.yieldLeft * done) / remainingWork));
      addResource(state.economy, data, crop.resource, amount, 'production');
      farm.yieldLeft -= amount;
      farm.work += amount > 0 ? done : 0;
      state.buildings.revision++;
      if (farm.work >= needed || farm.yieldLeft <= 0) {
        ctx.emit({
          type: 'harvestCompleted',
          tick: state.tick,
          building: building.id,
          crop: farm.crop,
        });
        clearField(farm);
      }
      return 'operating';
    }
  }
}

/** A pen's status for the hour: empty, hungry, unstaffed or operating. */
export function herdWork(herd: HerdState, labour: number, workers: number): Building['status'] {
  herd.care += labour;
  if (herd.animals === 0) return 'empty';
  if (herd.hungry) return 'missingInputs';
  return workers === 0 && labour === 0 ? 'noWorkers' : 'operating';
}

/**
 * Midnight for every pen: the flock eats (from the feeds in order), gives its daily products
 * in proportion to the care it got, breeds, and anything beyond the pen's capacity is
 * slaughtered. A hungry flock does not breed and loses an animal.
 */
export function herdDay(state: SimState, ctx: SystemContext): void {
  const { data } = ctx;
  const rng = ctx.rng.get('livestock');
  for (const building of state.buildings.list) {
    const herd = building.herd;
    const production = levelDef(data.buildings[building.type], building.level)?.production;
    if (!herd || production?.type !== 'husbandry') continue;
    const needed = toMilli(production.careHoursPerAnimalPerDay * herd.animals);
    const cared = needed > 0 ? Math.min(1, herd.care / needed) : 1;
    herd.cared = Math.round(cared * 1000);
    herd.care = 0;

    // Feeding, in milli-nutrition.
    let hunger = toMilli(production.nutritionPerAnimalPerDay * herd.animals);
    for (const feed of production.feeds) {
      if (hunger <= 0) break;
      const nutrition = data.resources[feed].nutrition ?? 1;
      const taken = takeResource(state.economy, feed, Math.ceil(hunger / nutrition), 'livestock');
      hunger -= taken * nutrition;
    }
    herd.hungry = hunger > 0;

    for (const [id, amount] of Object.entries(scaleAmounts(production.productsPerAnimalPerDay))) {
      const product = Math.round(amount * herd.animals * cared);
      if (product > 0) {
        addResource(state.economy, data, id as keyof typeof data.resources, product, 'production');
      }
    }

    if (herd.hungry) {
      herd.animals = Math.max(0, herd.animals - 1);
    } else {
      let births = 0;
      for (let i = 0; i < herd.animals; i++) {
        if (rng.chance(production.birthsPerAnimalPerDay * cared)) births++;
      }
      herd.animals += births;
    }
    const surplus = Math.max(0, herd.animals - production.capacity);
    if (surplus > 0) {
      herd.animals -= surplus;
      for (const [id, amount] of Object.entries(scaleAmounts(production.slaughter))) {
        addResource(
          state.economy,
          data,
          id as keyof typeof data.resources,
          amount * surplus,
          'production',
        );
      }
    }
    state.buildings.revision++;
  }
}
