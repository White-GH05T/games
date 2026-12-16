import { z } from 'zod';
import type { PlayerId } from './ids.js';
import { err, ok, type Result } from './result.js';

/**
 * Bumped whenever the wire format of commands, snapshots or deltas changes incompatibly.
 * Clients and servers with different protocol versions refuse to talk to each other.
 */
export const PROTOCOL_VERSION = 20;

export const SIM_SPEEDS = [1, 2, 4] as const;
export type SimSpeed = (typeof SIM_SPEEDS)[number];

const SimSpeedSchema = z.union([z.literal(1), z.literal(2), z.literal(4)]);
const TileCoordSchema = z.number().int().min(0).max(4095);
const EntityIdSchema = z
  .number()
  .int()
  .positive()
  .max(2 ** 31 - 1);

/**
 * Every player action is a command. Commands carry intent only — never quantities or
 * outcomes the simulation is responsible for computing.
 */
export const CommandSchema = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('pause') }),
  z.strictObject({ type: z.literal('resume') }),
  z.strictObject({ type: z.literal('setSpeed'), speed: SimSpeedSchema }),
  /** Fast-forwards to sunrise. Only at night; pausing cancels it. */
  z.strictObject({ type: z.literal('skipNight') }),
  /** Skips every night from now on (or stops doing so). */
  z.strictObject({ type: z.literal('setAutoSkipNight'), enabled: z.boolean() }),
  z.strictObject({
    /** Sends a survivor to explore the land about a tile; they then return to work. */
    type: z.literal('scout'),
    survivor: z.number().int().positive(),
    x: TileCoordSchema,
    z: TileCoordSchema,
  }),
  /** Calls a scout back before they get there. */
  z.strictObject({ type: z.literal('recallScout'), survivor: z.number().int().positive() }),
  /** Sends a survivor to search a point of interest; the simulation checks it can be. */
  z.strictObject({
    type: z.literal('searchSite'),
    survivor: z.number().int().positive(),
    poi: z.number().int().min(0).max(10_000),
  }),
  /**
   * Sends fighters (guards and the most practised first) to clear a wolf den or bandit
   * camp for good; the simulation picks who goes and checks the place can be attacked.
   */
  z.strictObject({
    type: z.literal('clearThreat'),
    poi: z.number().int().min(0).max(10_000),
    fighters: z.number().int().min(1).max(30),
  }),
  /** Calls a party back from a threat before it is cleared. */
  z.strictObject({ type: z.literal('recallAssault'), assault: EntityIdSchema }),
  /** Sends a party beyond the valley with rations for a number of days. */
  z.strictObject({
    type: z.literal('launchExpedition'),
    /** Destination definition id; the simulation checks it exists. */
    destination: z.string().min(1).max(32),
    members: z.array(z.number().int().positive()).min(1).max(12),
    supplyDays: z.number().int().min(1).max(60),
  }),
  /** Turns an expedition for home. */
  z.strictObject({ type: z.literal('recallExpedition'), expedition: EntityIdSchema }),
  z.strictObject({
    type: z.literal('placeBuilding'),
    /** Building definition id; the simulation checks it exists and may be built. */
    building: z.string().min(1).max(32),
    /** Top-left tile of the rotated footprint. */
    x: TileCoordSchema,
    z: TileCoordSchema,
    rotation: z.union([z.literal(0), z.literal(1), z.literal(2), z.literal(3)]),
  }),
  z.strictObject({ type: z.literal('upgradeBuilding'), id: EntityIdSchema }),
  z.strictObject({ type: z.literal('demolishBuilding'), id: EntityIdSchema }),
  z.strictObject({
    type: z.literal('setWorkers'),
    id: EntityIdSchema,
    workers: z.number().int().min(0).max(100),
  }),
  z.strictObject({
    type: z.literal('setAutoRelocate'),
    id: EntityIdSchema,
    enabled: z.boolean(),
  }),
  /** Moves a gathering building to the best site near the camp. */
  z.strictObject({ type: z.literal('relocateBuilding'), id: EntityIdSchema }),
  z.strictObject({
    type: z.literal('setCrop'),
    id: EntityIdSchema,
    /** Crop definition id; the simulation checks it exists. */
    crop: z.string().min(1).max(32),
  }),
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
