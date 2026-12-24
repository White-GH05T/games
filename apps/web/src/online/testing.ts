import type { ClientMessage, RoomEntry, RoomGame } from '@frontier/shared/rooms';
import { readMessage, RoomCore, type Connection, type OpenRoom } from '../../../rooms/src/room';
import { RoomClient, type RoomClientEvents, type RoomEnd, type Socket } from './RoomClient';
import type { RoomPlay } from './roomStore';

/**
 * The real room rules behind pretend sockets: messages arrive a moment later and in order, and
 * the network can be cut at any point.
 */
export class FakeServer {
  readonly core: RoomCore;
  private owner: string | null = null;
  private readonly links: Link[] = [];
  /** While false, nobody can connect. */
  reachable = true;

  constructor(room: OpenRoom | null = null) {
    let ids = 0;
    this.core = new RoomCore(
      room,
      () => `room-${++ids}`,
      () => this.links.filter((l) => l.open),
    );
  }

  connect = (): Socket => {
    const link = new Link(this);
    this.links.push(link);
    return link.socket;
  };

  receive(link: Link, text: string) {
    if (text === 'ping') return link.deliver('pong');
    const m = readMessage(text);
    if (!m) return;
    if (m.t === 'hello') {
      this.core.hello(link, m.secret, this.owner, m);
      if (m.role === 'host') this.owner ??= m.secret;
    } else if (m.t === 'act') this.core.act(link, m);
    else if (m.t === 'say') this.core.say(link, m, Date.now());
    else if (m.t === 'live') this.core.live(link, m.d);
    else this.core.leave(link);
  }

  /** The network drops: nothing in flight arrives. */
  cut(secret: string) {
    for (const l of this.links) if (l.open && l.secret === secret) l.cut();
  }

  dropped(link: Link) {
    this.core.gone(link);
  }
}

class Link implements Connection {
  seat: Connection['seat'] = null;
  open = false;
  secret = '';
  readonly socket: Socket;

  constructor(private readonly server: FakeServer) {
    const socket: Socket = {
      readyState: 0,
      onopen: null,
      onmessage: null,
      onclose: null,
      send: (text) => {
        const m = JSON.parse(text === 'ping' ? '{}' : text) as Partial<ClientMessage>;
        if (m.t === 'hello') this.secret = m.secret ?? '';
        setTimeout(() => {
          if (this.open) server.receive(this, text);
        }, 20);
      },
      close: () => {
        // What was already sent still arrives, as with a real socket.
        socket.readyState = 3;
        setTimeout(() => this.cut(), 25);
      },
    };
    this.socket = socket;
    setTimeout(() => {
      if (socket.readyState !== 0) return;
      if (!server.reachable) {
        socket.readyState = 3;
        socket.onclose?.();
        return;
      }
      this.open = true;
      socket.readyState = 1;
      socket.onopen?.();
    }, 20);
  }

  deliver(text: string) {
    setTimeout(() => this.socket.onmessage?.({ data: text }), 20);
  }
  send(m: unknown) {
    if (this.open) this.deliver(JSON.stringify(m));
  }
  close() {
    this.open = false;
    setTimeout(() => {
      this.socket.readyState = 3;
      this.socket.onclose?.();
    }, 25);
  }
  cut() {
    if (!this.open) return;
    this.open = false;
    this.server.dropped(this);
    if (this.socket.readyState === 1) {
      this.socket.readyState = 3;
      this.socket.onclose?.();
    }
  }
}

export const secretOf = (who: string) => who.padEnd(32, '.');

export interface Player {
  client: RoomClient;
  entries: { d: unknown; replay: boolean }[];
  up: boolean[];
  /** There is somebody else in the room. */
  together: boolean;
  ended: RoomEnd | null;
  live: unknown[];
  /** The chat as shown; lines still on their way end in "…". */
  chat: string[];
}

export function sit(
  server: FakeServer,
  role: 'host' | 'join',
  play?: (client: () => RoomClient) => RoomPlay,
  game: RoomGame = 'chess',
  /** Tells several friends apart. */
  who: string = role,
): Player {
  const p = { entries: [], up: [], ended: null, live: [], chat: [] } as unknown as Player;
  const game0 = play?.(() => p.client);
  const events: RoomClientEvents = {
    seated: (seat, _game, fresh) => {
      if (fresh) game0?.begin(seat);
    },
    entry: (e: RoomEntry, replay) => {
      p.entries.push({ d: e.d, replay });
      game0?.entry(e, replay);
    },
    room: (players, here) => {
      game0?.people?.(players, here);
      const together = players.filter((s) => s !== null).length > 1;
      if (together) game0?.ready();
      else if (p.together) game0?.end();
      p.together = together;
    },
    live: (d) => {
      p.live.push(d);
      game0?.live?.(d);
    },
    state: (d) => game0?.state?.(d),
    chat: (lines, sending) =>
      (p.chat = [...lines.map((l) => `${l.seat}: ${l.text}`), ...sending.map((s) => `${s}…`)]),
    link: (up) => p.up.push(up),
    end: (why) => (p.ended = why),
  };
  p.client = new RoomClient({
    url: 'ws://test/room/ARUN-7K4Q',
    role,
    ...(role === 'host' ? { game } : {}),
    secret: secretOf(who),
    player: { name: who, avatar: '🦁' },
    events,
    connect: server.connect,
  });
  return p;
}
