import { Client, type Room } from '@colyseus/sdk';
import { PROTOCOL_VERSION, type Command } from '@frontier/shared';
import {
  Emitter,
  type NewGameConfig,
  type SimDelta,
  type SimSnapshot,
  type SimulationHost,
} from '@frontier/simulation';

/** Name of the server-hosted single-settlement room (apps/game-server). */
export const SETTLEMENT_ROOM = 'settlement';

/**
 * The simulation runs authoritatively on the game server; this host only sends commands
 * and receives snapshots and deltas.
 */
export class RemoteHost implements SimulationHost {
  readonly kind = 'remote';
  private room: Room | null = null;
  private seq = 0;
  private readonly deltas = new Emitter<SimDelta>();
  private readonly errors = new Emitter<string>();

  constructor(private readonly serverUrl: string) {}

  async start(config: NewGameConfig): Promise<SimSnapshot> {
    this.dispose();
    const client = new Client(this.serverUrl);
    const room = await client.create(SETTLEMENT_ROOM, {
      ...config,
      protocolVersion: PROTOCOL_VERSION,
    });
    this.room = room;

    return new Promise<SimSnapshot>((resolve, reject) => {
      let started = false;
      room.onMessage('snapshot', (snapshot: SimSnapshot) => {
        started = true;
        resolve(snapshot);
      });
      room.onMessage('delta', (delta: SimDelta) => this.deltas.emit(delta));
      room.onMessage('invalidCommand', (reason: string) =>
        console.warn('[game-server] rejected invalid command:', reason),
      );
      // The SDK reconnects automatically after a drop; only a final leave is fatal.
      room.onDrop((code) =>
        console.warn(`[game-server] connection dropped (${code}), reconnecting…`),
      );
      room.onReconnect(() => console.info('[game-server] reconnected'));
      room.onLeave((code, reason) => {
        if (this.room !== room) return; // we left on purpose
        const message = `Disconnected from the game server (${reason ?? `code ${code}`}).`;
        if (started) this.errors.emit(message);
        else reject(new Error(message));
      });
      room.onError((code, message) => {
        const text = `Game server error ${code}: ${message ?? 'unknown'}`;
        if (started) this.errors.emit(text);
        else reject(new Error(text));
      });
    });
  }

  send(command: Command): number {
    const seq = ++this.seq;
    this.room?.send('command', { seq, command });
    return seq;
  }

  onDelta(listener: (delta: SimDelta) => void) {
    return this.deltas.on(listener);
  }

  onError(listener: (message: string) => void) {
    return this.errors.on(listener);
  }

  dispose(): void {
    const room = this.room;
    this.room = null;
    void room?.leave(true);
  }
}
