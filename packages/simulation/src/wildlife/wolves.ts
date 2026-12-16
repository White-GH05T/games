import type { GameData, SeasonDef } from '@frontier/game-data';
import { footprintSize, levelDef, type Building } from '../buildings/buildings.js';
import { calendarAt } from '../calendar.js';
import type { SimState } from '../state.js';
import { timedRoute, type GoalRect, type NavGrid } from '../survivors/navigation.js';
import { inBed, killSurvivor } from '../survivors/needs.js';
import { positionAt, type Route } from '../survivors/routes.js';
import { clampPoints, toPoints, type Survivor } from '../survivors/survivors.js';
import type { SystemContext } from '../systems/system.js';

/** What a pack is after. */
export interface Prey {
  readonly kind: 'survivor' | 'herd';
  /** Survivor or pen id. */
  readonly id: number;
}

/** A wolf pack out of its den. */
export interface Pack {
  readonly id: number;
  /** Point of interest (wolf den) it came from and returns to. */
  readonly den: number;
  readonly size: number;
  /** Position in milli-tiles: where it stands, or where its route began. */
  x: number;
  z: number;
  route: Route | null;
  /** Null once the hunt is over and the pack is heading home. */
  prey: Prey | null;
  /** Tick the pack set out. */
  readonly since: number;
  /** Tick at which the route to moving prey is planned again. */
  replanAt: number;
}

export interface WildlifeState {
  packs: Pack[];
  nextId: number;
  /** Bumped whenever a pack appears, moves off on a new route or goes home. */
  revision: number;
  /** Den id → tick before which its pack will not set out again. */
  rested: Record<number, number>;
}

/** What clients receive about a pack. */
export interface PackView {
  readonly id: number;
  readonly size: number;
  readonly x: number;
  readonly z: number;
  readonly route: Route | null;
  /** Still hunting (rather than heading home). */
  readonly hunting: boolean;
}

export const createWildlifeState = (): WildlifeState => ({
  packs: [],
  nextId: 1,
  revision: 0,
  rested: {},
});

export const packView = (pack: Pack): PackView => ({
  id: pack.id,
  size: pack.size,
  x: pack.x,
  z: pack.z,
  route: pack.route,
  hunting: pack.prey !== null,
});

/** Where something stands now, in tiles. */
const at = (thing: { x: number; z: number; route: Route | null }, tick: number) => {
  const p = thing.route ? positionAt(thing.route, tick) : { x: thing.x, z: thing.z };
  return { x: p.x / 1000, z: p.z / 1000 };
};

function footprint(building: Building, data: GameData): GoalRect {
  const { w, d } = footprintSize(data.buildings[building.type], building.rotation);
  return { x0: building.x, z0: building.z, x1: building.x + w, z1: building.z + d };
}

/** Distance in tiles from a point to a building's footprint (0 inside it). */
function distanceTo(building: Building, data: GameData, x: number, z: number): number {
  const r = footprint(building, data);
  const dx = Math.max(r.x0 - x, 0, x - r.x1);
  const dz = Math.max(r.z0 - z, 0, z - r.z1);
  return Math.sqrt(dx * dx + dz * dz);
}

/** Whether a point (tiles) is within the ward of the camp fire or a watchfire. */
export function warded(state: SimState, data: GameData, x: number, z: number): boolean {
  for (const b of state.buildings.list) {
    const ward = levelDef(data.buildings[b.type], b.level)?.ward;
    if (ward !== undefined && distanceTo(b, data, x, z) <= ward) return true;
  }
  return false;
}

const distance = (a: { x: number; z: number }, b: { x: number; z: number }) =>
  Math.sqrt((a.x - b.x) ** 2 + (a.z - b.z) ** 2);

/** Where prey is now (tiles), or null if it is gone or out of reach of the pack. */
function preyPosition(
  state: SimState,
  data: GameData,
  prey: Prey,
): { x: number; z: number; survivor?: Survivor; pen?: Building } | null {
  if (prey.kind === 'survivor') {
    const s = state.survivors.list.find((o) => o.id === prey.id);
    if (!s || inBed(s)) return null;
    const p = at(s, state.tick);
    return warded(state, data, p.x, p.z) ? null : { ...p, survivor: s };
  }
  const pen = state.buildings.list.find((b) => b.id === prey.id);
  if (!pen?.herd || pen.herd.animals === 0) return null;
  const r = footprint(pen, data);
  const centre = { x: (r.x0 + r.x1) / 2, z: (r.z0 + r.z1) / 2 };
  return warded(state, data, centre.x, centre.z) ? null : { ...centre, pen };
}

/** The nearest prey within a den's hunting grounds: people out in the open, then herds. */
function choosePrey(state: SimState, data: GameData, den: { x: number; z: number }): Prey | null {
  const radius = data.wildlife.wolves.huntRadius;
  let best: { prey: Prey; d: number } | null = null;
  for (const s of state.survivors.list) {
    const p = preyPosition(state, data, { kind: 'survivor', id: s.id });
    if (!p) continue;
    const d = distance(p, den);
    if (d <= radius && (!best || d < best.d)) best = { prey: { kind: 'survivor', id: s.id }, d };
  }
  if (best) return best.prey;
  for (const b of state.buildings.list) {
    const p = preyPosition(state, data, { kind: 'herd', id: b.id });
    if (!p) continue;
    const d = distance(p, den);
    if (d <= radius && (!best || d < best.d)) best = { prey: { kind: 'herd', id: b.id }, d };
  }
  return best?.prey ?? null;
}

/** Plans a route for the pack towards a rectangle of tiles. Returns whether it found one. */
function walk(
  state: SimState,
  ctx: SystemContext,
  grid: NavGrid,
  pack: Pack,
  goal: GoalRect,
): boolean {
  const { data } = ctx;
  const here = at(pack, state.tick);
  pack.x = Math.round(here.x * 1000);
  pack.z = Math.round(here.z * 1000);
  pack.route = null;
  const n = grid.size;
  const tx = Math.min(n - 1, Math.max(0, Math.floor(here.x)));
  const tz = Math.min(n - 1, Math.max(0, Math.floor(here.z)));
  const found = ctx.pathfinder.find(grid, tz * n + tx, goal, data.survivors.maxSearchNodes);
  state.wildlife.revision++;
  if (!found.path) return false;
  const { route, end } = timedRoute(
    { x: pack.x, z: pack.z },
    found.path,
    null,
    grid,
    state.tick,
    data.wildlife.wolves.walkTilesPerHour,
    { dx: 0, dz: 0 },
    data,
  );
  pack.route = route;
  if (!route) {
    pack.x = end.x;
    pack.z = end.z;
  }
  return true;
}

const around = (x: number, z: number, by: number, n: number): GoalRect => ({
  x0: Math.max(0, Math.floor(x) - by),
  z0: Math.max(0, Math.floor(z) - by),
  x1: Math.min(n - 1, Math.floor(x) + by),
  z1: Math.min(n - 1, Math.floor(z) + by),
});

/** Ends the hunt: the pack turns for home, or vanishes if it cannot get there. */
function goHome(state: SimState, ctx: SystemContext, grid: NavGrid, pack: Pack): void {
  pack.prey = null;
  const den = ctx.world.pois.find((p) => p.id === pack.den);
  if (!den || !walk(state, ctx, grid, pack, around(den.x, den.z, 1, grid.size))) {
    remove(state, pack);
  }
}

function remove(state: SimState, pack: Pack): void {
  state.wildlife.packs = state.wildlife.packs.filter((p) => p !== pack);
  state.wildlife.revision++;
}

/** The pack strikes: a survivor is mauled, or animals are taken from a pen. */
function strike(
  state: SimState,
  ctx: SystemContext,
  pack: Pack,
  target: NonNullable<ReturnType<typeof preyPosition>>,
): void {
  const { data } = ctx;
  const rules = data.wildlife.wolves.attack;
  const rng = ctx.rng.get('wildlife');
  const s = target.survivor;
  if (s) {
    s.health = clampPoints(s.health - toPoints(rng.int(rules.harm.min, rules.harm.max)));
    s.harm = 'wolves';
    if (!s.condition) {
      const hours = rng.int(Math.round(rules.days.min * 24), Math.round(rules.days.max * 24));
      s.condition = { kind: 'injury', left: Math.max(1, hours) * 1000 };
    }
    // Mauled survivors make for home at once.
    s.recovering = true;
    ctx.survivorChanged(s.id);
    const killed = s.health <= 0;
    ctx.emit({
      type: 'wolfAttack',
      tick: state.tick,
      prey: 'survivor',
      survivor: s.id,
      name: s.name,
      killed,
      pack: pack.id,
    });
    if (killed) killSurvivor(state, ctx, s);
    return;
  }
  const pen = target.pen;
  if (pen?.herd) {
    const taken = Math.min(pen.herd.animals, rng.int(rules.animals.min, rules.animals.max));
    pen.herd.animals -= taken;
    state.buildings.revision++;
    ctx.emit({
      type: 'wolfAttack',
      tick: state.tick,
      prey: 'herd',
      building: pen.id,
      animals: taken,
      pack: pack.id,
    });
  }
}

/**
 * On the hour: each wolf den near enough to the settlement, whose pack is home and rested,
 * may send it out, more likely at night and in winter. A pack sets out only when there is
 * prey in its hunting grounds: someone out in the open, or a pen, beyond any ward.
 */
export function packsSetOut(state: SimState, ctx: SystemContext): void {
  const { data, world } = ctx;
  const rules = data.wildlife.wolves;
  const calendar = calendarAt(state.tick, data);
  const season = data.seasons[calendar.seasonIndex] as SeasonDef;
  const camp = state.buildings.list.find((b) => b.type === 'camp');
  if (!camp) return;
  const centre = { x: camp.x + 2.5, z: camp.z + 2.5 };
  const chance =
    rules.chancePerHour *
    (rules.seasons[season.id] ?? 1) *
    (calendar.isDaylight ? 1 : rules.nightFactor);
  const rng = ctx.rng.get('wildlife');
  for (const den of world.pois) {
    if (den.kind !== 'wolfDen' || state.combat.cleared[den.id]) continue;
    const home = { x: den.x + 0.5, z: den.z + 0.5 };
    if (distance(home, centre) > rules.denRange) continue;
    if (state.wildlife.packs.some((p) => p.den === den.id)) continue;
    if ((state.wildlife.rested[den.id] ?? 0) > state.tick) continue;
    if (rng.next() >= chance) continue;
    const prey = choosePrey(state, data, home);
    if (!prey) continue;
    const pack: Pack = {
      id: state.wildlife.nextId++,
      den: den.id,
      size: rng.int(rules.packSize.min, rules.packSize.max),
      x: den.x * 1000 + 500,
      z: den.z * 1000 + 500,
      route: null,
      prey,
      since: state.tick,
      replanAt: state.tick,
    };
    state.wildlife.packs.push(pack);
    state.wildlife.rested[den.id] =
      state.tick + (rules.restHours * 3600) / data.timing.gameSecondsPerTick;
    state.wildlife.revision++;
    ctx.emit({
      type: 'wolvesSighted',
      tick: state.tick,
      pack: pack.id,
      size: pack.size,
      prey: prey.kind,
    });
  }
}

/**
 * Every tick: packs follow their prey, re-planning as it moves, strike when close enough,
 * and turn for home after a strike, when the prey is safe (in bed, or within a ward), when
 * they stray into a ward, or when the hunt has gone on too long. Packs home again vanish.
 */
export function packsHunt(state: SimState, ctx: SystemContext, grid: NavGrid): void {
  const { data } = ctx;
  const rules = data.wildlife.wolves;
  const ticksPerHour = 3600 / data.timing.gameSecondsPerTick;
  for (const pack of [...state.wildlife.packs]) {
    if (pack.route && state.tick >= pack.route.arrive) {
      const { points } = pack.route;
      pack.x = points[points.length - 2] as number;
      pack.z = points[points.length - 1] as number;
      pack.route = null;
    }
    if (!pack.prey) {
      if (!pack.route) remove(state, pack);
      continue;
    }
    const here = at(pack, state.tick);
    if (warded(state, data, here.x, here.z)) {
      ctx.emit({ type: 'wolvesDrivenOff', tick: state.tick, pack: pack.id });
      goHome(state, ctx, grid, pack);
      continue;
    }
    const target = preyPosition(state, data, pack.prey);
    if (!target || state.tick - pack.since > rules.giveUpHours * ticksPerHour) {
      goHome(state, ctx, grid, pack);
      continue;
    }
    const pen = target.pen ? footprint(target.pen, data) : null;
    // Pens are struck from their edge, people where they stand.
    const reach = pen
      ? rules.attackRange + Math.max(pen.x1 - pen.x0, pen.z1 - pen.z0) / 2
      : rules.attackRange;
    if (distance(here, target) <= reach) {
      strike(state, ctx, pack, target);
      goHome(state, ctx, grid, pack);
      continue;
    }
    // People move, so the chase is re-planned every few minutes; pens stay put.
    if (!pack.route || (!pen && state.tick >= pack.replanAt)) {
      pack.replanAt = state.tick + Math.max(1, Math.round(ticksPerHour / 6));
      const n = grid.size;
      const goals: GoalRect[] = pen
        ? [
            {
              x0: Math.max(0, pen.x0 - 1),
              z0: Math.max(0, pen.z0 - 1),
              x1: Math.min(n - 1, pen.x1),
              z1: Math.min(n - 1, pen.z1),
            },
          ]
        : // Where the prey stands, or beside it if that tile cannot be walked onto.
          [around(target.x, target.z, 0, n), around(target.x, target.z, 1, n)];
      if (!goals.some((goal) => walk(state, ctx, grid, pack, goal))) {
        goHome(state, ctx, grid, pack);
      }
    }
  }
}
