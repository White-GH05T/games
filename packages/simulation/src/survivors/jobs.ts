import type { GameData, ProfessionId } from '@frontier/game-data';
import { footprintSize, levelDef, type Building } from '../buildings/buildings.js';
import { nodeRemaining } from '../buildings/operations.js';
import { nodesInRange } from '../buildings/placement.js';
import type { SimState } from '../state.js';
import type { SystemContext } from '../systems/system.js';
import type { Survivor } from './survivors.js';

/** Gathering nodes a building can still harvest, nearest first. */
export function harvestableNodes(
  state: SimState,
  ctx: SystemContext,
  building: Building,
): number[] {
  const { data, world } = ctx;
  const level = levelDef(data.buildings[building.type], building.level);
  const production = level?.production;
  if (!production || production.type !== 'gather') return [];
  const { w, d } = footprintSize(data.buildings[building.type], building.rotation);
  return nodesInRange(
    world,
    production.nodeKinds,
    production.radius,
    building.x,
    building.z,
    w,
    d,
    (id) => nodeRemaining(state, world, id),
  );
}

/** Job slots a building wants filled now: none while unfinished, unreachable or exhausted. */
function openSlots(state: SimState, ctx: SystemContext, building: Building): number {
  const level = levelDef(ctx.data.buildings[building.type], building.level);
  if (!level?.production || level.workers === 0 || building.unreachable) return 0;
  if (level.production.type === 'gather' && harvestableNodes(state, ctx, building).length === 0) {
    return 0;
  }
  return Math.min(building.workerTarget, level.workers);
}

const professionOf = (building: Building, data: GameData): ProfessionId =>
  data.buildings[building.type].profession ?? 'labourer';

/** Whether a building's output is food or water, which are filled first. */
function vital(building: Building, data: GameData): boolean {
  const production = levelDef(data.buildings[building.type], building.level)?.production;
  if (!production) return false;
  if (production.type === 'collect') return production.resource === 'water';
  if (production.type === 'craft' || production.type === 'husbandry') return false;
  if (production.type === 'care' || production.type === 'drill') return false;
  if (production.type === 'farm') return true;
  return production.nodeKinds.some((k) => {
    const resource = data.nodeKinds[k].resource;
    return resource === 'food' || resource === 'water';
  });
}

/** The candidate with the most practice in a profession's skill (lowest id on ties). */
function best(
  candidates: Survivor[],
  profession: ProfessionId,
  data: GameData,
): Survivor | undefined {
  const skill = data.professions[profession].skill;
  let chosen: Survivor | undefined;
  for (const s of candidates) {
    if (!chosen || s.experience[skill] > chosen.experience[skill]) chosen = s;
  }
  return chosen;
}

/**
 * Fills jobs and construction sites. Assignments are kept while they stay valid, so
 * survivors are not shuffled around: only vacancies are filled, and only excess or invalid
 * places are released. Food and water jobs are filled before others, then jobs in the
 * order buildings were built; whoever has no job builds, best builders first; sites are
 * worked in the order they were ordered. Returns whether anything changed.
 */
export function assignJobs(state: SimState, ctx: SystemContext): boolean {
  const { data } = ctx;
  const survivors = state.survivors.list;
  const byId = new Map(state.buildings.list.map((b) => [b.id, b]));
  const touched = new Set<Survivor>();
  const set = (s: Survivor, job: number | null, site: number | null) => {
    if (s.job === job && s.site === site) return;
    s.job = job;
    s.site = site;
    touched.add(s);
  };

  // Release invalid or excess jobs (the newest arrivals leave first).
  const slots = new Map<number, number>();
  for (const b of state.buildings.list) slots.set(b.id, openSlots(state, ctx, b));
  const employed = new Map<number, Survivor[]>();
  for (const s of survivors) {
    if (s.job === null) continue;
    const list = employed.get(s.job) ?? [];
    list.push(s);
    employed.set(s.job, list);
  }
  for (const [id, list] of employed) {
    const keep = slots.get(id) ?? 0;
    for (const s of list.slice(keep)) set(s, null, s.site);
    employed.set(id, list.slice(0, keep));
  }

  // Fill vacancies, vital buildings first.
  const order = state.buildings.list
    .filter((b) => (slots.get(b.id) ?? 0) > 0)
    .sort((a, b) => Number(vital(b, data)) - Number(vital(a, data)) || a.id - b.id);
  for (const building of order) {
    const staff = employed.get(building.id) ?? [];
    const profession = professionOf(building, data);
    while (staff.length < (slots.get(building.id) ?? 0)) {
      const chosen = best(
        survivors.filter((s) => s.job === null),
        profession,
        data,
      );
      if (!chosen) break;
      set(chosen, building.id, null);
      staff.push(chosen);
    }
    employed.set(building.id, staff);
  }

  // Builders: everyone without a job, up to each site's limit.
  const sites = state.buildings.list.filter((b) => b.construction && !b.unreachable);
  const builders = new Map<number, Survivor[]>();
  for (const s of survivors) {
    if (s.site === null) continue;
    const site = byId.get(s.site);
    const target = site?.construction
      ? levelDef(data.buildings[site.type], site.construction.targetLevel)
      : undefined;
    const crew = builders.get(s.site) ?? [];
    if (
      s.job !== null ||
      !site ||
      !target ||
      site.unreachable ||
      crew.length >= target.maxBuilders
    ) {
      set(s, s.job, null);
      continue;
    }
    crew.push(s);
    builders.set(s.site, crew);
  }
  for (const site of sites) {
    const target = levelDef(data.buildings[site.type], site.construction?.targetLevel ?? 0);
    if (!target) continue;
    const crew = builders.get(site.id) ?? [];
    while (crew.length < target.maxBuilders) {
      const chosen = best(
        survivors.filter((s) => s.job === null && s.site === null),
        'builder',
        data,
      );
      if (!chosen) break;
      set(chosen, null, site.id);
      crew.push(chosen);
    }
    builders.set(site.id, crew);
  }

  // Professions follow the place of work.
  for (const s of survivors) {
    const job = s.job !== null ? byId.get(s.job) : undefined;
    const profession: ProfessionId = job
      ? professionOf(job, data)
      : s.site !== null
        ? 'builder'
        : 'labourer';
    if (profession !== s.profession) {
      s.profession = profession;
      touched.add(s);
    }
  }
  for (const s of touched) ctx.survivorChanged(s.id);
  const changed = touched.size > 0;

  // Mirror counts and statuses onto buildings.
  for (const b of state.buildings.list) {
    const workers = employed.get(b.id)?.length ?? 0;
    const crew = builders.get(b.id)?.length ?? 0;
    let status = b.status;
    if (b.level === 0) status = crew > 0 ? 'constructing' : 'waitingForBuilders';
    else if (b.unreachable && levelDef(data.buildings[b.type], b.level)?.production)
      status = 'unreachable';
    else if (workers === 0 && (status === 'operating' || status === 'unreachable'))
      status = 'noWorkers';
    else if (workers > 0 && (status === 'noWorkers' || status === 'unreachable'))
      status = 'operating';
    if (b.workers !== workers || b.builders !== crew || b.status !== status) {
      b.workers = workers;
      b.builders = crew;
      b.status = status;
      state.buildings.revision++;
    }
  }
  return changed;
}

/** Gives every survivor without a bed one in the first housing with room (camp first). */
export function assignHomes(state: SimState, ctx: SystemContext): void {
  const { data } = ctx;
  const beds = new Map<number, number>();
  for (const b of state.buildings.list) {
    const housing = levelDef(data.buildings[b.type], b.level)?.housing ?? 0;
    if (housing > 0) beds.set(b.id, housing);
  }
  for (const s of state.survivors.list) {
    if (s.home === null) continue;
    const free = beds.get(s.home) ?? 0;
    if (free > 0) beds.set(s.home, free - 1);
    else {
      s.home = null;
      ctx.survivorChanged(s.id);
    }
  }
  for (const s of state.survivors.list) {
    if (s.home !== null) continue;
    for (const [id, free] of beds) {
      if (free === 0) continue;
      s.home = id;
      beds.set(id, free - 1);
      ctx.survivorChanged(s.id);
      break;
    }
  }
}
