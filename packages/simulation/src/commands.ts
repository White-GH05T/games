import type { CropId, GameData } from '@frontier/game-data';
import type { Command, CommandEnvelope, RejectionCode } from '@frontier/shared';
import { err, ok, type Result } from '@frontier/shared';
import {
  demolishBuilding,
  placeBuilding,
  relocateBuilding,
  setAutoRelocate,
  setCrop,
  setWorkers,
  upgradeBuilding,
  type OperationResult,
} from './buildings/operations.js';
import { calendarAt, nextSunrise } from './calendar.js';
import type { SimState } from './state.js';
import { terrainCosts } from './survivors/navigation.js';
import { inBounds } from './world/world.js';
import type { SimEvent } from './events.js';
import { launchExpedition, turnBack } from './expeditions/expeditions.js';
import { cannotSearch } from './exploration/sites.js';
import { endAssault, launchAssault } from './combat/assaults.js';
import type { World } from './world/world.js';

export interface Rejection {
  readonly code: RejectionCode;
  readonly reason: string;
}

export interface CommandContext {
  readonly data: GameData;
  readonly world: World;
  /** Reports an event (as systems do). */
  emit(event: SimEvent): void;
  /** Records that a survivor left the settlement, for the next delta. */
  survivorRemoved(id: number): void;
}

type Handler<C extends Command> = (
  state: SimState,
  command: C,
  ctx: CommandContext,
) => Result<void, Rejection>;
type HandlerMap = { [K in Command['type']]: Handler<Extract<Command, { type: K }>> };

const notApplicable = (reason: string) => err<Rejection>({ code: 'notApplicable', reason });

const fromOperation = (result: OperationResult | { ok: false; reason: string }) =>
  result.ok ? ok(undefined) : notApplicable(result.reason);

/**
 * Game-rule validation and application for every command type. Schema validation has
 * already happened at the transport boundary; these handlers check the rules.
 */
const handlers: HandlerMap = {
  pause(state) {
    if (state.paused) return notApplicable('The game is already paused.');
    state.paused = true;
    state.skipUntil = null;
    return ok(undefined);
  },
  resume(state) {
    if (!state.paused) return notApplicable('The game is not paused.');
    state.paused = false;
    return ok(undefined);
  },
  setSpeed(state, command) {
    if (state.speed === command.speed) return notApplicable(`Speed is already ${command.speed}×.`);
    state.speed = command.speed;
    return ok(undefined);
  },
  skipNight(state, _command, { data }) {
    if (state.skipUntil !== null) return notApplicable('Already skipping the night.');
    if (calendarAt(state.tick, data).isDaylight) {
      return notApplicable('You can only skip the night after sunset.');
    }
    state.skipUntil = nextSunrise(state.tick, data);
    state.paused = false;
    return ok(undefined);
  },
  setAutoSkipNight(state, command, { data }) {
    if (state.autoSkipNight === command.enabled) {
      return notApplicable(`Auto-skip is already ${command.enabled ? 'on' : 'off'}.`);
    }
    state.autoSkipNight = command.enabled;
    if (!command.enabled) state.skipUntil = null;
    else if (!state.paused && !calendarAt(state.tick, data).isDaylight) {
      state.skipUntil = nextSunrise(state.tick, data);
    }
    return ok(undefined);
  },
  placeBuilding(state, command, { data, world }) {
    return fromOperation(
      placeBuilding(state, world, data, command.building, command.x, command.z, command.rotation),
    );
  },
  upgradeBuilding(state, command, { data }) {
    return fromOperation(upgradeBuilding(state, data, command.id));
  },
  demolishBuilding(state, command, { data }) {
    return fromOperation(demolishBuilding(state, data, command.id));
  },
  setWorkers(state, command, { data }) {
    return fromOperation(setWorkers(state, data, command.id, command.workers));
  },
  setAutoRelocate(state, command, { data }) {
    return fromOperation(setAutoRelocate(state, data, command.id, command.enabled));
  },
  relocateBuilding(state, command, { data, world }) {
    return fromOperation(relocateBuilding(state, world, data, command.id));
  },
  scout(state, command, { data, world }) {
    const s = state.survivors.list.find((v) => v.id === command.survivor);
    if (!s) return notApplicable('That survivor is no longer in the settlement.');
    if (s.patientAt !== null || s.recovering) {
      return notApplicable(`${s.name} is in no state to go scouting.`);
    }
    if (!inBounds(world, command.x, command.z)) {
      return notApplicable('That is off the edge of the map.');
    }
    // The scout walks to the spot or beside it, so somewhere in reach must be passable.
    const terrain = terrainCosts(world, data);
    let passable = false;
    for (let dz = -1; dz <= 1 && !passable; dz++) {
      for (let dx = -1; dx <= 1 && !passable; dx++) {
        const x = command.x + dx;
        const z = command.z + dz;
        if (inBounds(world, x, z) && (terrain[z * world.size + x] as number) > 0) passable = true;
      }
    }
    if (!passable) return notApplicable('No one can walk there: it is open water or sheer rock.');
    s.scout = { x: command.x, z: command.z };
    return ok(undefined);
  },
  recallScout(state, command) {
    const s = state.survivors.list.find((v) => v.id === command.survivor);
    if (!s) return notApplicable('That survivor is no longer in the settlement.');
    if (!s.scout && s.search === null) {
      return notApplicable(`${s.name} is not out scouting or searching.`);
    }
    s.scout = null;
    s.search = null;
    if (s.goal?.purpose === 'scout' || s.goal?.purpose === 'search') s.goal = null;
    return ok(undefined);
  },
  searchSite(state, command, { data, world }) {
    const s = state.survivors.list.find((v) => v.id === command.survivor);
    if (!s) return notApplicable('That survivor is no longer in the settlement.');
    if (s.patientAt !== null || s.recovering || s.condition) {
      return notApplicable(`${s.name} is in no state to go searching.`);
    }
    const problem = cannotSearch(state, world, data, command.poi);
    if (problem) return notApplicable(problem);
    if (s.search === command.poi) return notApplicable(`${s.name} is already searching there.`);
    const poi = world.pois[command.poi] as (typeof world.pois)[number];
    s.search = null;
    s.scout = { x: poi.x, z: poi.z, poi: poi.id };
    if (s.goal?.purpose === 'search') s.goal = null;
    return ok(undefined);
  },
  clearThreat(state, command, { data, world }) {
    const result = launchAssault(state, { data, world }, command.poi, command.fighters);
    return result.ok ? ok(undefined) : notApplicable(result.reason);
  },
  recallAssault(state, command, ctx) {
    const assault = state.combat.assaults.find((a) => a.id === command.assault);
    if (!assault) return notApplicable('That party is no longer out.');
    endAssault(state, ctx, assault, 'recalled');
    return ok(undefined);
  },
  launchExpedition(state, command, ctx) {
    const result = launchExpedition(
      state,
      ctx.data,
      ctx,
      command.destination,
      command.members,
      command.supplyDays,
    );
    return result.ok ? ok(undefined) : notApplicable(result.reason);
  },
  recallExpedition(state, command, { data, emit }) {
    const e = state.expeditions.list.find((v) => v.id === command.expedition);
    if (!e) return notApplicable('That expedition is no longer away.');
    if (e.phase === 'returning') return notApplicable('They are already on their way home.');
    turnBack(state, e, data, 'recalled', emit);
    return ok(undefined);
  },
  setCrop(state, command, { data }) {
    if (!(command.crop in data.crops)) {
      return notApplicable(`Unknown crop "${command.crop}".`);
    }
    return fromOperation(setCrop(state, data, command.id, command.crop as CropId));
  },
};

export function applyCommand(
  state: SimState,
  envelope: CommandEnvelope,
  ctx: CommandContext,
): Result<void, Rejection> {
  const handler = handlers[envelope.command.type] as Handler<Command>;
  return handler(state, envelope.command, ctx);
}
