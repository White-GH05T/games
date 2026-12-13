import { type Client, Room, ServerError } from '@colyseus/core';
import { DIFFICULTY_IDS, WORLD_SIZE_IDS } from '@frontier/game-data';
import { asPlayerId, parseClientCommand, PROTOCOL_VERSION } from '@frontier/shared';
import {
  MAX_SEED_LENGTH,
  SimRunner,
  Simulation,
  type SimDelta,
  type SimEvent,
} from '@frontier/simulation';
import { z } from 'zod';

export const SETTLEMENT_ROOM = 'settlement';

const CreateOptionsSchema = z.object({
  seed: z.string().trim().min(1).max(MAX_SEED_LENGTH),
  difficulty: z.enum(DIFFICULTY_IDS),
  worldSize: z.enum(WORLD_SIZE_IDS),
  protocolVersion: z.literal(PROTOCOL_VERSION, {
    error: `This server speaks protocol ${PROTOCOL_VERSION}; please reload the game.`,
  }),
});

/** Seconds a dropped player has to reconnect before the settlement is closed. */
export const RECONNECT_GRACE_SECONDS = 30;

/**
 * A server-hosted settlement. The simulation runs here authoritatively; clients only send
 * commands and receive snapshots and deltas. Phase 1 hosts one player per room;
 * cooperative rooms (Phase 10) extend this with roles and permissions.
 */
export class SettlementRoom extends Room {
  override maxClients = 1;
  /** Clients exceeding this are disconnected (basic flood protection). */
  override maxMessagesPerSecond = 30;
  private runner: SimRunner | null = null;

  override messages = {
    command: (client: Client, payload: unknown) => {
      const parsed = parseClientCommand(payload);
      if (!parsed.ok) {
        client.send('invalidCommand', parsed.error);
        return;
      }
      this.requireRunner().simulation.enqueue({
        ...parsed.value,
        playerId: asPlayerId(client.sessionId),
      });
    },
  };

  override onCreate(options: unknown): void {
    const parsed = CreateOptionsSchema.safeParse(options);
    if (!parsed.success) {
      throw new ServerError(400, parsed.error.issues.map((i) => i.message).join('; '));
    }
    const simulation = new Simulation({
      seed: parsed.data.seed,
      difficulty: parsed.data.difficulty,
      worldSize: parsed.data.worldSize,
    });
    this.runner = new SimRunner(simulation);
    const intervalMs = 1000 / simulation.data.timing.ticksPerSecond;
    this.setSimulationInterval((elapsedMs) => this.update(elapsedMs), intervalMs);
  }

  override onJoin(client: Client): void {
    client.send('snapshot', this.requireRunner().simulation.snapshot());
  }

  override async onDrop(client: Client): Promise<void> {
    await this.allowReconnection(client, RECONNECT_GRACE_SECONDS);
  }

  override onReconnect(client: Client): void {
    client.send('snapshot', this.requireRunner().simulation.snapshot());
  }

  private update(elapsedMs: number): void {
    const delta = this.requireRunner().update(elapsedMs);
    if (delta) this.publish(delta);
  }

  /** Broadcasts public events; command rejections go only to the issuing player. */
  private publish(delta: SimDelta): void {
    const shared: SimEvent[] = [];
    const personal = new Map<string, SimEvent[]>();
    for (const event of delta.events) {
      if (event.type === 'commandRejected') {
        const list = personal.get(event.playerId) ?? [];
        list.push(event);
        personal.set(event.playerId, list);
      } else {
        shared.push(event);
      }
    }
    for (const client of this.clients) {
      const own = personal.get(client.sessionId) ?? [];
      client.send('delta', { ...delta, events: own.length ? [...shared, ...own] : shared });
    }
  }

  private requireRunner(): SimRunner {
    if (!this.runner) throw new Error('SettlementRoom used before onCreate');
    return this.runner;
  }
}
