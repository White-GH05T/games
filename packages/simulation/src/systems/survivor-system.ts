import type { GameData, SeasonDef } from '@frontier/game-data';
import { footprintSize, type Building } from '../buildings/buildings.js';
import { nodeRemaining } from '../buildings/operations.js';
import { calendarAt, type Calendar } from '../calendar.js';
import { activeModifiers, factorFor } from '../economy/modifiers.js';
import type { SimState } from '../state.js';
import { assignPatients, bedridden, dayOfMeals } from '../survivors/health.js';
import { assignHomes, assignJobs, harvestableNodes } from '../survivors/jobs.js';
import { timedRoute, type GoalRect, type NavGrid } from '../survivors/navigation.js';
import { dayOfMourning, hourOfNeeds, serveMeal, welcomeNewcomers } from '../survivors/needs.js';
import { positionAt, type Route } from '../survivors/routes.js';
import type { Goal, Survivor, SurvivorTask } from '../survivors/survivors.js';
import { temperatureAt, weatherKind } from '../weather/weather.js';
import type { System, SystemContext } from './system.js';
import { addSiteLabour, hourOfSearching } from '../exploration/sites.js';
import { canFight, rallyTile } from '../combat/raids.js';
import type { World } from '../world/world.js';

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
      hourOfSearching(state, ctx);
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
    // Raiders in sight: everyone fit to fight gathers to meet them.
    const rally = rallyTile(state);
    // Parties out to clear lairs: member → the lair's tile.
    const lairOf = new Map<number, number>();
    for (const a of state.combat.assaults) {
      const poi = ctx.world.pois[a.poi];
      if (!poi) continue;
      for (const id of a.members) lairOf.set(id, poi.z * ctx.world.size + poi.x);
    }
    for (const s of survivors.list) {
      // Exhaustion, illness or injury ends a scouting trip or a search.
      if (
        (s.scout || s.search !== null) &&
        (s.recovering || s.patientAt !== null || bedridden(s, data))
      ) {
        turnBack(s, s.condition ? 'unwell' : 'exhausted', state.tick, ctx);
      }
      const post = rally !== null ? state.combat.posts[s.id] : undefined;
      const lair = lairOf.get(s.id);
      const wanted = desiredGoal(s, calendar, data, camp, freezing, ctx.world, rally, post, lair);
      if (!sameGoal(wanted, s.goal)) retarget(s, wanted, state.tick, ctx);
      if (s.route && state.tick >= s.route.arrive) {
        const { points } = s.route;
        s.x = points[points.length - 2] as number;
        s.z = points[points.length - 1] as number;
        s.route = null;
        ctx.survivorChanged(s.id);
      }
      if (s.scout && s.goal?.purpose === 'scout' && !s.route && !s.needsPath) {
        scoutArrived(state, s, ctx);
      }
      const task = currentTask(s, calendar, data);
      if (task !== s.task) {
        s.task = task;
        ctx.survivorChanged(s.id);
      }
      if (working && s.goal) addLabour(s, byId.get(s.goal.building), data);
      if (s.task === 'searching') addSiteLabour(state, ctx, s);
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
  world: World,
  rally: number | null = null,
  /** The watchtower the survivor mans while raiders are about. */
  post?: number,
  /** The tile of the lair the survivor's party is out to clear. */
  lair?: number,
): Goal | null {
  const size = world.size;
  const home: Goal | null =
    s.home !== null
      ? { purpose: 'home', building: s.home, node: null }
      : camp
        ? { purpose: 'camp', building: camp.id, node: null }
        : null;
  // Patients stay in the healer's hut, day and night, until they are well.
  if (s.patientAt !== null) return { purpose: 'treatment', building: s.patientAt, node: null };
  // A party out to clear a lair keeps going, day and night, until it is done.
  if (lair !== undefined && canFight(s, data)) {
    return { purpose: 'assault', building: -1, node: null, tile: lair };
  }
  // When raiders come, tower crews climb their towers and everyone else fit to fight at
  // home goes to meet them, day or night.
  if (post !== undefined && canFight(s, data)) {
    return { purpose: 'defend', building: post, node: null };
  }
  if (rally !== null && !s.scout && s.search === null && canFight(s, data)) {
    return { purpose: 'defend', building: -1, node: null, tile: rally };
  }
  // Scouts keep going until they get there, camping wherever night finds them.
  if (s.scout) {
    if (isNight(calendar, data)) return null;
    return { purpose: 'scout', building: -1, node: null, tile: s.scout.z * size + s.scout.x };
  }
  // Searchers work through the daylight and camp on the site at night.
  if (s.search !== null) {
    const poi = world.pois[s.search];
    if (!poi || isNight(calendar, data)) return null;
    return { purpose: 'search', building: -1, node: null, tile: poi.z * size + poi.x };
  }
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
  a === b ||
  (a !== null &&
    b !== null &&
    a.purpose === b.purpose &&
    a.building === b.building &&
    a.tile === b.tile);

/**
 * A scout reached their spot: they look around, then go back to their usual day — or, if
 * they were sent to search a site no one has searched through yet, they start searching.
 */
function scoutArrived(state: SimState, s: Survivor, ctx: SystemContext): void {
  const tick = state.tick;
  const target = s.scout;
  if (!target) return;
  ctx.reveal(target.x + 0.5, target.z + 0.5, ctx.data.exploration.scoutSight);
  s.scout = null;
  s.goal = null;
  if (target.poi !== undefined && !state.discoveries.searched[target.poi]) {
    s.search = target.poi;
    s.goal = {
      purpose: 'search',
      building: -1,
      node: null,
      tile: target.z * ctx.world.size + target.x,
    };
    ctx.survivorChanged(s.id);
    return;
  }
  ctx.emit({ type: 'scoutArrived', tick, survivor: s.id, name: s.name, x: target.x, z: target.z });
  ctx.survivorChanged(s.id);
}

/** A scout gives up and goes back to their usual day. */
function turnBack(
  s: Survivor,
  reason: 'unreachable' | 'exhausted' | 'unwell',
  tick: number,
  ctx: SystemContext,
): void {
  s.scout = null;
  s.search = null;
  if (s.goal?.purpose === 'scout' || s.goal?.purpose === 'search') s.goal = null;
  ctx.emit({ type: 'scoutTurnedBack', tick, survivor: s.id, name: s.name, reason });
  ctx.survivorChanged(s.id);
}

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
  if (s.goal?.purpose === 'defend') return s.route || s.needsPath ? 'walking' : 'defending';
  if (s.goal?.purpose === 'assault') return s.route || s.needsPath ? 'walking' : 'fighting';
  if (s.scout) return isNight(calendar, data) ? 'sleeping' : 'scouting';
  if (s.search !== null) {
    if (isNight(calendar, data)) return 'sleeping';
    return s.route || s.needsPath ? 'walking' : 'searching';
  }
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
    case 'scout':
      return 'scouting';
    case 'search':
      return 'searching';
    case 'defend':
      return 'defending';
    case 'assault':
      return 'fighting';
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
    const n = grid.size;
    const tx = Math.min(n - 1, Math.max(0, Math.floor(s.x / 1000)));
    const tz = Math.min(n - 1, Math.max(0, Math.floor(s.z / 1000)));
    if (
      (goal?.purpose === 'scout' ||
        goal?.purpose === 'search' ||
        goal?.purpose === 'defend' ||
        goal?.purpose === 'assault') &&
      goal.tile !== undefined
    ) {
      const gx = goal.tile % n;
      const gz = (goal.tile - gx) / n;
      const found = ctx.pathfinder.find(
        grid,
        tz * n + tx,
        grow({ x0: gx, z0: gz, x1: gx, z1: gz }, n, 1),
        data.exploration.scoutSearchNodes,
      );
      spent += Math.max(1, found.expanded);
      ctx.survivorChanged(s.id);
      if (!found.path) {
        if (goal.purpose === 'defend' || goal.purpose === 'assault') s.unreachable = goal;
        else turnBack(s, 'unreachable', state.tick, ctx);
        continue;
      }
      const pace = weatherKind(state.weather, data).walkSpeed;
      s.route = makeRoute(s, found.path, null, grid, state.tick, pace, data);
      continue;
    }
    const building = goal ? byId.get(goal.building) : undefined;
    if (!goal || !building) {
      s.goal = null;
      ctx.survivorChanged(s.id);
      continue;
    }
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

/** A survivor's timed route along a tile path, at their walking pace. */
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
  const route = timedRoute(
    { x: s.x, z: s.z },
    path,
    spot,
    grid,
    tick,
    data.survivors.walkTilesPerHour * pace,
    spread(s.id),
    data,
  );
  if (!route.route) {
    s.x = route.end.x;
    s.z = route.end.z;
  }
  return route.route;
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
