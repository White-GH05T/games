import type { Command, CommandEnvelope, RejectionCode } from '@frontier/shared';
import { err, ok, type Result } from '@frontier/shared';
import type { SimState } from './state.js';

export interface Rejection {
  readonly code: RejectionCode;
  readonly reason: string;
}

type Handler<C extends Command> = (state: SimState, command: C) => Result<void, Rejection>;
type HandlerMap = { [K in Command['type']]: Handler<Extract<Command, { type: K }>> };

const notApplicable = (reason: string) => err<Rejection>({ code: 'notApplicable', reason });

/**
 * Game-rule validation and application for every command type. Schema validation has
 * already happened at the transport boundary; these handlers check the rules.
 */
const handlers: HandlerMap = {
  pause(state) {
    if (state.paused) return notApplicable('The game is already paused.');
    state.paused = true;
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
};

export function applyCommand(state: SimState, envelope: CommandEnvelope): Result<void, Rejection> {
  const handler = handlers[envelope.command.type] as Handler<Command>;
  return handler(state, envelope.command);
}
