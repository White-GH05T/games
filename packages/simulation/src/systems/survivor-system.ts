import type { GameData, SeasonDef } from '@frontier/game-data';
import { footprintSize, type Building } from '../buildings/buildings.js';
import { nodeRemaining } from '../buildings/operations.js';
import { calendarAt, type Calendar } from '../calendar.js';
import { activeModifiers, factorFor } from '../economy/modifiers.js';
import type { SimState } from '../state.js';
import { assignPatients, dayOfMeals } from '../survivors/health.js';
import { assignHomes, assignJobs, harvestableNodes } from '../survivors/jobs.js';
import { BASE_STEP, type GoalRect, type NavGrid } from '../survivors/navigation.js';
import { dayOfMourning, hourOfNeeds, serveMeal, welcomeNewcomers } from '../survivors/needs.js';
import { positionAt, type Route } from '../survivors/routes.js';
import type { Goal, Survivor, SurvivorTask } from '../survivors/survivors.js';
import { temperatureAt, weatherKind } from '../weather/weather.js';
import type { System, SystemContext } from './system.js';

/**
 * Survivors, every tick. Each decides where they should be from the time of day and their
 * condition (bed at night, work or the construction site during working hours, home or
 * the camp otherwise, a healer's hut while too ill to work), asks for a path when that
 * changes, and walks. Survivors at their
 * workplace add their labour to it every tick; the building system turns that labour into
 * goods and construction on the hour. On the hour needs advance, meals are served, and
 * newcomers may arrive. Jobs and homes are reassigned whenever something changed.
 *
 * Paths are planned under a per-tick budget of search nodes, in id order, so a morning
 * rush is spread over a few ticks rather than stalling one.
 */
export const survivorSystem: System = {
  name: 'survivors',
  update(state, ctx) {
    const { data } = ctx;
    const calendar = calendarAt(state.tick, data);
    const survivors = state.survivors;
    const grid = ctx.nav();
    if (grid.layout !== survivors.layout) {
      survivors.layout = grid.layout;
      forgetUnreachable(state, ctx);
    }

    if (calendar.secondOfDay % 3600 === 0) {
      const hour = calendar.hour;
      if (hour === 0) {
        dayOfMourning(state, ctx);
        dayOfMeals(state);
        forgetUnreachable(state, ctx);
      }
      hourOfNeeds(state, ctx);
      if (data.economy.needs.mealHours.includes(hour)) {
        const season = data.seasons[calendar.seasonIndex] as SeasonDef;
        const modifiers = activeModifiers(state.difficulty, season.id, data);
        serveMeal(state, ctx, factorFor(modifiers, 'consumption'));
      }
      if (hour === data.survivors.immigration.hour) welcomeNewcomers(state, ctx, calendar.day);
      for (const s of survivors.list) {
        s.unreachable = null;
        // A gatherer whose node ran dry looks for the next one.
        if (s.goal && s.goal.node !== null && nodeRemaining(state, ctx.world, s.goal.node) <= 0) {
          s.goal = null;
        }
      }
      survivors.jobsDirty = true;
    }

    if (survivors.jobsDirty) {
      survivors.jobsDirty = false;
      assignHomes(state, ctx);
      assignJobs(state, ctx);
      assignPatients(state, ctx);
    }

    const byId = new Map(state.buildings.list.map((b) => [b.id, b]));
    const camp = state.buildings.list.find((b) => b.type === 'camp');
    const working = isWorkTime(calendar, data);
    // In bitter cold, anyone without work stays in.
    const freezing =
      temperatureAt(state.tick, state.weather.kind, data) < data.economy.heating.exposureC;
    for (const s of survivors.list) {
      const wanted = desiredGoal(s, calendar, data, camp, freezing);
      if (!sameGoal(wanted, s.goal)) retarget(s, wanted, state.tick, ctx);
      if (s.route && state.tick >= s.route.arrive) {
        const { points } = s.route;
        s.x = points[points.length - 2] as number;
        s.z = points[points.length - 1] as number;
        s.route = null;
        ctx.survivorChanged(s.id);
      }
      const task = currentTask(s, calendar, data);
      if (task !== s.task) {
        s.task = task;
        ctx.survivorChanged(s.id);
      }
      if (working && s.goal) addLabour(s, byId.get(s.goal.building), data);
    }

    planPaths(state, ctx, grid, byId);
  },
};

const isWorkTime = (calendar: Calendar, data: GameData): boolean =>
  calendar.hour >= data.construction.workHours.start &&
  calendar.hour < data.construction.workHours.end;

const isNight = (calendar: Calendar, data: GameData): boolean =>
  calendar.hour >= data.survivors.needs.bedtimeHour ||
  calendar.hour < data.survivors.needs.wakeHour;

function desiredGoal(
  s: Survivor,
  calendar: Calendar,
  data: GameData,
  camp: Building | undefined,
  freezing: boolean,
): Goal | null {
  const home: Goal | null =
    s.home !== null
      ? { purpose: 'home', building: s.home, node: null }
      : camp
        ? { purpose: 'camp', building: camp.id, node: null }
        : null;
  // Patients stay in the healer's hut, day and night, until they are well.
  if (s.patientAt !== null) return { purpose: 'treatment', building: s.patientAt, node: null };
  if (isNight(calendar, data) || s.recovering) return home;
  if (!isWorkTime(calendar, data)) return home;
  if (s.site !== null) return { purpose: 'build', building: s.site, node: null };
  if (s.job !== null) {
    const node = s.goal?.purpose === 'work' && s.goal.building === s.job ? s.goal.node : null;
    return { purpose: 'work', building: s.job, node };
  }
  if (freezing) return home;
  return camp ? { purpose: 'camp', building: camp.id, node: null } : null;
}

const sameGoal = (a: Goal | null, b: Goal | null): boolean =>
  a === b || (a !== null && b !== null && a.purpose === b.purpose && a.building === b.building);

function retarget(s: Survivor, goal: Goal | null, tick: number, ctx: SystemContext): void {
  if (s.route) {
    const at = positionAt(s.route, tick);
    s.x = Math.round(at.x);
    s.z = Math.round(at.z);
    s.route = null;
  }
  s.goal = goal;
  s.needsPath = goal !== null && !sameGoal(goal, s.unreachable);
  ctx.survivorChanged(s.id);
}

function currentTask(s: Survivor, calendar: Calendar, data: GameData): SurvivorTask {
  if (s.route || s.needsPath) return 'walking';
  const goal = s.goal;
  if (!goal || sameGoal(goal, s.unreachable)) return 'idle';
  if (isNight(calendar, data)) return 'sleeping';
  switch (goal.purpose) {
    case 'work':
      return 'working';
    case 'build':
      return 'building';
    case 'camp':
      return isWorkTime(calendar, data) && !s.recovering ? 'idle' : 'resting';
    case 'home':
    case 'treatment':
      return 'resting';
  }
}

/** A survivor at their workplace adds a tick of labour and practice. */
function addLabour(s: Survivor, building: Building | undefined, data: GameData): void {
  if (!building || s.route || s.needsPath) return;
  if (s.task === 'working' && s.job === building.id) {
    building.labour += s.efficiency;
    const profession = data.buildings[building.type].profession ?? 'labourer';
    s.experience[data.professions[profession].skill] += 1;
  } else if (s.task === 'building' && s.site === building.id && building.construction) {
    building.buildLabour += s.efficiency;
    s.experience.construction += 1;
  }
}

/** Footprint rectangle of a building, inclusive. */
function footprintRect(building: Building, data: GameData): GoalRect {
  const { w, d } = footprintSize(data.buildings[building.type], building.rotation);
  return { x0: building.x, z0: building.z, x1: building.x + w - 1, z1: building.z + d - 1 };
}

const grow = (r: GoalRect, n: number, by: number): GoalRect => ({
  x0: Math.max(0, r.x0 - by),
  z0: Math.max(0, r.z0 - by),
  x1: Math.min(n - 1, r.x1 + by),
  z1: Math.min(n - 1, r.z1 + by),
});

/** Small per-survivor offset so people sharing a spot do not stand inside each other. */
const spread = (id: number): { dx: number; dz: number } => ({
  dx: (((id * 7919) % 9) - 4) * 60,
  dz: (((id * 104_729) % 9) - 4) * 60,
});

/**
 * Where a goal's walk may end, and an optional exact spot to finish at. Gatherers head
 * for a node their hut harvests (workers spread over the nearest few); everyone else for
 * the building: beside it, or inside if it is open ground like the camp.
 */
function destination(
  state: SimState,
  ctx: SystemContext,
  s: Survivor,
  building: Building,
  avoidNodes = false,
): { rect: GoalRect; spot: { x: number; z: number } | null; node: number | null } {
  const { data, world } = ctx;
  const n = world.size;
  if (s.goal?.purpose === 'work' && !avoidNodes) {
    // Gatherers work at nodes on land; fishers fish from their hut.
    const terrain = ctx.terrain();
    const nodes = harvestableNodes(state, ctx, building).filter((id) => {
      const node = world.nodes[id];
      return node !== undefined && (terrain[node.z * n + node.x] as number) > 0;
    });
    if (nodes.length > 0) {
      const staff = state.survivors.list.filter((o) => o.job === building.id);
      const index = Math.max(0, staff.indexOf(s));
      const nodeId =
        s.goal.node !== null && nodes.includes(s.goal.node)
          ? s.goal.node
          : (nodes[index % Math.min(nodes.length, 4)] as number);
      const node = world.nodes[nodeId];
      if (node) {
        return {
          rect: grow({ x0: node.x, z0: node.z, x1: node.x, z1: node.z }, n, 1),
          spot: null,
          node: nodeId,
        };
      }
    }
  }
  const rect = footprintRect(building, data);
  if (!data.buildings[building.type].walkable)
    return { rect: grow(rect, n, 1), spot: null, node: null };
  // Open ground: everyone gets their own spot in a ring around the middle (the camp's
  // fire), golden-angle spaced so neighbours by id stand apart.
  const cx = (rect.x0 + rect.x1 + 1) * 500;
  const cz = (rect.z0 + rect.z1 + 1) * 500;
  const half = (Math.min(rect.x1 - rect.x0, rect.z1 - rect.z0) + 1) * 500;
  const angle = s.id * 2.399_963;
  const radius = half * (0.55 + 0.3 * ((s.id * 0.618_034) % 1));
  return {
    rect,
    spot: {
      x: Math.round(cx + Math.cos(angle) * radius),
      z: Math.round(cz + Math.sin(angle) * radius),
    },
    node: null,
  };
}

function planPaths(
  state: SimState,
  ctx: SystemContext,
  grid: NavGrid,
  byId: Map<number, Building>,
): void {
  const { data } = ctx;
  const budget = data.survivors.pathBudgetPerTick;
  let spent = 0;
  for (const s of state.survivors.list) {
    if (!s.needsPath) continue;
    if (spent >= budget) break;
    s.needsPath = false;
    const goal = s.goal;
    const building = goal ? byId.get(goal.building) : undefined;
    if (!goal || !building) {
      s.goal = null;
      ctx.survivorChanged(s.id);
      continue;
    }
    const n = grid.size;
    const tx = Math.min(n - 1, Math.max(0, Math.floor(s.x / 1000)));
    const tz = Math.min(n - 1, Math.max(0, Math.floor(s.z / 1000)));
    const search = (rect: GoalRect) => {
      const found = ctx.pathfinder.find(grid, tz * n + tx, rect, data.survivors.maxSearchNodes);
      spent += Math.max(1, found.expanded);
      return found;
    };
    let target = destination(state, ctx, s, building);
    let result = search(target.rect);
    if (!result.path && target.node !== null) {
      // The node is out of reach: work beside the hut instead.
      target = destination(state, ctx, s, building, true);
      result = search(target.rect);
    }
    if (target.node !== goal.node) s.goal = { ...goal, node: target.node };
    ctx.survivorChanged(s.id);
    if (!result.path) {
      s.unreachable = goal;
      if ((goal.purpose === 'work' || goal.purpose === 'build') && !building.unreachable) {
        building.unreachable = true;
        state.buildings.revision++;
        state.survivors.jobsDirty = true;
      }
      continue;
    }
    const pace = weatherKind(state.weather, data).walkSpeed;
    s.route = makeRoute(s, result.path, target.spot, grid, state.tick, pace, data);
  }
}

/**
 * Turns a tile path into a timed route: through tile centres (straight runs over equal
 * ground merged), ending at the survivor's own spot. Each step takes longer on rough
 * ground, in proportion to the tile's walking cost, and longer in snow or fog.
 */
function makeRoute(
  s: Survivor,
  path: readonly number[],
  spot: { x: number; z: number } | null,
  grid: NavGrid,
  tick: number,
  /** Weather's multiplier on walking speed, fixed for the whole route. */
  pace: number,
  data: GameData,
): Route | null {
  const n = grid.size;
  const ticksPerHour = 3600 / data.timing.gameSecondsPerTick;
  const speed = (data.survivors.walkTilesPerHour * pace * 1000) / ticksPerHour;
  const points = [s.x, s.z];
  const times = [0];
  let lastDir = '';
  let lastCost = -1;
  const add = (x: number, z: number, cost: number, dir: string): void => {
    const px = points[points.length - 2] as number;
    const pz = points[points.length - 1] as number;
    const dist = Math.sqrt((x - px) ** 2 + (z - pz) ** 2);
    const dt = Math.round((dist * Math.max(cost, BASE_STEP) * 1000) / (BASE_STEP * speed));
    const elapsed = (times[times.length - 1] as number) + dt;
    if (dir !== '' && dir === lastDir && cost === lastCost && points.length > 2) {
      points[points.length - 2] = x;
      points[points.length - 1] = z;
      times[times.length - 1] = elapsed;
    } else {
      points.push(x, z);
      times.push(elapsed);
    }
    lastDir = dir;
    lastCost = cost;
  };
  for (let i = 1; i < path.length; i++) {
    const tile = path[i] as number;
    const prev = path[i - 1] as number;
    const x = tile % n;
    const z = (tile - x) / n;
    const dir = `${x - (prev % n)},${z - Math.floor(prev / n)}`;
    add(x * 1000 + 500, z * 1000 + 500, grid.cost[tile] as number, dir);
  }
  const last = path[path.length - 1] as number;
  const lastCostHere = grid.cost[last] as number;
  const end = spot ?? {
    x: (last % n) * 1000 + 500 + spread(s.id).dx,
    z: Math.floor(last / n) * 1000 + 500 + spread(s.id).dz,
  };
  add(end.x, end.z, lastCostHere, '');
  const total = times[times.length - 1] as number;
  if (total === 0) {
    s.x = end.x;
    s.z = end.z;
    return null;
  }
  return { start: tick, points, times, arrive: tick + Math.ceil(total / 1000) };
}

/** Clears every unreachable mark so paths are tried again (after the layout changed). */
function forgetUnreachable(state: SimState, ctx: SystemContext): void {
  for (const b of state.buildings.list) {
    if (b.unreachable) {
      b.unreachable = false;
      state.buildings.revision++;
    }
  }
  for (const s of state.survivors.list) {
    if (s.unreachable) {
      s.unreachable = null;
      ctx.survivorChanged(s.id);
    }
  }
  state.survivors.jobsDirty = true;
}
