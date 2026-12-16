import type { GameData, ProductionDef, ResourceId, SeasonDef } from '@frontier/game-data';
import { footprintSize, levelDef, scaleAmounts, type Building } from '../buildings/buildings.js';
import { nodesInRange } from '../buildings/placement.js';
import {
  missingFor,
  nodeRemaining,
  refreshCapacity,
  removeBuilding,
} from '../buildings/operations.js';
import { calendarAt } from '../calendar.js';
import { harvestableNodes } from '../survivors/jobs.js';
import { addResource, freeSpaceFor, takeResource, toMilli } from '../economy/economy.js';
import { activeModifiers, factorFor } from '../economy/modifiers.js';
import type { SimState } from '../state.js';
import { weatherKind } from '../weather/weather.js';
import type { System, SystemContext } from './system.js';

/**
 * Buildings, on the hour. At midnight completed buildings take their maintenance and gain
 * or lose health. Through working hours the labour survivors delivered during the hour
 * that just ended is spent: on construction sites, oldest first, and on production —
 * gathering huts harvest nodes in range until they run out, collectors draw from the
 * surroundings, workshops turn inputs into goods.
 *
 * A working-hour boundary credits the hour that just ended, so with work hours 7–18 the
 * boundaries 08:00 … 18:00 each count one hour of work.
 */
export const buildingSystem: System = {
  name: 'buildings',
  update(state, ctx) {
    const { data } = ctx;
    const calendar = calendarAt(state.tick, data);
    if (calendar.secondOfDay % 3600 !== 0) return;
    const hour = calendar.hour;
    if (hour === 0) maintain(state, ctx);
    const { start, end } = data.construction.workHours;
    if (hour > start && hour <= end) {
      const season = data.seasons[calendar.seasonIndex] as SeasonDef;
      const production = factorFor(
        activeModifiers(state.difficulty, season.id, data),
        'production',
      );
      const ticksPerHour = 3600 / data.timing.gameSecondsPerTick;
      // A building finished this hour spent it under construction, so it starts next hour.
      const finished = build(state, ctx, ticksPerHour);
      for (const building of state.buildings.list) {
        if (!finished.has(building.id)) work(state, ctx, building, production, ticksPerHour);
      }
    }
  },
};

/** Takes the whole milli worker-hours out of a labour pool, keeping the remainder. */
function spend(pool: number, ticksPerHour: number): { hours: number; left: number } {
  const hours = Math.floor(pool / ticksPerHour);
  return { hours, left: pool - hours * ticksPerHour };
}

/** Advances construction sites. Returns the ids of buildings that finished a level. */
function build(state: SimState, ctx: SystemContext, ticksPerHour: number): Set<number> {
  const { data } = ctx;
  const finished = new Set<number>();
  for (const building of state.buildings.list) {
    const construction = building.construction;
    if (!construction) continue;
    const def = data.buildings[building.type];
    const target = levelDef(def, construction.targetLevel);
    if (!target) continue;
    const { hours, left } = spend(building.buildLabour, ticksPerHour);
    building.buildLabour = left;
    if (hours === 0) continue;
    construction.progress += hours;
    state.buildings.revision++;
    if (construction.progress < toMilli(target.buildHours)) continue;

    finished.add(building.id);
    const firstCompletion = building.level === 0;
    const previous = levelDef(def, building.level);
    building.level = construction.targetLevel;
    for (const [id, amount] of Object.entries(construction.paid) as [ResourceId, number][]) {
      building.invested[id] = (building.invested[id] ?? 0) + amount;
    }
    building.construction = null;
    building.buildLabour = 0;
    building.builders = 0;
    if (firstCompletion) building.health = def.maxHealth;
    // New jobs are wanted filled, and an upgrade keeps a fully staffed building full.
    if (firstCompletion || building.workerTarget === (previous?.workers ?? 0)) {
      building.workerTarget = target.workers;
    }
    building.status = target.production
      ? building.workers > 0
        ? 'operating'
        : 'noWorkers'
      : 'passive';
    state.survivors.jobsDirty = true;
    refreshCapacity(state, data);
    ctx.emit({
      type: 'constructionCompleted',
      tick: state.tick,
      building: building.id,
      buildingType: building.type,
      level: building.level,
    });
  }
  return finished;
}

/** Output multiplier from health: full above `fullOutputHealth`, proportional below. */
function healthFactor(building: Building, data: GameData): number {
  const share = building.health / data.buildings[building.type].maxHealth;
  const full = data.construction.fullOutputHealth;
  return full <= 0 || share >= full ? 1 : share / full;
}

function work(
  state: SimState,
  ctx: SystemContext,
  building: Building,
  productionFactor: number,
  ticksPerHour: number,
) {
  const { data } = ctx;
  const level = levelDef(data.buildings[building.type], building.level);
  const production = level?.production;
  if (!level || !production) return;
  const { hours, left } = spend(building.labour, ticksPerHour);
  building.labour = left;
  let status: Building['status'];
  if (building.unreachable) {
    status = 'unreachable';
  } else if (building.workers === 0 && hours === 0) {
    status =
      production.type === 'gather' && harvestableNodes(state, ctx, building).length === 0
        ? 'exhausted'
        : 'noWorkers';
  } else {
    const factor = productionFactor * healthFactor(building, data);
    status = produce(state, ctx, building, production, factor, hours);
  }
  if (status === 'exhausted' && building.status !== 'exhausted') {
    state.survivors.jobsDirty = true;
  }
  if (status !== building.status) {
    building.status = status;
    state.buildings.revision++;
  }
}

function produce(
  state: SimState,
  ctx: SystemContext,
  building: Building,
  production: ProductionDef,
  factor: number,
  /** Milli worker-hours of labour delivered. */
  labour: number,
): Building['status'] {
  const { data, world } = ctx;
  const economy = state.economy;
  switch (production.type) {
    case 'gather': {
      const def = data.buildings[building.type];
      const { w, d } = footprintSize(def, building.rotation);
      const remaining = (id: number) => nodeRemaining(state, world, id);
      const nodes = nodesInRange(
        world,
        production.nodeKinds,
        production.radius,
        building.x,
        building.z,
        w,
        d,
        remaining,
      );
      if (nodes.length === 0) return 'exhausted';
      let wanted = Math.round(production.perWorkerHour * labour * factor);
      let storageFull = false;
      for (const nodeId of nodes) {
        if (wanted <= 0) break;
        const node = world.nodes[nodeId];
        if (!node) continue;
        const resource = data.nodeKinds[node.kind].resource;
        const room = freeSpaceFor(economy, data, resource);
        if (room === 0) {
          storageFull = true;
          continue;
        }
        const left = remaining(nodeId);
        const taken = Math.min(wanted, left, room);
        state.nodes[nodeId] = left - taken;
        ctx.nodeChanged(nodeId);
        addResource(economy, data, resource, taken, 'production');
        wanted -= taken;
        if (left - taken === 0) {
          ctx.emit({ type: 'nodeDepleted', tick: state.tick, node: nodeId, kind: node.kind });
        }
      }
      return storageFull && wanted > 0 ? 'storageFull' : 'operating';
    }
    case 'collect': {
      const room = freeSpaceFor(economy, data, production.resource);
      if (room === 0) return 'storageFull';
      // Rain fills water collectors; frost and drought starve them.
      const weather =
        production.resource === 'water' ? weatherKind(state.weather, data).waterCollection : 1;
      const amount = Math.min(
        room,
        Math.round(production.perWorkerHour * labour * factor * weather),
      );
      addResource(economy, data, production.resource, amount, 'production');
      return 'operating';
    }
    case 'craft': {
      const batch = toMilli(production.workerHours);
      const inputs = scaleAmounts(production.inputs);
      const outputs = scaleAmounts(production.outputs);
      if (missingFor(economy, inputs)) {
        // Labour does not pile up while materials are missing.
        building.craftProgress = Math.min(building.craftProgress, batch);
        return 'missingInputs';
      }
      building.craftProgress += Math.round(labour * factor);
      let status: Building['status'] = 'operating';
      while (building.craftProgress >= batch) {
        if (missingFor(economy, inputs)) {
          status = 'missingInputs';
          building.craftProgress = batch;
          break;
        }
        const full = (Object.entries(outputs) as [ResourceId, number][]).some(
          ([id, amount]) => freeSpaceFor(economy, data, id) < amount,
        );
        if (full) {
          status = 'storageFull';
          building.craftProgress = batch;
          break;
        }
        for (const [id, amount] of Object.entries(inputs) as [ResourceId, number][]) {
          takeResource(economy, id, amount, 'crafting');
        }
        for (const [id, amount] of Object.entries(outputs) as [ResourceId, number][]) {
          addResource(economy, data, id, amount, 'production');
        }
        building.craftProgress -= batch;
      }
      return status;
    }
  }
}

/**
 * Midnight upkeep. A building whose maintenance is covered in full pays it and recovers
 * some health; otherwise it pays nothing and wears down, collapsing at zero health.
 */
function maintain(state: SimState, ctx: SystemContext): void {
  const { data } = ctx;
  const unpaid: number[] = [];
  for (const building of [...state.buildings.list]) {
    const def = data.buildings[building.type];
    const level = levelDef(def, building.level);
    if (!level) continue;
    const upkeep = scaleAmounts(level.maintenancePerDay);
    const before = building.health;
    if (!missingFor(state.economy, upkeep)) {
      for (const [id, amount] of Object.entries(upkeep) as [ResourceId, number][]) {
        takeResource(state.economy, id, amount, 'maintenance');
      }
      building.health = Math.min(
        def.maxHealth,
        building.health + Math.round(def.maxHealth * data.construction.repairPerDay),
      );
    } else {
      unpaid.push(building.id);
      building.health -= Math.max(1, Math.round(def.maxHealth * data.construction.decayPerDay));
    }
    if (building.health !== before) state.buildings.revision++;
    if (building.health <= 0) {
      removeBuilding(state, data, building);
      ctx.emit({
        type: 'buildingCollapsed',
        tick: state.tick,
        building: building.id,
        buildingType: building.type,
      });
    }
  }
  if (unpaid.length > 0)
    ctx.emit({ type: 'maintenanceUnpaid', tick: state.tick, buildings: unpaid });
}
