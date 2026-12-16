import type { GameData, ResourceId } from '@frontier/game-data';
import type { Building } from '../buildings/buildings.js';
import { calendarAt } from '../calendar.js';
import { takeResource, toMilli } from '../economy/economy.js';
import type { SimState } from '../state.js';
import { bedridden } from '../survivors/health.js';
import { timedRoute, type GoalRect, type NavGrid } from '../survivors/navigation.js';
import { killSurvivor } from '../survivors/needs.js';
import { positionAt, type Route } from '../survivors/routes.js';
import { clampPoints, toPoints, type Survivor } from '../survivors/survivors.js';
import type { SystemContext } from '../systems/system.js';

/**
 * Where a band is in its raid: on the way to the settlement, locked in a fight with its
 * defenders, or running home (beaten, or with what it took).
 */
export type RaidStage = 'approaching' | 'fighting' | 'fleeing';

/** A band of raiders out of their bandit camp. */
export interface Raid {
  readonly id: number;
  /** Point of interest (bandit camp) it came from and returns to. */
  readonly camp: number;
  /** Raiders who set out. */
  readonly size: number;
  /** Health left across the band, in points: a raider falls per `raider.health` lost. */
  health: number;
  /** Position in milli-tiles: where it stands, or where its route began. */
  x: number;
  z: number;
  route: Route | null;
  stage: RaidStage;
  /** Tick the band set out. */
  readonly since: number;
  /** Tile where the defenders gather, once the settlement has seen the band. */
  rally: number | null;
  /** Milli-units carried off. */
  loot: Partial<Record<ResourceId, number>>;
}

export interface CombatState {
  raids: Raid[];
  nextId: number;
  /** Bumped whenever a band appears, moves off on a new route, loses raiders or leaves. */
  revision: number;
  /** Bandit camp id → tick before which it will not raid again. */
  rested: Record<number, number>;
}

/** What clients receive about a band of raiders. */
export interface RaidView {
  readonly id: number;
  /** Raiders still standing. */
  readonly size: number;
  readonly x: number;
  readonly z: number;
  readonly route: Route | null;
  readonly stage: RaidStage;
}

export const createCombatState = (): CombatState => ({
  raids: [],
  nextId: 1,
  revision: 0,
  rested: {},
});

/** Raiders still standing in a band. */
export const standing = (raid: Raid, data: GameData): number =>
  Math.max(0, Math.ceil(raid.health / data.combat.raids.raider.health));

export const raidView = (raid: Raid, data: GameData): RaidView => ({
  id: raid.id,
  size: standing(raid, data),
  x: raid.x,
  z: raid.z,
  route: raid.route,
  stage: raid.stage,
});

/** Where something stands now, in tiles. */
const at = (thing: { x: number; z: number; route: Route | null }, tick: number) => {
  const p = thing.route ? positionAt(thing.route, tick) : { x: thing.x, z: thing.z };
  return { x: p.x / 1000, z: p.z / 1000 };
};

const distance = (a: { x: number; z: number }, b: { x: number; z: number }) =>
  Math.sqrt((a.x - b.x) ** 2 + (a.z - b.z) ** 2);

const campOf = (state: SimState): Building | undefined =>
  state.buildings.list.find((b) => b.type === 'camp');

/** The middle of the camp's footprint (5×5), in tiles. */
const centreOf = (camp: Building) => ({ x: camp.x + 2.5, z: camp.z + 2.5 });

/** Whether a survivor is fit to fight: well enough, not bedridden or in care, not worn out. */
export function canFight(s: Survivor, data: GameData): boolean {
  return (
    s.patientAt === null &&
    !s.recovering &&
    !bedridden(s, data) &&
    s.health >= toPoints(data.combat.fight.minHealth)
  );
}

/**
 * The tile where defenders gather: that of the first band the settlement has seen that is
 * not running away. Null when there is nothing to defend against.
 */
export function rallyTile(state: SimState): number | null {
  for (const raid of state.combat.raids) {
    if (raid.rally !== null && raid.stage !== 'fleeing') return raid.rally;
  }
  return null;
}

/** Survivors out to defend the settlement who are close enough to a point (tiles) to fight. */
function defendersNear(
  state: SimState,
  data: GameData,
  here: { x: number; z: number },
): Survivor[] {
  const range = data.combat.fight.engageRange;
  return state.survivors.list.filter(
    (s) =>
      s.goal?.purpose === 'defend' &&
      canFight(s, data) &&
      distance(at(s, state.tick), here) <= range,
  );
}

/** The tile index of a point (tiles), clamped to the map. */
const tileOf = (p: { x: number; z: number }, n: number): number =>
  Math.min(n - 1, Math.max(0, Math.floor(p.z))) * n + Math.min(n - 1, Math.max(0, Math.floor(p.x)));

/** Plans a route for the band towards a rectangle of tiles. Returns whether it found one. */
function walk(
  state: SimState,
  ctx: SystemContext,
  grid: NavGrid,
  raid: Raid,
  goal: GoalRect,
): boolean {
  const { data } = ctx;
  const here = at(raid, state.tick);
  raid.x = Math.round(here.x * 1000);
  raid.z = Math.round(here.z * 1000);
  raid.route = null;
  const n = grid.size;
  const tx = Math.min(n - 1, Math.max(0, Math.floor(here.x)));
  const tz = Math.min(n - 1, Math.max(0, Math.floor(here.z)));
  const found = ctx.pathfinder.find(grid, tz * n + tx, goal, data.survivors.maxSearchNodes);
  state.combat.revision++;
  if (!found.path) return false;
  const { route, end } = timedRoute(
    { x: raid.x, z: raid.z },
    found.path,
    null,
    grid,
    state.tick,
    data.combat.raids.walkTilesPerHour,
    { dx: 0, dz: 0 },
    data,
  );
  raid.route = route;
  if (!route) {
    raid.x = end.x;
    raid.z = end.z;
  }
  return true;
}

/** Stops the band where it stands. */
function halt(state: SimState, raid: Raid): void {
  const here = at(raid, state.tick);
  raid.x = Math.round(here.x * 1000);
  raid.z = Math.round(here.z * 1000);
  raid.route = null;
  state.combat.revision++;
}

const around = (x: number, z: number, by: number, n: number): GoalRect => ({
  x0: Math.max(0, Math.floor(x) - by),
  z0: Math.max(0, Math.floor(z) - by),
  x1: Math.min(n - 1, Math.floor(x) + by),
  z1: Math.min(n - 1, Math.floor(z) + by),
});

function remove(state: SimState, raid: Raid): void {
  state.combat.raids = state.combat.raids.filter((r) => r !== raid);
  state.combat.revision++;
}

/** The band turns for home with whatever it has; it vanishes if it cannot get there. */
function flee(
  state: SimState,
  ctx: SystemContext,
  grid: NavGrid,
  raid: Raid,
  outcome: 'repelled' | 'looted' | 'gaveUp',
): void {
  raid.stage = 'fleeing';
  state.combat.revision++;
  ctx.emit({
    type: 'raidEnded',
    tick: state.tick,
    raid: raid.id,
    outcome,
    fallen: raid.size - standing(raid, ctx.data),
    goods: { ...raid.loot },
  });
  const home = ctx.world.pois.find((p) => p.id === raid.camp);
  if (standing(raid, ctx.data) === 0) {
    remove(state, raid);
    return;
  }
  if (!home || !walk(state, ctx, grid, raid, around(home.x, home.z, 1, grid.size))) {
    remove(state, raid);
  }
}

/** Raiders take what they can carry from the stores, in the order they prize it. */
function plunder(state: SimState, ctx: SystemContext, raid: Raid): void {
  const rules = ctx.data.combat.raids;
  let room = toMilli(rules.carry * standing(raid, ctx.data));
  for (const id of rules.loot) {
    if (room <= 0) break;
    const take = Math.min(room, state.economy.stock[id]);
    if (take <= 0) continue;
    takeResource(state.economy, id, take, 'raids');
    raid.loot[id] = (raid.loot[id] ?? 0) + take;
    room -= take;
  }
}

/** A defender takes a blow: wounded, they leave the fight; with no health left, they die. */
function wound(state: SimState, ctx: SystemContext, s: Survivor, harm: number): void {
  const fight = ctx.data.combat.fight;
  const rng = ctx.rng.get('combat');
  s.health = clampPoints(s.health - toPoints(harm));
  s.harm = 'raiders';
  ctx.survivorChanged(s.id);
  if (s.health <= 0) {
    killSurvivor(state, ctx, s);
    return;
  }
  if (s.health < toPoints(fight.woundedHealth)) {
    if (!s.condition) {
      const hours = rng.int(
        Math.round(fight.woundDays.min * 24),
        Math.round(fight.woundDays.max * 24) + 1,
      );
      s.condition = { kind: 'injury', left: Math.max(1, hours) * 1000 };
    }
    s.recovering = true;
  }
}

/** One round of blows between a band and the defenders facing it. */
function round(state: SimState, ctx: SystemContext, raid: Raid, defenders: Survivor[]): void {
  const { data } = ctx;
  const { fight } = data.combat;
  const rules = data.combat.raids;
  const rng = ctx.rng.get('combat');
  for (const s of defenders) {
    if (rng.next() >= fight.defender.hitChance) continue;
    const blow = rng.int(fight.defender.damage.min, fight.defender.damage.max + 1);
    raid.health = Math.max(0, raid.health - Math.round(blow * (0.5 + s.health / 200_000)));
  }
  const striking = standing(raid, data);
  for (let i = 0; i < striking && defenders.length > 0; i++) {
    if (rng.next() >= rules.raider.hitChance) continue;
    const target = defenders[rng.int(0, defenders.length)] as Survivor;
    wound(state, ctx, target, rng.int(rules.raider.harm.min, rules.raider.harm.max + 1));
    if (!canFight(target, data) || !state.survivors.list.includes(target)) {
      defenders.splice(defenders.indexOf(target), 1);
    }
  }
  state.combat.revision++;
}

/**
 * On the hour: a rested bandit camp within range of a settlement worth robbing (old
 * enough, with enough people) may send a band, more likely at night. Bands grow with the
 * settlement and the difficulty's threat strength.
 */
export function raidsSetOut(state: SimState, ctx: SystemContext): void {
  const { data, world } = ctx;
  const rules = data.combat.raids;
  const camp = campOf(state);
  if (!camp) return;
  const calendar = calendarAt(state.tick, data);
  const people = state.survivors.list.length;
  if (calendar.day < rules.firstDay || people < rules.minSurvivors) return;
  const centre = centreOf(camp);
  const chance = (rules.chancePerDay / 24) * (calendar.isDaylight ? 1 : rules.nightFactor);
  const threat = data.difficulties[state.difficulty].modifiers.threatStrength;
  const rng = ctx.rng.get('combat');
  for (const poi of world.pois) {
    if (poi.kind !== 'banditCamp') continue;
    const home = { x: poi.x + 0.5, z: poi.z + 0.5 };
    if (distance(home, centre) > rules.range) continue;
    if (state.combat.raids.some((r) => r.camp === poi.id)) continue;
    if ((state.combat.rested[poi.id] ?? 0) > state.tick) continue;
    if (rng.next() >= chance) continue;
    const base = rng.int(rules.size.min, rules.size.max + 1);
    const extra = Math.floor((people - rules.minSurvivors) / rules.survivorsPerExtraRaider);
    const size = Math.max(1, Math.round((base + extra) * threat));
    const raid: Raid = {
      id: state.combat.nextId++,
      camp: poi.id,
      size,
      health: size * rules.raider.health,
      x: poi.x * 1000 + 500,
      z: poi.z * 1000 + 500,
      route: null,
      stage: 'approaching',
      since: state.tick,
      rally: null,
      loot: {},
    };
    state.combat.raids.push(raid);
    state.combat.rested[poi.id] =
      state.tick + (rules.restDays * 24 * 3600) / data.timing.gameSecondsPerTick;
    state.combat.revision++;
  }
}

/**
 * Every tick: bands march on the camp, are seen when they come close (and the defenders
 * gather between them and the camp), stop to fight defenders in their way (blows are
 * exchanged once a round), break and flee when enough of them fall, loot the stores if
 * they reach the camp unopposed, and give up if the march takes too long. Bands home
 * again vanish.
 */
export function raidsAdvance(state: SimState, ctx: SystemContext, grid: NavGrid): void {
  const { data } = ctx;
  const rules = data.combat.raids;
  const camp = campOf(state);
  const ticksPerHour = 3600 / data.timing.gameSecondsPerTick;
  const roundTicks = Math.max(
    1,
    Math.round((data.combat.fight.roundMinutes * 60) / data.timing.gameSecondsPerTick),
  );
  const n = grid.size;
  for (const raid of [...state.combat.raids]) {
    if (raid.route && state.tick >= raid.route.arrive) {
      const { points } = raid.route;
      raid.x = points[points.length - 2] as number;
      raid.z = points[points.length - 1] as number;
      raid.route = null;
    }
    if (raid.stage === 'fleeing') {
      if (!raid.route) remove(state, raid);
      continue;
    }
    if (!camp) {
      flee(state, ctx, grid, raid, 'gaveUp');
      continue;
    }
    const centre = centreOf(camp);
    const here = at(raid, state.tick);
    const away = distance(here, centre);
    if (raid.rally === null && away <= rules.alarmRange) {
      // Seen: the defenders gather between the band and the camp.
      const reach = Math.min(data.combat.fight.rallyDistance, away);
      const rx = Math.floor(centre.x + ((here.x - centre.x) / Math.max(away, 1e-6)) * reach);
      const rz = Math.floor(centre.z + ((here.z - centre.z) / Math.max(away, 1e-6)) * reach);
      raid.rally = Math.min(n - 1, Math.max(0, rz)) * n + Math.min(n - 1, Math.max(0, rx));
      state.combat.revision++;
      ctx.emit({
        type: 'raidersSighted',
        tick: state.tick,
        raid: raid.id,
        size: standing(raid, data),
        x: Math.floor(here.x),
        z: Math.floor(here.z),
      });
    }
    const defenders = defendersNear(state, data, here);
    if (defenders.length > 0) {
      if (raid.stage !== 'fighting') {
        raid.stage = 'fighting';
        halt(state, raid);
        // Everyone closes in on the band where it stands.
        raid.rally = tileOf(at(raid, state.tick), n);
      }
      if (state.tick % roundTicks === 0) {
        round(state, ctx, raid, defenders);
        const fallen = raid.size - standing(raid, data);
        if (fallen >= Math.ceil(raid.size * rules.breakShare)) {
          flee(state, ctx, grid, raid, 'repelled');
        }
      }
      continue;
    }
    if (raid.stage === 'fighting') {
      raid.stage = 'approaching';
      state.combat.revision++;
    }
    if (away <= rules.lootRange) {
      plunder(state, ctx, raid);
      flee(state, ctx, grid, raid, 'looted');
      continue;
    }
    if (state.tick - raid.since > rules.giveUpHours * ticksPerHour) {
      flee(state, ctx, grid, raid, 'gaveUp');
      continue;
    }
    if (!raid.route) {
      const target = around(centre.x, centre.z, 1, n);
      if (!walk(state, ctx, grid, raid, target)) flee(state, ctx, grid, raid, 'gaveUp');
    }
  }
}
