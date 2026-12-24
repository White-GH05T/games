import { DurableObject } from 'cloudflare:workers';
import {
  MAX_MESSAGE_LENGTH,
  readCode,
  type Seat,
  type ServerMessage,
} from '@frontier/shared/rooms';
import { readMessage, RoomCore, type Connection, type OpenRoom } from './room';

export interface Env {
  ROOMS: DurableObjectNamespace<Room>;
  /** Comma-separated origins whose pages may use the rooms. */
  ALLOWED_ORIGINS: string;
}

/** How long an empty room is kept for its players to come back to. */
const EMPTY_ROOM_MS = 15 * 60_000;
/** Messages a connection may send per second, and in one burst. */
const RATE = 40;
const BURST = 120;

/** Routes `/room/<code>` to that room; answers lookups and opens WebSockets. */
export default {
  async fetch(request, env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === '/health') return Response.json({ status: 'ok', service: 'rooms' });

    const origin = request.headers.get('Origin');
    if (!origin || !env.ALLOWED_ORIGINS.split(',').includes(origin))
      return new Response('This page may not use the rooms.', { status: 403 });
    const cors = { 'Access-Control-Allow-Origin': origin, Vary: 'Origin' };

    const typed = /^\/room\/([^/]{1,40})$/.exec(url.pathname)?.[1];
    const code = typed ? readCode(typed) : null;
    if (!code) return new Response('Not found', { status: 404, headers: cors });
    if (request.method !== 'GET')
      return new Response('Method not allowed', { status: 405, headers: cors });

    const room = env.ROOMS.get(env.ROOMS.idFromName(code));
    if (request.headers.get('Upgrade')?.toLowerCase() === 'websocket') return room.fetch(request);
    return Response.json(await room.lookup(), {
      headers: { ...cors, 'Cache-Control': 'no-store' },
    });
  },
} satisfies ExportedHandler<Env>;

/** Kept on the socket itself, so it is still there after the object has slept. */
interface Attachment {
  seat: Seat | null;
}

/**
 * One player's room. Everyone using the same code reaches this one object. It sleeps between
 * messages (WebSocket hibernation), so an idle game costs nothing.
 */
export class Room extends DurableObject<Env> {
  private core!: RoomCore;
  private owner: string | null = null;
  private readonly wrapped = new WeakMap<WebSocket, SocketConnection>();

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    // Answered without waking the object.
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
    void ctx.blockConcurrencyWhile(async () => {
      this.owner = (await ctx.storage.get<string>('owner')) ?? null;
      const room = await ctx.storage.get<OpenRoom>('room');
      this.core = new RoomCore(
        // A room opened before there was chat has none.
        room ? { ...room, chat: room.chat ?? [] } : null,
        () => crypto.randomUUID(),
        () => this.connections(),
      );
    });
  }

  lookup() {
    return this.core.lookup();
  }

  override async fetch(): Promise<Response> {
    const { 0: client, 1: server } = new WebSocketPair();
    this.ctx.acceptWebSocket(server);
    await this.ctx.storage.setAlarm(Date.now() + EMPTY_ROOM_MS);
    return new Response(null, { status: 101, webSocket: client });
  }

  override async webSocketMessage(ws: WebSocket, data: string | ArrayBuffer): Promise<void> {
    const c = this.connection(ws);
    if (typeof data !== 'string' || data.length > MAX_MESSAGE_LENGTH || !c.allow()) {
      this.core.gone(c);
      c.close();
      return;
    }
    const m = readMessage(data);
    if (!m) return;
    switch (m.t) {
      case 'hello': {
        const who = await fingerprint(m.secret);
        this.core.hello(c, who, this.owner, m);
        if (m.role === 'host' && c.seat === 0 && this.owner === null) {
          this.owner = who;
          await this.ctx.storage.put('owner', who);
        }
        break;
      }
      case 'act':
        this.core.act(c, m);
        break;
      case 'say':
        this.core.say(c, m, Date.now());
        break;
      case 'live':
        this.core.live(c, m.d);
        return; // Nothing to remember.
      case 'leave':
        this.core.leave(c);
        c.close();
        break;
    }
    await this.save();
  }

  override async webSocketClose(ws: WebSocket): Promise<void> {
    await this.dropped(ws);
  }

  override async webSocketError(ws: WebSocket): Promise<void> {
    await this.dropped(ws);
  }

  /** Clears away a room nobody has come back to. */
  override async alarm(): Promise<void> {
    const here = this.core.here();
    if (here[0] || here[1]) {
      await this.ctx.storage.setAlarm(Date.now() + EMPTY_ROOM_MS);
      return;
    }
    this.core.close('expired');
    for (const c of this.connections()) c.close();
    await this.save();
  }

  private async dropped(ws: WebSocket) {
    const c = this.connection(ws);
    c.ended = true;
    this.core.gone(c);
    await this.ctx.storage.setAlarm(Date.now() + EMPTY_ROOM_MS);
  }

  private async save() {
    if (this.core.room) await this.ctx.storage.put('room', this.core.room);
    else await this.ctx.storage.delete('room');
  }

  private connections(): Connection[] {
    return this.ctx
      .getWebSockets()
      .map((ws) => this.connection(ws))
      .filter((c) => !c.ended);
  }

  private connection(ws: WebSocket): SocketConnection {
    let c = this.wrapped.get(ws);
    if (!c) this.wrapped.set(ws, (c = new SocketConnection(ws)));
    return c;
  }
}

class SocketConnection implements Connection {
  ended = false;
  private allowance = BURST;
  private counted = Date.now();

  constructor(private readonly ws: WebSocket) {}

  get seat(): Seat | null {
    return (this.ws.deserializeAttachment() as Attachment | null)?.seat ?? null;
  }

  set seat(seat: Seat | null) {
    this.ws.serializeAttachment({ seat } satisfies Attachment);
  }

  send(message: ServerMessage) {
    try {
      this.ws.send(JSON.stringify(message));
    } catch {
      this.ended = true; // Already closing; they will reconnect.
    }
  }

  close() {
    this.ended = true;
    try {
      this.ws.close(1000);
    } catch {
      // Already closed.
    }
  }

  /** Counts a message; false once a connection sends far more than a game ever would. */
  allow(): boolean {
    const now = Date.now();
    this.allowance = Math.min(BURST, this.allowance + ((now - this.counted) / 1000) * RATE);
    this.counted = now;
    return --this.allowance >= 0;
  }
}

/** Only a hash of each device's secret is ever stored. */
async function fingerprint(secret: string): Promise<string> {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(secret));
  return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
