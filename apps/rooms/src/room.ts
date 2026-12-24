import {
  cleanChat,
  cleanName,
  type ChatLine,
  isRoomGame,
  type ClientMessage,
  type RoomEntry,
  type RoomError,
  type RoomGame,
  type RoomLookup,
  type PerSeat,
  type RoomPlayer,
  type Seat,
  ROOM_SEATS,
  type ServerMessage,
} from '@frontier/shared/rooms';
import { MadnessReferee, newMadness, type MadnessRecord } from './madness';

/** One player's connection, as far as the room is concerned. */
export interface Connection {
  /** Set once the player has been seated. */
  seat: Seat | null;
  send(message: ServerMessage): void;
  /** Ends the connection after the messages already sent. */
  close(): void;
}

/** What an open room remembers, so it survives the server sleeping between moves. */
export interface OpenRoom {
  id: string;
  game: RoomGame;
  players: PerSeat<RoomPlayer | null>;
  /** Fingerprint of the device holding each seat. */
  holders: PerSeat<string | null>;
  log: RoomEntry[];
  /** Number the next entry gets. */
  next: number;
  /** Highest `k` recorded from each seat. */
  k: PerSeat<number>;
  /** What the players have said; gone once the owner is alone again. */
  chat: ChatLine[];
  /** The highest `turn` recorded, for games that number their moves. */
  turn?: number;
  /** The last chat line from before each player came, which they don't get to see. */
  before?: PerSeat<number>;
  /** The game of Madness Chess being played here. */
  madness?: MadnessRecord;
}

/** Entries kept since the last reset. A chess game is a few hundred at most. */
export const MAX_LOG = 2000;
/** Chat lines kept for whoever reconnects. */
export const MAX_CHAT = 50;

/**
 * The rules of a room, independent of where it runs. It seats the player whose code it is and
 * as many friends as the game has room for, numbers their actions in one shared order, and
 * replays what was missed to whoever comes back. Madness Chess goes to a referee instead.
 */
export class RoomCore {
  private madness: MadnessReferee | null = null;

  constructor(
    public room: OpenRoom | null,
    private readonly newId: () => string,
    /** Every live connection, seated or not. */
    private readonly connections: () => Connection[],
  ) {}

  lookup(): RoomLookup {
    const r = this.room;
    if (!r?.players[0]) return { open: false };
    return { open: true, game: r.game, host: r.players[0], full: !r.players.includes(null) };
  }

  /**
   * Seats a player, or turns them away with an error. `who` is the fingerprint of the device's
   * secret and `owner` that of the device this code belongs to.
   */
  hello(
    c: Connection,
    who: string,
    owner: string | null,
    m: Extract<ClientMessage, { t: 'hello' }>,
  ) {
    const player = readPlayer(m.player);
    if (!player) return this.refuse(c, 'bad-request');
    if (m.role === 'host') {
      if (owner !== null && owner !== who) return this.refuse(c, 'taken');
      if (!isRoomGame(m.game)) return this.refuse(c, 'bad-request');
      if (this.room && this.room.game !== m.game) this.close('left');
      const seats = Array.from({ length: ROOM_SEATS[m.game] }, (_, i) => i);
      this.room ??= {
        id: this.newId(),
        game: m.game,
        players: seats.map((i) => (i === 0 ? player : null)),
        holders: seats.map((i) => (i === 0 ? who : null)),
        log: [],
        next: 0,
        k: seats.map(() => 0),
        chat: [],
      };
      this.seat(c, 0, player, m);
      return;
    }
    const r = this.room;
    if (!r) return this.refuse(c, 'closed');
    if (r.holders[0] === who) return this.refuse(c, 'self');
    // Back to their own seat, or else the first free one.
    const held = r.holders.indexOf(who);
    const seat = held > 0 ? held : r.holders.indexOf(null);
    if (seat < 0) return this.refuse(c, 'full');
    if (held < 0) {
      r.before ??= r.players.map(() => 0);
      r.before[seat] = r.chat.at(-1)?.at ?? 0;
    }
    r.holders[seat] = who;
    this.seat(c, seat, player, m);
  }

  private seat(
    c: Connection,
    seat: Seat,
    player: RoomPlayer,
    m: Extract<ClientMessage, { t: 'hello' }>,
  ) {
    const r = this.room!;
    // The same player on a second tab or after a dropped connection: the newest one counts.
    for (const old of this.connections())
      if (old !== c && old.seat === seat) {
        old.seat = null;
        old.send({ t: 'over', why: 'replaced' });
        old.close();
      }
    c.seat = seat;
    r.players[seat] = player;
    // The game begins when the friend sits down; whose room it is plays White.
    const begins = r.game === 'madness-chess' && !r.madness && !this.alone;
    if (begins) r.madness = newMadness(this.newId(), 0);
    const { referee } = this;
    const have = m.room === r.id && Number.isInteger(m.have) ? m.have! : 0;
    c.send({
      t: 'welcome',
      room: r.id,
      game: r.game,
      seat,
      players: r.players,
      here: this.here(),
      log: r.log.filter((e) => e.n >= have),
      next: r.next,
      k: r.k[seat]!,
      chat: r.chat.filter((l) => l.at > (r.before?.[seat] ?? 0)),
      ...(referee ? { state: referee.state(seat) } : {}),
    });
    this.announce(c);
    if (begins) for (const to of this.connections()) if (to !== c) this.tell(to);
  }

  private get referee(): MadnessReferee | null {
    const record = this.room?.madness;
    if (!record) return null;
    if (this.madness?.record !== record) this.madness = new MadnessReferee(record);
    return this.madness;
  }

  /** Tells a player how the game stands, as far as they may know. */
  private tell(c: Connection) {
    const { referee, room } = this;
    if (referee && room && c.seat !== null)
      c.send({ t: 'state', k: room.k[c.seat]!, d: referee.state(c.seat) });
  }

  /** Puts what a player asks for to the referee. */
  private ask(c: Connection, referee: MadnessReferee, seat: Seat, d: unknown) {
    const r = this.room!;
    const seen = (s: Seat) => JSON.stringify(this.referee!.state(s));
    const before = r.players.map((_, s) => seen(s));
    referee.act(seat, d);
    // Colours swap for the rematch.
    if (referee.rematch) r.madness = newMadness(this.newId(), 1 - referee.record.white);
    // Whoever asked always gets an answer. The other player hears nothing if nothing changed
    // for them: even that would give a donation away.
    for (const to of this.connections())
      if (to === c || (to.seat !== null && seen(to.seat) !== before[to.seat])) this.tell(to);
  }

  act(c: Connection, m: Extract<ClientMessage, { t: 'act' }>) {
    const r = this.room;
    const seat = c.seat;
    if (!r || seat === null || this.alone) return;
    if (!Number.isInteger(m.k) || m.k <= r.k[seat]!) return; // Already recorded.
    const { referee } = this;
    if (referee) {
      r.k[seat] = m.k;
      this.ask(c, referee, seat, m.d);
      return;
    }
    if (!m.reset && r.log.length >= MAX_LOG) return;
    if (Number.isInteger(m.turn)) {
      if (m.turn! <= (r.turn ?? -1)) {
        r.k[seat] = m.k;
        c.send({ t: 'skip', k: m.k });
        return;
      }
      r.turn = m.turn!;
    }
    const entry: RoomEntry = { n: r.next++, seat, k: m.k, d: m.d };
    r.k[seat] = m.k;
    if (m.reset) r.log = [entry];
    else r.log.push(entry);
    for (const to of this.connections()) if (to.seat !== null) to.send({ t: 'act', ...entry });
  }

  say(c: Connection, m: Extract<ClientMessage, { t: 'say' }>, now: number) {
    const r = this.room;
    const seat = c.seat;
    const text = cleanChat(m.text);
    if (!r || seat === null || this.alone || !text) return;
    if (!Number.isInteger(m.k) || m.k <= r.k[seat]!) return; // Already said.
    r.k[seat] = m.k;
    const at = Math.max(now, (r.chat.at(-1)?.at ?? 0) + 1);
    const line: ChatLine = { at, seat, name: r.players[seat]!.name, text };
    r.chat = [...r.chat, line].slice(-MAX_CHAT);
    for (const to of this.connections())
      if (to.seat !== null) to.send({ t: 'say', k: m.k, ...line });
  }

  live(c: Connection, d: unknown) {
    if (c.seat === null) return;
    for (const to of this.connections())
      if (to.seat !== null && to.seat !== c.seat) to.send({ t: 'live', d });
  }

  /** A player chose to go. The host closes the room; a friend only frees their seat. */
  leave(c: Connection) {
    const r = this.room;
    if (!r || c.seat === null) return;
    if (c.seat === 0) {
      c.seat = null;
      this.close('left');
      return;
    }
    const { seat } = c;
    c.seat = null;
    r.players[seat] = null;
    r.holders[seat] = null;
    r.k[seat] = 0;
    // The others carry on; a game with nobody left to play it is over.
    if (this.alone) {
      r.log = [];
      r.chat = [];
      delete r.turn;
      delete r.before;
      delete r.madness;
    }
    this.announce(c);
  }

  /** No friend has a seat. */
  private get alone(): boolean {
    return !this.room?.players.some((p, i) => i > 0 && p !== null);
  }

  /** A connection dropped. The seat is kept for them. */
  gone(c: Connection) {
    if (c.seat === null) return;
    c.seat = null;
    this.announce(c);
  }

  close(why: 'left' | 'expired') {
    this.room = null;
    for (const c of this.connections()) {
      if (c.seat === null) continue;
      c.seat = null;
      c.send({ t: 'over', why });
      c.close();
    }
  }

  here(): PerSeat<boolean> {
    const here: PerSeat<boolean> = this.room?.players.map(() => false) ?? [];
    for (const c of this.connections()) if (c.seat !== null) here[c.seat] = true;
    return here;
  }

  /** Tells everyone but `except` who is in the room. */
  private announce(except: Connection) {
    const r = this.room;
    if (!r) return;
    const here = this.here();
    for (const c of this.connections())
      if (c !== except && c.seat !== null) c.send({ t: 'room', players: r.players, here });
  }

  private refuse(c: Connection, code: RoomError) {
    c.send({ t: 'error', code });
    c.close();
  }
}

function readPlayer(p: unknown): RoomPlayer | null {
  if (typeof p !== 'object' || p === null) return null;
  const { name, avatar } = p as Partial<RoomPlayer>;
  const tidy = cleanName(name);
  if (!tidy || typeof avatar !== 'string' || avatar.length > 16) return null;
  return { name: tidy, avatar };
}

/** Reads a message from a browser; null if it is not one we know. */
export function readMessage(text: string): ClientMessage | null {
  let m: unknown;
  try {
    m = JSON.parse(text);
  } catch {
    return null;
  }
  if (typeof m !== 'object' || m === null) return null;
  const { t, role, secret, k, text: said } = m as Record<string, unknown>;
  switch (t) {
    case 'hello':
      return (role === 'host' || role === 'join') &&
        typeof secret === 'string' &&
        secret.length >= 16 &&
        secret.length <= 100
        ? (m as ClientMessage)
        : null;
    case 'act':
      return typeof k === 'number' ? (m as ClientMessage) : null;
    case 'say':
      return typeof k === 'number' && typeof said === 'string' ? (m as ClientMessage) : null;
    case 'live':
    case 'leave':
      return m as ClientMessage;
    default:
      return null;
  }
}
