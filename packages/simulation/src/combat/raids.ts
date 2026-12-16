import type { ArmsDef, GameData, ResourceId } from '@frontier/game-data';
import { footprintSize, levelDef, type Building } from '../buildings/buildings.js';
import { removeBuilding } from '../buildings/operations.js';
import { calendarAt } from '../calendar.js';
import { takeResource, toMilli } from '../economy/economy.js';
import type { SimState } from '../state.js';
import { bedridden } from '../survivors/health.js';
import { BASE_STEP, NavGrid, timedRoute, type GoalRect } from '../survivors/navigation.js';
import { killSurvivor } from '../survivors/needs.js';
import { positionAt, type Route } from '../survivors/routes.js';
import {
  clampPoints,
  skillHours,
  skillLevel,
  toPoints,
  type Survivor,
} from '../survivors/survivors.js';
import type { SystemContext } from '../systems/system.js';
import type { Assault } from './assaults.js';

/**
 * Where a band is in its raid: on the way to the settlement, breaking through a wall or
 * gate in its way, locked in a fight with its defenders, or running home (beaten, or with
 * what it took).
 */
export type RaidStage = 'approaching' | 'breaching' | 'fighting' | 'fleeing';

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
  /** The wall or gate the band is making for (to break through), or null. */
  breach: number | null;
  /** The building layout its route was planned on: it plans again when that changes. */
  plan: string;
}

export interface CombatState {
  raids: Raid[];
  nextId: number;
  /** Bumped whenever a band appears, moves off on a new route, loses raiders or leaves. */
  revision: number;
  /** Bandit camp id → tick before which it will not raid again. */
  rested: Record<number, number>;
  /** While raiders are about: survivor id → the watchtower they man. */
  posts: Record<number, number>;
  /** Parties out to clear a wolf den or bandit camp. */
  assaults: Assault[];
  /** Points of interest (wolf dens, bandit camps) cleared for good. */
  cleared: Record<number, true>;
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
  posts: {},
  assaults: [],
  cleared: {},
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
export const at = (thing: { x: number; z: number; route: Route | null }, tick: number) => {
  const p = thing.route ? positionAt(thing.route, tick) : { x: thing.x, z: thing.z };
  return { x: p.x / 1000, z: p.z / 1000 };
};

export const distance = (a: { x: number; z: number }, b: { x: number; z: number }) =>
  Math.sqrt((a.x - b.x) ** 2 + (a.z - b.z) ** 2);

/** Middle of a building's footprint, in tiles. */
const middleOf = (b: Building, data: GameData) => {
  const { w, d } = footprintSize(data.buildings[b.type], b.rotation);
  return { x: b.x + w / 2, z: b.z + d / 2 };
};

/** Finished watchtowers, with their level's tower. */
function towers(state: SimState, data: GameData) {
  const out = [];
  for (const b of state.buildings.list) {
    const level = levelDef(data.buildings[b.type], b.level);
    if (level?.tower) out.push({ building: b, tower: level.tower, sight: level.sight ?? 0 });
  }
  return out;
}

/**
 * The ground as raiders see it: walls and gates (even sites) cost as much to cross as
 * walking `wallDetour` tiles round them, and block diagonal steps; `walls` maps each of
 * their tiles to the building. Cached per walking grid.
 */
interface SiegeGrid {
  grid: NavGrid;
  walls: Map<number, number>;
}
const siegeCache = new WeakMap<NavGrid, SiegeGrid>();

function siegeGrid(state: SimState, data: GameData, grid: NavGrid): SiegeGrid {
  const cached = siegeCache.get(grid);
  if (cached) return cached;
  const n = grid.size;
  const cost = grid.cost.slice();
  const solid = new Uint8Array(n * n);
  const walls = new Map<number, number>();
  const price = Math.min(255, data.combat.raids.wallDetour * BASE_STEP);
  for (const b of state.buildings.list) {
    const def = data.buildings[b.type];
    if (!def.barrier) continue;
    const { w, d } = footprintSize(def, b.rotation);
    for (let z = Math.max(0, b.z); z < Math.min(n, b.z + d); z++) {
      for (let x = Math.max(0, b.x); x < Math.min(n, b.x + w); x++) {
        const i = z * n + x;
        cost[i] = price;
        solid[i] = 1;
        walls.set(i, b.id);
      }
    }
  }
  const siege = { grid: new NavGrid(cost, n, grid.layout, solid), walls };
  siegeCache.set(grid, siege);
  return siege;
}

const campOf = (state: SimState): Building | undefined =>
  state.buildings.list.find((b) => b.type === 'camp');

/** The middle of the camp's footprint (5×5), in tiles. */
const centreOf = (camp: Building) => ({ x: camp.x + 2.5, z: camp.z + 2.5 });

/** A survivor's combat skill level (1 and up). */
const combatLevel = (s: Survivor, data: GameData): number =>
  skillLevel(skillHours(s.experience.combat, data), data);

/** What a fighter's skill adds: to the chance of a hit, and as a multiplier on damage. */
function prowess(s: Survivor, data: GameData): { hit: number; damage: number } {
  const { skill } = data.combat.fight;
  const above = combatLevel(s, data) - 1;
  return { hit: skill.hitPerLevel * above, damage: 1 + skill.damagePerLevel * above };
}

/** Whether a survivor is a guard (works at a building where guards drill). */
export function isGuard(state: SimState, data: GameData, s: Survivor): boolean {
  if (s.job === null) return false;
  const job = state.buildings.list.find((b) => b.id === s.job);
  return job !== undefined && data.buildings[job.type].profession === 'guard';
}

/**
 * Arms the stores can hand out to a number of fighters, best first: each arms def is
 * paired with how many fighters it equips.
 */
export function armsFor(
  state: SimState,
  data: GameData,
  fighters: number,
): { arms: ArmsDef; count: number }[] {
  const out: { arms: ArmsDef; count: number }[] = [];
  let left = fighters;
  for (const arms of data.combat.arms) {
    if (left <= 0) break;
    const count = Math.min(
      left,
      Math.floor(state.economy.stock[arms.resource] / toMilli(arms.perFighter)),
    );
    if (count <= 0) continue;
    out.push({ arms, count });
    left -= count;
  }
  return out;
}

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
      s.goal.building === -1 &&
      canFight(s, data) &&
      distance(at(s, state.tick), here) <= range,
  );
}

/** The tile index of a point (tiles), clamped to the map. */
const tileOf = (p: { x: number; z: number }, n: number): number =>
  Math.min(n - 1, Math.max(0, Math.floor(p.z))) * n + Math.min(n - 1, Math.max(0, Math.floor(p.x)));

/**
 * Plans a route for the band towards a rectangle of tiles. Marching on the settlement, it
 * may go through walls and gates: the route then stops at the first one, which the band
 * must break. Running home, it keeps to open ground. Returns whether it found a way.
 */
function walk(
  state: SimState,
  ctx: SystemContext,
  grid: NavGrid,
  raid: Raid,
  goal: GoalRect,
  throughWalls: boolean,
): boolean {
  const { data } = ctx;
  const here = at(raid, state.tick);
  raid.x = Math.round(here.x * 1000);
  raid.z = Math.round(here.z * 1000);
  raid.route = null;
  raid.breach = null;
  raid.plan = grid.layout;
  const siege = throughWalls ? siegeGrid(state, data, grid) : null;
  const ground = siege ? siege.grid : grid;
  const n = grid.size;
  const tx = Math.min(n - 1, Math.max(0, Math.floor(here.x)));
  const tz = Math.min(n - 1, Math.max(0, Math.floor(here.z)));
  const found = ctx.pathfinder.find(ground, tz * n + tx, goal, data.survivors.maxSearchNodes);
  state.combat.revision++;
  if (!found.path) return false;
  let path = found.path;
  if (siege) {
    const wall = path.findIndex((tile) => siege.walls.has(tile));
    if (wall >= 0) {
      raid.breach = siege.walls.get(path[wall] as number) as number;
      path = path.slice(0, Math.max(1, wall));
    }
  }
  const { route, end } = timedRoute(
    { x: raid.x, z: raid.z },
    path,
    null,
    ground,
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
  if (!home || !walk(state, ctx, grid, raid, around(home.x, home.z, 1, grid.size), false)) {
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

/** A fighter takes a blow: wounded, they leave the fight; with no health left, they die. */
function wound(
  state: SimState,
  ctx: SystemContext,
  s: Survivor,
  harm: number,
  cause: 'raiders' | 'wolves',
): void {
  const fight = ctx.data.combat.fight;
  const rng = ctx.rng.get('combat');
  s.health = clampPoints(s.health - toPoints(harm));
  s.harm = cause;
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

/** Who the settlement's fighters face: a band of raiders, or the holders of a lair. */
export interface Foe {
  /** Health left across them all, in points. */
  health: number;
}

/** One of the foe: their health, aim and blows. */
export interface FoeUnit {
  readonly health: number;
  readonly hitChance: number;
  readonly harm: { readonly min: number; readonly max: number };
}

/** Foes still standing. */
export const foesStanding = (foe: Foe, unit: FoeUnit): number =>
  Math.max(0, Math.ceil(foe.health / unit.health));

/**
 * One round of blows between the settlement's fighters and a foe. Fighters take up the
 * best arms the stores hold (a weapon may break, and is then used up), fight better with
 * skill, and learn from it; then every foe still standing strikes at one of them.
 */
export function fightRound(
  state: SimState,
  ctx: SystemContext,
  fighters: Survivor[],
  foe: Foe,
  unit: FoeUnit,
  cause: 'raiders' | 'wolves',
): void {
  const { data } = ctx;
  const { fight } = data.combat;
  const rng = ctx.rng.get('combat');
  const roundTicks = Math.max(
    1,
    Math.round((fight.roundMinutes * 60) / data.timing.gameSecondsPerTick),
  );
  const handed: (ArmsDef | null)[] = [];
  for (const { arms, count } of armsFor(state, data, fighters.length)) {
    for (let i = 0; i < count; i++) handed.push(arms);
  }
  fighters.forEach((s, i) => {
    const arms = handed[i] ?? null;
    const skill = prowess(s, data);
    s.experience.combat += Math.round(roundTicks * fight.practiceFactor);
    if (arms && rng.next() < arms.breakChance) {
      takeResource(state.economy, arms.resource, toMilli(arms.perFighter), 'arms');
    }
    if (rng.next() >= fight.defender.hitChance + skill.hit + (arms?.hit ?? 0)) return;
    const blow = rng.int(fight.defender.damage.min, fight.defender.damage.max + 1);
    const damage = blow * (0.5 + s.health / 200_000) * skill.damage * (1 + (arms?.damage ?? 0));
    foe.health = Math.max(0, foe.health - Math.round(damage));
  });
  const left = [...fighters];
  const striking = foesStanding(foe, unit);
  for (let i = 0; i < striking && left.length > 0; i++) {
    if (rng.next() >= unit.hitChance) continue;
    const target = left[rng.int(0, left.length)] as Survivor;
    wound(state, ctx, target, rng.int(unit.harm.min, unit.harm.max + 1), cause);
    if (!canFight(target, data) || !state.survivors.list.includes(target)) {
      left.splice(left.indexOf(target), 1);
    }
  }
}

/** One round of blows between a band and the defenders facing it. */
function round(state: SimState, ctx: SystemContext, raid: Raid, defenders: Survivor[]): void {
  fightRound(state, ctx, defenders, raid, ctx.data.combat.raids.raider, 'raiders');
  state.combat.revision++;
}

/** Whether a band has lost enough raiders to break and run. */
const broken = (raid: Raid, data: GameData): boolean =>
  raid.size - standing(raid, data) >= Math.ceil(raid.size * data.combat.raids.breakShare);

/** A round of the band hacking at the wall or gate in its way; true once it is down. */
function bash(state: SimState, ctx: SystemContext, raid: Raid, wall: Building): boolean {
  const { data } = ctx;
  const rng = ctx.rng.get('combat');
  const { wallDamage } = data.combat.raids.raider;
  const armour = levelDef(data.buildings[wall.type], wall.level)?.armour ?? 0;
  let damage = 0;
  for (let i = 0; i < standing(raid, data); i++) {
    damage += rng.int(wallDamage.min, wallDamage.max + 1);
  }
  wall.health = Math.max(0, wall.health - Math.round(damage * (1 - armour)));
  state.buildings.revision++;
  if (wall.health > 0) return false;
  removeBuilding(state, data, wall);
  ctx.emit({
    type: 'wallBreached',
    tick: state.tick,
    raid: raid.id,
    building: wall.id,
    buildingType: wall.type,
    x: wall.x,
    z: wall.z,
  });
  return true;
}

/** Whether a survivor is up their watchtower, fit to shoot. */
const manning = (s: Survivor, tower: Building, data: GameData): boolean =>
  s.goal?.purpose === 'defend' &&
  s.goal.building === tower.id &&
  !s.route &&
  !s.needsPath &&
  canFight(s, data);

/** A round of shots from every manned watchtower at the nearest band in range. */
function shoot(state: SimState, ctx: SystemContext, roundTicks: number): void {
  const { data } = ctx;
  const rng = ctx.rng.get('combat');
  for (const { building, tower } of towers(state, data)) {
    const from = middleOf(building, data);
    for (const s of state.survivors.list) {
      if (state.combat.posts[s.id] !== building.id || !manning(s, building, data)) continue;
      let target: Raid | null = null;
      let best = Infinity;
      for (const raid of state.combat.raids) {
        if (raid.stage === 'fleeing' || standing(raid, data) === 0) continue;
        const d = distance(at(raid, state.tick), from);
        if (d <= tower.range && d < best) {
          best = d;
          target = raid;
        }
      }
      if (!target) break;
      const skill = prowess(s, data);
      s.experience.combat += Math.round(roundTicks * data.combat.fight.practiceFactor);
      if (rng.next() >= tower.hitChance + skill.hit) continue;
      const hit = rng.int(tower.damage.min, tower.damage.max + 1) * skill.damage;
      target.health = Math.max(0, target.health - Math.round(hit));
      state.combat.revision++;
    }
  }
}

/**
 * While raiders are about, each finished watchtower keeps a crew: those already posted
 * there while still fit, topped up with guards first and then the nearest survivors fit
 * to fight (not away scouting or searching). Posts are dropped once the raiders are gone.
 */
function manTowers(state: SimState, data: GameData): void {
  if (rallyTile(state) === null) {
    if (Object.keys(state.combat.posts).length > 0) state.combat.posts = {};
    return;
  }
  const byId = new Map(state.survivors.list.map((s) => [s.id, s]));
  const away = new Set(state.combat.assaults.flatMap((a) => a.members));
  const able = (s: Survivor) =>
    canFight(s, data) && !s.scout && s.search === null && !away.has(s.id);
  const posts: Record<number, number> = {};
  for (const { building, tower } of towers(state, data)) {
    let crew = 0;
    for (const [id, post] of Object.entries(state.combat.posts)) {
      const s = byId.get(Number(id));
      if (post !== building.id || !s || !able(s) || crew >= tower.crew) continue;
      posts[s.id] = post;
      crew++;
    }
    if (crew >= tower.crew) continue;
    const from = middleOf(building, data);
    const free = state.survivors.list
      .filter((s) => posts[s.id] === undefined && able(s))
      .map((s) => ({ s, guard: isGuard(state, data, s), d: distance(at(s, state.tick), from) }))
      .sort((a, b) => Number(b.guard) - Number(a.guard) || a.d - b.d || a.s.id - b.s.id);
    for (const { s } of free.slice(0, tower.crew - crew)) posts[s.id] = building.id;
  }
  const changed =
    Object.keys(posts).length !== Object.keys(state.combat.posts).length ||
    Object.entries(posts).some(([id, post]) => state.combat.posts[Number(id)] !== post);
  if (changed) state.combat.posts = posts;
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
    if (poi.kind !== 'banditCamp' || state.combat.cleared[poi.id]) continue;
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
      breach: null,
      plan: '',
    };
    state.combat.raids.push(raid);
    state.combat.rested[poi.id] =
      state.tick + (rules.restDays * 24 * 3600) / data.timing.gameSecondsPerTick;
    state.combat.revision++;
  }
}

/**
 * Every tick: bands march on the camp, breaking through walls and gates in their way when
 * the way round is too long; are seen when they come close to the camp or a watchtower
 * (the defenders gather between them and the camp, and crews climb the towers); stop to
 * fight defenders in their way (blows are exchanged, and towers shoot, once a round);
 * break and flee when enough of them fall; loot the stores if they reach the camp
 * unopposed; and give up if the march takes too long. Bands home again vanish.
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
  const roundNow = state.tick % roundTicks === 0;
  const n = grid.size;
  const lookouts = towers(state, data).map((t) => ({
    at: middleOf(t.building, data),
    sight: t.sight,
  }));
  if (roundNow) shoot(state, ctx, roundTicks);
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
    if (broken(raid, data)) {
      flee(state, ctx, grid, raid, 'repelled');
      continue;
    }
    const centre = centreOf(camp);
    const here = at(raid, state.tick);
    const away = distance(here, centre);
    const seen = away <= rules.alarmRange || lookouts.some((l) => distance(here, l.at) <= l.sight);
    if (raid.rally === null && seen) {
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
        const atWall = raid.breach !== null && !raid.route;
        raid.stage = 'fighting';
        halt(state, raid);
        // Everyone closes in on the band where it stands (unless a wall is between them).
        if (!atWall) {
          raid.breach = null;
          raid.rally = tileOf(at(raid, state.tick), n);
        }
      }
      if (roundNow) {
        round(state, ctx, raid, defenders);
        if (broken(raid, data)) flee(state, ctx, grid, raid, 'repelled');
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
    // Plan again when walls go up or come down, or the wall it was making for is gone.
    const wall =
      raid.breach !== null ? state.buildings.list.find((b) => b.id === raid.breach) : undefined;
    if ((raid.breach !== null && !wall) || raid.plan !== grid.layout) {
      if (raid.stage === 'breaching') raid.stage = 'approaching';
      raid.breach = null;
      if (raid.route) halt(state, raid);
    }
    if (wall && !raid.route) {
      if (raid.stage !== 'breaching') {
        raid.stage = 'breaching';
        state.combat.revision++;
      }
      if (roundNow && bash(state, ctx, raid, wall)) {
        raid.stage = 'approaching';
        raid.breach = null;
        state.combat.revision++;
      }
      continue;
    }
    if (!raid.route) {
      const target = around(centre.x, centre.z, 1, n);
      if (!walk(state, ctx, grid, raid, target, true)) flee(state, ctx, grid, raid, 'gaveUp');
    }
  }
  manTowers(state, data);
}
