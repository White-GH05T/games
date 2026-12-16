import type { GameData, PoiKindId, ResourceId, ThreatDef } from '@frontier/game-data';
import { addResource, toMilli } from '../economy/economy.js';
import { exploredIn } from '../exploration/fog.js';
import type { SimState } from '../state.js';
import type { Survivor } from '../survivors/survivors.js';
import type { SystemContext } from '../systems/system.js';
import type { World } from '../world/world.js';
import { at, canFight, distance, fightRound, foesStanding, isGuard, type Foe } from './raids.js';

/** On the way to the lair, or fighting its holders there. */
export type AssaultStage = 'marching' | 'fighting';

/** How a party's attack on a lair ended. */
export type AssaultOutcome = 'cleared' | 'beaten' | 'recalled';

/** A party of fighters sent to clear a wolf den or bandit camp for good. */
export interface Assault extends Foe {
  readonly id: number;
  /** The point of interest (lair) attacked. */
  readonly poi: number;
  /** Survivors still in the party. */
  members: number[];
  /** How many set out. */
  readonly party: number;
  /** Members killed so far. */
  lost: number;
  stage: AssaultStage;
  /** Holders of the lair when the party first reckoned them (0 until then). */
  foes: number;
  readonly since: number;
}

/** What clients receive about a party out to clear a lair. */
export interface AssaultView {
  readonly id: number;
  readonly poi: number;
  readonly members: readonly number[];
  readonly stage: AssaultStage;
  /** Holders of the lair still standing. */
  readonly foes: number;
}

/** Kinds of place a party can clear. */
export type ThreatKind = Extract<PoiKindId, 'wolfDen' | 'banditCamp'>;

const isThreat = (kind: PoiKindId): kind is ThreatKind =>
  kind === 'wolfDen' || kind === 'banditCamp';

export const threatOf = (data: GameData, kind: ThreatKind): ThreatDef => data.combat.assault[kind];

export function assaultView(a: Assault, world: World, data: GameData): AssaultView {
  const poi = world.pois[a.poi];
  const unit = poi && isThreat(poi.kind) ? threatOf(data, poi.kind) : null;
  return {
    id: a.id,
    poi: a.poi,
    members: [...a.members],
    stage: a.stage,
    foes: unit ? foesStanding(a, unit) : 0,
  };
}

/** Why a lair cannot be attacked now, or null if it can. */
export function cannotAttack(state: SimState, world: World, poiId: number): string | null {
  const poi = world.pois[poiId];
  if (!poi || !isThreat(poi.kind)) return 'There is nothing there to attack.';
  if (!exploredIn(state.exploration.words, poi.z * world.size + poi.x)) {
    return 'No one has found that place yet.';
  }
  if (state.combat.cleared[poiId]) return 'That place has already been cleared.';
  if (state.combat.assaults.some((a) => a.poi === poiId)) {
    return 'A party is already on its way there.';
  }
  return null;
}

/**
 * Who would go to clear a lair: survivors fit to fight who are at home (not scouting,
 * searching or in another party), guards first, then the most practised.
 */
export function fightersFor(state: SimState, data: GameData, count: number): Survivor[] {
  const away = new Set(state.combat.assaults.flatMap((a) => a.members));
  return state.survivors.list
    .filter((s) => canFight(s, data) && !s.scout && s.search === null && !away.has(s.id))
    .map((s) => ({ s, guard: isGuard(state, data, s) }))
    .sort(
      (a, b) =>
        Number(b.guard) - Number(a.guard) ||
        b.s.experience.combat - a.s.experience.combat ||
        a.s.id - b.s.id,
    )
    .slice(0, Math.min(count, data.combat.assault.maxParty))
    .map(({ s }) => s);
}

/**
 * Sends a party to clear a lair. Its holders are rolled on the next tick (scaled by the
 * difficulty's threat strength) and wait for the party there.
 */
export function launchAssault(
  state: SimState,
  ctx: { data: GameData; world: World },
  poiId: number,
  count: number,
): { ok: true; assault: Assault } | { ok: false; reason: string } {
  const { data, world } = ctx;
  const problem = cannotAttack(state, world, poiId);
  if (problem) return { ok: false, reason: problem };
  const fighters = fightersFor(state, data, count);
  if (fighters.length === 0) return { ok: false, reason: 'No one is fit to fight.' };
  const assault: Assault = {
    id: state.combat.nextId++,
    poi: poiId,
    members: fighters.map((s) => s.id),
    party: fighters.length,
    lost: 0,
    stage: 'marching',
    foes: 0,
    health: 0,
    since: state.tick,
  };
  state.combat.assaults.push(assault);
  state.combat.revision++;
  return { ok: true, assault };
}

/** Ends a party's attack: it goes home (its members get their usual goals back). */
export function endAssault(
  state: SimState,
  ctx: Pick<SystemContext, 'data' | 'world' | 'emit'>,
  assault: Assault,
  outcome: AssaultOutcome,
  goods: Partial<Record<ResourceId, number>> = {},
): void {
  state.combat.assaults = state.combat.assaults.filter((a) => a !== assault);
  state.combat.revision++;
  const poi = ctx.world.pois[assault.poi];
  ctx.emit({
    type: 'assaultEnded',
    tick: state.tick,
    assault: assault.id,
    poi: assault.poi,
    kind: poi?.kind ?? 'banditCamp',
    outcome,
    fighters: assault.party,
    lost: assault.lost,
    goods,
  });
}

/**
 * Every tick: parties march on their lair; those who reach it fight its holders in
 * rounds. Members too hurt to fight drop out and go home; a party with no one left is
 * beaten. Once enough holders fall the rest scatter, and the lair is cleared for good:
 * no more raids or wolf packs come from it, and what it held is carried home.
 */
export function assaultsAdvance(state: SimState, ctx: SystemContext): void {
  const { data, world } = ctx;
  const { fight, raids } = data.combat;
  const roundTicks = Math.max(
    1,
    Math.round((fight.roundMinutes * 60) / data.timing.gameSecondsPerTick),
  );
  const byId = new Map(state.survivors.list.map((s) => [s.id, s]));
  for (const assault of [...state.combat.assaults]) {
    const poi = world.pois[assault.poi];
    if (!poi || !isThreat(poi.kind)) {
      endAssault(state, ctx, assault, 'recalled');
      continue;
    }
    const unit = threatOf(data, poi.kind);
    if (assault.foes === 0) {
      const rng = ctx.rng.get('combat');
      const threat = data.difficulties[state.difficulty].modifiers.threatStrength;
      const count = rng.int(unit.count.min, unit.count.max + 1);
      assault.foes = Math.max(1, Math.round(count * threat));
      assault.health = assault.foes * unit.health;
      state.combat.revision++;
    }
    const before = assault.members.length;
    assault.members = assault.members.filter((id) => {
      const s = byId.get(id);
      if (!s) {
        assault.lost++;
        return false;
      }
      return canFight(s, data) && s.unreachable?.purpose !== 'assault';
    });
    if (assault.members.length !== before) state.combat.revision++;
    if (assault.members.length === 0) {
      endAssault(state, ctx, assault, 'beaten');
      continue;
    }
    const lair = { x: poi.x + 0.5, z: poi.z + 0.5 };
    const there = assault.members
      .map((id) => byId.get(id) as Survivor)
      .filter(
        (s) =>
          s.goal?.purpose === 'assault' &&
          !s.route &&
          !s.needsPath &&
          distance(at(s, state.tick), lair) <= data.combat.assault.engageRange,
      );
    if (there.length === 0) continue;
    if (assault.stage !== 'fighting') {
      assault.stage = 'fighting';
      state.combat.revision++;
    }
    if (state.tick % roundTicks !== 0) continue;
    fightRound(state, ctx, there, assault, unit, poi.kind === 'wolfDen' ? 'wolves' : 'raiders');
    state.combat.revision++;
    // Count anyone killed in this round now, in case it is the last.
    const alive = new Set(state.survivors.list.map((s) => s.id));
    const survivors = assault.members.filter((id) => alive.has(id));
    assault.lost += assault.members.length - survivors.length;
    assault.members = survivors;
    const fallen = assault.foes - foesStanding(assault, unit);
    if (fallen < Math.ceil(assault.foes * raids.breakShare)) continue;
    // The rest scatter: the lair is cleared for good.
    state.combat.cleared[assault.poi] = true;
    const goods: Partial<Record<ResourceId, number>> = {};
    for (const [id, amount] of Object.entries(unit.spoils) as [ResourceId, number][]) {
      const added = addResource(state.economy, data, id, toMilli(amount), 'spoils');
      if (added > 0) goods[id] = added;
    }
    if (poi.kind === 'wolfDen') {
      const packs = state.wildlife.packs.filter((p) => p.den !== poi.id);
      if (packs.length !== state.wildlife.packs.length) {
        state.wildlife.packs = packs;
        state.wildlife.revision++;
      }
    }
    endAssault(state, ctx, assault, 'cleared', goods);
  }
}
