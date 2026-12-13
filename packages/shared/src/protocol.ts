import { z } from 'zod';
import type { PlayerId } from './ids.js';
import { err, ok, type Result } from './result.js';

/**
 * Bumped whenever the wire format of commands, snapshots or deltas changes incompatibly.
 * Clients and servers with different protocol versions refuse to talk to each other.
 */
export const PROTOCOL_VERSION = 3;

export const SIM_SPEEDS = [1, 2, 4] as const;
export type SimSpeed = (typeof SIM_SPEEDS)[number];

const SimSpeedSchema = z.union([z.literal(1), z.literal(2), z.literal(4)]);

/**
 * Every player action is a command. Commands carry intent only — never quantities or
 * outcomes the simulation is responsible for computing.
 */
export const CommandSchema = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('pause') }),
  z.strictObject({ type: z.literal('resume') }),
  z.strictObject({ type: z.literal('setSpeed'), speed: SimSpeedSchema }),
]);
export type Command = z.infer<typeof CommandSchema>;
export type CommandType = Command['type'];

/** What a client sends: a command plus a client-side sequence number for acknowledgement. */
export const ClientCommandSchema = z.strictObject({
  seq: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
  command: CommandSchema,
});
export type ClientCommand = z.infer<typeof ClientCommandSchema>;

/** A command after the host has attributed it to a player. */
export interface CommandEnvelope extends ClientCommand {
  readonly playerId: PlayerId;
}

/** Validates untrusted input (from a socket or worker message) into a `ClientCommand`. */
export function parseClientCommand(input: unknown): Result<ClientCommand, string> {
  const parsed = ClientCommandSchema.safeParse(input);
  if (!parsed.success) {
    return err(
      parsed.error.issues.map((i) => `${i.path.join('.') || '<root>'}: ${i.message}`).join('; '),
    );
  }
  return ok(parsed.data);
}

/** Why the simulation refused a command. */
export type RejectionCode =
  | 'invalid' // failed schema validation
  | 'notPermitted' // the player lacks the permission for this command
  | 'notApplicable' // valid, but has no effect in the current state (e.g. pausing while paused)
  | 'rateLimited';
