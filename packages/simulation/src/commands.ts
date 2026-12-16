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
import type { World } from './world/world.js';

export interface Rejection {
  readonly code: RejectionCode;
  readonly reason: string;
}

export interface CommandContext {
  readonly data: GameData;
  readonly world: World;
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
