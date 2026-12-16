import { STORAGE_KIND_IDS, type CropId, type GameData, type ResourceId } from '@frontier/game-data';
import { calendarAt } from '../calendar.js';
import { isExplored } from '../exploration/fog.js';
import { territoryOf } from '../exploration/territory.js';
import { addResource, takeResource, toMilli, type EconomyState } from '../economy/economy.js';
import type { SimState } from '../state.js';
import type { World } from '../world/world.js';
import {
  buildOccupancy,
  footprintSize,
  levelCost,
  levelDef,
  type Building,
  type Rotation,
} from './buildings.js';
import {
  bestSite,
  checkPlacement,
  remainingIn,
  type PlacementContext,
  type PlacementResult,
} from './placement.js';

/** Milli-units left in a node: untouched nodes still hold their generated amount. */
export function nodeRemaining(state: SimState, world: World, nodeId: number): number {
  return remainingIn(world, state.nodes, nodeId);
}

export function placementContext(state: SimState, world: World, data: GameData): PlacementContext {
  const territory = territoryOf(world, data, state.buildings.list).mask;
  return {
    world,
    data,
    age: state.age,
    occupancy: buildOccupancy(world.size, state.buildings.list, data),
    nodeRemaining: (id) => nodeRemaining(state, world, id),
    explored: (tile) => isExplored(state.exploration, tile),
    claimed: (tile) => territory[tile] === 1,
  };
}

export const findBuilding = (state: SimState, id: number): Building | undefined =>
  state.buildings.list.find((b) => b.id === id);

const constructionFactor = (state: SimState, data: GameData): number =>
  data.difficulties[state.difficulty].modifiers.constructionCost;

/** The first resource short for a cost, or null if the stockpile covers it. */
export function missingFor(
  economy: EconomyState,
  cost: Partial<Record<ResourceId, number>>,
): ResourceId | null {
  for (const [id, amount] of Object.entries(cost) as [ResourceId, number][]) {
    if (economy.stock[id] < amount) return id;
  }
  return null;
}

function pay(economy: EconomyState, cost: Partial<Record<ResourceId, number>>): void {
  for (const [id, amount] of Object.entries(cost) as [ResourceId, number][]) {
    takeResource(economy, id, amount, 'construction');
  }
}

export type OperationResult = { ok: true; building: Building } | { ok: false; reason: string };

const failure = (reason: string): OperationResult => ({ ok: false, reason });

function shortfall(data: GameData, resource: ResourceId): string {
  return `Not enough ${data.resources[resource].name.toLowerCase()}.`;
}

/** Validates, pays for and lays out a construction site. */
export function placeBuilding(
  state: SimState,
  world: World,
  data: GameData,
  type: string,
  x: number,
  z: number,
  rotation: Rotation,
): OperationResult | (PlacementResult & { ok: false }) {
  const placement = checkPlacement(placementContext(state, world, data), type, x, z, rotation);
  if (!placement.ok) return placement;
  const def = data.buildings[type as Building['type']];
  const cost = levelCost(data, def, 1, constructionFactor(state, data));
  const missing = missingFor(state.economy, cost);
  if (missing) return failure(shortfall(data, missing));
  pay(state.economy, cost);
  const building: Building = {
    id: state.buildings.nextId++,
    type: def.id,
    x,
    z,
    rotation,
    level: 0,
    construction: { targetLevel: 1, progress: 0, paid: cost },
    workers: 0,
    workerTarget: 0,
    builders: 0,
    labour: 0,
    buildLabour: 0,
    unreachable: false,
    health: def.maxHealth,
    invested: {},
    craftProgress: 0,
    farm: null,
    herd: null,
    autoRelocate: def.levels[0]?.production?.type === 'gather',
    relocateBlocked: null,
    status: 'waitingForBuilders',
  };
  state.buildings.list.push(building);
  state.buildings.revision++;
  state.survivors.jobsDirty = true;
  return { ok: true, building };
}

export function upgradeBuilding(state: SimState, data: GameData, id: number): OperationResult {
  const building = findBuilding(state, id);
  if (!building) return failure('That building no longer exists.');
  const def = data.buildings[building.type];
  if (building.construction) return failure(`${def.name} is already under construction.`);
  const next = levelDef(def, building.level + 1);
  if (!next || !def.buildable) return failure(`${def.name} cannot be upgraded further.`);
  const cost = levelCost(data, def, building.level + 1, constructionFactor(state, data));
  const missing = missingFor(state.economy, cost);
  if (missing) return failure(shortfall(data, missing));
  pay(state.economy, cost);
  building.construction = { targetLevel: building.level + 1, progress: 0, paid: cost };
  building.status = 'waitingForBuilders';
  state.buildings.revision++;
  state.survivors.jobsDirty = true;
  return { ok: true, building };
}

/**
 * Removes a building. The cost of an unfinished construction is refunded in full; of
 * everything already built, the `demolitionRefund` share comes back. Refunds need
 * storage room like any other delivery.
 */
export function demolishBuilding(state: SimState, data: GameData, id: number): OperationResult {
  const building = findBuilding(state, id);
  if (!building) return failure('That building no longer exists.');
  const def = data.buildings[building.type];
  if (!def.buildable) return failure(`${def.name} cannot be demolished.`);
  removeBuilding(state, data, building);
  const refund: Partial<Record<ResourceId, number>> = {};
  const add = (id: ResourceId, amount: number) => {
    if (amount > 0) refund[id] = (refund[id] ?? 0) + amount;
  };
  for (const [res, amount] of Object.entries(building.invested) as [ResourceId, number][]) {
    add(res, Math.floor(amount * data.construction.demolitionRefund));
  }
  for (const [res, amount] of Object.entries(building.construction?.paid ?? {}) as [
    ResourceId,
    number,
  ][]) {
    add(res, amount);
  }
  for (const [res, amount] of Object.entries(refund) as [ResourceId, number][]) {
    addResource(state.economy, data, res, amount, 'demolition');
  }
  return { ok: true, building };
}

/**
 * Sets how many of a building's jobs should be filled. Job assignment then hires the
 * best-suited free survivors or lets the newest workers go; when nobody is free, the
 * jobs wait.
 */
export function setWorkers(
  state: SimState,
  data: GameData,
  id: number,
  workers: number,
): OperationResult {
  const building = findBuilding(state, id);
  if (!building) return failure('That building no longer exists.');
  const def = data.buildings[building.type];
  const level = levelDef(def, building.level);
  if (!level) return failure(`${def.name} is not finished yet.`);
  if (level.workers === 0) return failure(`${level.name} has no jobs.`);
  if (workers > level.workers) {
    return failure(`${level.name} has room for ${level.workers} workers.`);
  }
  if (workers === building.workerTarget) {
    return failure(`${level.name} is already set to ${workers} workers.`);
  }
  building.workerTarget = workers;
  state.buildings.revision++;
  state.survivors.jobsDirty = true;
  return { ok: true, building };
}

/**
 * Chooses what a field grows. Takes effect at once on a fallow field or one still being
 * planted (the planting starts over); a crop already growing is finished first.
 */
export function setCrop(
  state: SimState,
  data: GameData,
  id: number,
  crop: CropId,
): OperationResult {
  const building = findBuilding(state, id);
  if (!building) return failure('That building no longer exists.');
  const def = data.buildings[building.type];
  const farm = building.farm;
  if (!farm) return failure(`${def.name} grows no crops.`);
  if (farm.crop === crop)
    return failure(`${def.name} is already growing ${data.crops[crop].name.toLowerCase()}.`);
  if (farm.stage === 'growing' || farm.stage === 'ripe') {
    return failure(`Wait until the ${data.crops[farm.crop].name.toLowerCase()} is harvested.`);
  }
  farm.crop = crop;
  farm.work = 0;
  if (
    farm.stage === 'planting' &&
    !data.crops[crop].plantSeasons.some((s) => s === seasonNow(state, data))
  ) {
    farm.stage = 'fallow';
  }
  state.buildings.revision++;
  return { ok: true, building };
}

const seasonNow = (state: SimState, data: GameData) =>
  data.seasons[calendarAt(state.tick, data).seasonIndex]!.id;

/** Takes a building off the map and releases its workers and storage. */
export function removeBuilding(state: SimState, data: GameData, building: Building): void {
  state.buildings.list = state.buildings.list.filter((b) => b !== building);
  state.buildings.revision++;
  // Job assignment releases its workers, builders and residents on the next tick.
  state.survivors.jobsDirty = true;
  refreshCapacity(state, data);
}

/** Recomputes storage capacity from completed buildings. */
export function refreshCapacity(state: SimState, data: GameData): void {
  const capacity = Object.fromEntries(STORAGE_KIND_IDS.map((k) => [k, 0])) as Record<
    (typeof STORAGE_KIND_IDS)[number],
    number
  >;
  for (const building of state.buildings.list) {
    const level = levelDef(data.buildings[building.type], building.level);
    if (!level) continue;
    for (const kind of STORAGE_KIND_IDS) capacity[kind] += toMilli(level.storage[kind] ?? 0);
  }
  const changed = STORAGE_KIND_IDS.some((k) => capacity[k] !== state.economy.capacity[k]);
  if (changed) {
    state.economy.capacity = capacity;
    state.economy.revision++;
  }
}

/** Survivors the settlement's finished buildings house. */
export function housingCapacity(state: SimState, data: GameData): number {
  let total = 0;
  for (const b of state.buildings.list)
    total += levelDef(data.buildings[b.type], b.level)?.housing ?? 0;
  return total;
}

/** Turns moving to a new site on or off when a gathering building's resources run out. */
export function setAutoRelocate(
  state: SimState,
  data: GameData,
  id: number,
  enabled: boolean,
): OperationResult {
  const building = findBuilding(state, id);
  if (!building) return failure('That building no longer exists.');
  const def = data.buildings[building.type];
  if (def.levels[0]?.production?.type !== 'gather') {
    return failure(`${def.name} does not gather resources.`);
  }
  if (building.autoRelocate === enabled) return failure('Nothing to change.');
  building.autoRelocate = enabled;
  building.relocateBlocked = null;
  state.buildings.revision++;
  return { ok: true, building };
}

/**
 * Moves a gathering building to the best site near the camp: orders a new one there (paid
 * in full, keeping the wanted workers and the auto-move setting) and demolishes the old
 * one for its usual refund. Returns the new building.
 */
export function relocateBuilding(
  state: SimState,
  world: World,
  data: GameData,
  id: number,
): OperationResult {
  const building = findBuilding(state, id);
  if (!building) return failure('That building no longer exists.');
  const def = data.buildings[building.type];
  if (def.levels[0]?.production?.type !== 'gather' || !def.buildable) {
    return failure(`${def.name} cannot be moved.`);
  }
  if (building.construction) return failure(`Wait until the ${def.name.toLowerCase()} is built.`);
  const camp = state.buildings.list.find((b) => b.type === 'camp') ?? building;
  const { w, d } = footprintSize(data.buildings[camp.type], camp.rotation);
  const centre = { x: camp.x + Math.floor(w / 2), z: camp.z + Math.floor(d / 2) };
  const site = bestSite(
    placementContext(state, world, data),
    building.type,
    building.rotation,
    centre,
    data.construction.relocationRadius,
  );
  if (!site) return failure(`No site near the camp has anything left to gather.`);
  const placed = placeBuilding(
    state,
    world,
    data,
    building.type,
    site.x,
    site.z,
    building.rotation,
  );
  if (!placed.ok) return failure(placed.reason);
  placed.building.workerTarget = building.workerTarget;
  placed.building.autoRelocate = building.autoRelocate;
  demolishBuilding(state, data, building.id);
  return placed;
}
