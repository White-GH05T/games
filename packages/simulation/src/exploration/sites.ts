import type { FindingDef, GameData, PoiKindId, ResourceId, SiteDef } from '@frontier/game-data';
import { addResource } from '../economy/economy.js';
import type { SimState } from '../state.js';
import type { SystemContext } from '../systems/system.js';
import { updateEfficiency } from '../survivors/needs.js';
import {
  clampPoints,
  skillFactor,
  skillHours,
  skillLevel,
  spawnSurvivor,
  toPoints,
  type Survivor,
} from '../survivors/survivors.js';
import type { PointOfInterest, World } from '../world/world.js';
import { exploredIn } from './fog.js';

/** What a searched site turned up. */
export interface SiteRecord {
  readonly tick: number;
  /** The finding's id in the site's definition. */
  readonly finding: string;
}

export interface SitesState {
  /** Milli-labour put into searching each site not yet searched through. */
  progress: Record<number, number>;
  /** Sites searched through, by point of interest id. */
  searched: Record<number, SiteRecord>;
  /** Bumped when progress or a finding changes, so deltas carry the sites. */
  revision: number;
}

/** What clients receive about a site someone has started on. */
export interface SiteView {
  readonly poi: number;
  /** Share of the search done, in permille. */
  readonly progress: number;
  /** The finding, once searched through. */
  readonly finding: string | null;
}

export const createSitesState = (): SitesState => ({ progress: {}, searched: {}, revision: 0 });

/** The site definition for a point of interest, if it can be searched. */
export const siteFor = (poi: PointOfInterest, data: GameData): SiteDef | undefined =>
  data.sites[poi.kind];

/** Milli-labour needed to search a site through. */
export const labourNeeded = (site: SiteDef, data: GameData): number =>
  Math.round((site.searchHours * 3600 * 1000) / data.timing.gameSecondsPerTick);

export function siteViews(state: SimState, world: World, data: GameData): SiteView[] {
  const ids = new Set([
    ...Object.keys(state.discoveries.progress).map(Number),
    ...Object.keys(state.discoveries.searched).map(Number),
  ]);
  return [...ids]
    .sort((a, b) => a - b)
    .flatMap((id) => {
      const poi = world.pois[id];
      const site = poi && siteFor(poi, data);
      if (!poi || !site) return [];
      const record = state.discoveries.searched[id];
      const done = state.discoveries.progress[id] ?? 0;
      return [
        {
          poi: id,
          progress: record
            ? 1000
            : Math.min(999, Math.floor((done * 1000) / labourNeeded(site, data))),
          finding: record?.finding ?? null,
        },
      ];
    });
}

/** Why a site cannot be searched, or null if it can. */
export function cannotSearch(
  state: SimState,
  world: World,
  data: GameData,
  poiId: number,
): string | null {
  const poi = world.pois[poiId];
  if (!poi) return 'There is nothing there to search.';
  const site = siteFor(poi, data);
  if (!site) return `A ${data.poiKinds[poi.kind].name.toLowerCase()} cannot be searched.`;
  if (!exploredIn(state.exploration.words, poi.z * world.size + poi.x)) {
    return 'No one has found that place yet.';
  }
  if (state.discoveries.searched[poiId]) return 'That place has already been searched.';
  return null;
}

/** A searcher at work: a tick of labour toward the search, and practice in its skill. */
export function addSiteLabour(state: SimState, ctx: SystemContext, s: Survivor): void {
  const poiId = s.search;
  if (poiId === null) return;
  const poi = ctx.world.pois[poiId];
  const site = poi && siteFor(poi, ctx.data);
  if (!poi || !site) {
    s.search = null;
    return;
  }
  const sites = state.discoveries;
  const before = sites.progress[poiId] ?? 0;
  const after = before + s.efficiency;
  sites.progress[poiId] = after;
  s.experience[site.skill] += 1;
  const needed = labourNeeded(site, ctx.data);
  // Progress is reported in whole percent so deltas stay small.
  if (Math.floor((after * 100) / needed) !== Math.floor((before * 100) / needed)) sites.revision++;
  if (after >= needed) completeSite(state, ctx, poi, site);
}

/** On the hour: loose masonry may hurt someone searching. */
export function hourOfSearching(state: SimState, ctx: SystemContext): void {
  const { data } = ctx;
  for (const s of state.survivors.list) {
    if (s.search === null || s.task !== 'searching' || s.condition) continue;
    const poi = ctx.world.pois[s.search];
    const site = poi && siteFor(poi, data);
    if (!site || site.injuryChancePerHour <= 0) continue;
    const rng = ctx.rng.get('discoveries');
    if (rng.next() >= site.injuryChancePerHour) continue;
    const rules = data.health.injuries;
    s.health = clampPoints(s.health - toPoints(rng.int(rules.harm.min, rules.harm.max)));
    s.condition = {
      kind: 'injury',
      left: rng.int(Math.round(rules.days.min * 24), Math.round(rules.days.max * 24) + 1) * 1000,
    };
    s.harm = 'injury';
    ctx.survivorChanged(s.id);
    ctx.emit({ type: 'injured', tick: state.tick, survivor: s.id, name: s.name });
  }
}

function pickFinding(site: SiteDef, roll: number): FindingDef {
  const findings = site.findings.filter((f) => f.weight > 0);
  let left = roll * findings.reduce((sum, f) => sum + f.weight, 0);
  for (const f of findings) {
    left -= f.weight;
    if (left < 0) return f;
  }
  return findings[findings.length - 1] as FindingDef;
}

/** The search is done: the finding is rolled and handed over, and the searchers go home. */
function completeSite(
  state: SimState,
  ctx: SystemContext,
  poi: PointOfInterest,
  site: SiteDef,
): void {
  const { data, world } = ctx;
  const rng = ctx.rng.get('discoveries');
  const searchers = state.survivors.list.filter((s) => s.search === poi.id);
  const finding = pickFinding(site, rng.next());
  const goods: Partial<Record<ResourceId, number>> = {};
  const joined: string[] = [];
  const revealed: number[] = [];

  switch (finding.type) {
    case 'goods': {
      let best = 1;
      for (const s of searchers) {
        best = Math.max(best, skillLevel(skillHours(s.experience[site.skill], data), data));
      }
      const factor = skillFactor(best, data);
      for (const { resource, amount } of finding.goods) {
        const units = Math.floor(rng.int(amount.min, amount.max + 1) * factor);
        if (units <= 0) continue;
        goods[resource] = (goods[resource] ?? 0) + units * 1000;
        addResource(state.economy, data, resource, units * 1000, 'discoveries');
      }
      break;
    }
    case 'survivors': {
      const count = rng.int(finding.count.min, finding.count.max + 1);
      for (let i = 0; i < count; i++) {
        const s = spawnSurvivor(
          state.survivors,
          data,
          rng,
          poi.x * 1000 + rng.int(200, 800),
          poi.z * 1000 + rng.int(200, 800),
        );
        s.hunger = toPoints(rng.int(40, 60));
        s.thirst = toPoints(rng.int(30, 50));
        s.happiness = toPoints(65);
        s.morale = toPoints(60);
        updateEfficiency(s, data);
        joined.push(s.name);
        ctx.survivorChanged(s.id);
      }
      state.survivors.list.sort((a, b) => a.id - b.id);
      state.economy.survivors = state.survivors.list.length;
      break;
    }
    case 'map': {
      const unexplored = world.pois
        .filter(
          (p) => p.id !== poi.id && !exploredIn(state.exploration.words, p.z * world.size + p.x),
        )
        .sort(
          (a, b) =>
            (a.x - poi.x) ** 2 + (a.z - poi.z) ** 2 - ((b.x - poi.x) ** 2 + (b.z - poi.z) ** 2) ||
            a.id - b.id,
        )
        .slice(0, finding.sites);
      for (const p of unexplored) {
        ctx.reveal(p.x + 0.5, p.z + 0.5, finding.radius);
        revealed.push(p.id);
      }
      break;
    }
    case 'nothing':
      break;
  }
  state.economy.revision++;

  const sites = state.discoveries;
  delete sites.progress[poi.id];
  sites.searched[poi.id] = { tick: state.tick, finding: finding.id };
  sites.revision++;
  for (const s of searchers) {
    s.search = null;
    if (s.goal?.purpose === 'search') s.goal = null;
    ctx.survivorChanged(s.id);
  }
  ctx.emit({
    type: 'siteSearched',
    tick: state.tick,
    poi: poi.id,
    kind: poi.kind as PoiKindId,
    finding: finding.id,
    names: searchers.map((s) => s.name),
    goods,
    joined,
    revealed,
  });
}
