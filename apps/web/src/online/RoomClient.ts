import {
  cleanChat,
  type ChatLine,
  type ClientMessage,
  type RoomEntry,
  type RoomError,
  type RoomGame,
  type PerSeat,
  type RoomPlayer,
  type Seat,
  type ServerMessage,
} from '@frontier/shared/rooms';

/** The parts of a browser WebSocket this uses, so tests can stand in for it. */
export interface Socket {
  readyState: number;
  send(data: string): void;
  close(): void;
  onopen: (() => void) | null;
  onmessage: ((e: { data: unknown }) => void) | null;
  onclose: (() => void) | null;
}

export type RoomEnd = RoomError | 'left' | 'expired' | 'replaced';

export interface RoomClientEvents {
  /** Seated. `fresh` means a room this device has no history with: start from nothing. */
  seated(seat: Seat, game: RoomGame, fresh: boolean): void;
  /** `replay` entries happened while this device was away. */
  entry(entry: RoomEntry, replay: boolean): void;
  /** Who is in the room, after any entries that came with the news. */
  room(players: PerSeat<RoomPlayer | null>, here: PerSeat<boolean>): void;
  live(d: unknown): void;
  /**
   * In a game the server plays itself: how it stands now. Only told once the server has dealt
   * with everything this device has done, so it is never older than what is on screen.
   */
  state?(d: unknown): void;
  /** Everything said so far, and our own messages the server has not confirmed yet. */
  chat(lines: ChatLine[], sending: string[]): void;
  link(up: boolean): void;
  /** The room is over for this device. Nothing more will happen. */
  end(why: RoomEnd): void;
}

export interface RoomClientOptions {
  /** Address of the room, without the scheme's `http`: `ws://host/room/CODE`. */
  url: string;
  role: 'host' | 'join';
  game?: RoomGame;
  secret: string;
  player: RoomPlayer;
  events: RoomClientEvents;
  connect?: (url: string) => Socket;
}

/** Nobody has joined the player whose room it is. */
const alone = (players: PerSeat<RoomPlayer | null>) => !players.slice(1).some((p) => p !== null);

const readLine = ({ at, seat, name, text }: ChatLine): ChatLine => ({
  at,
  seat,
  ...(name ? { name } : {}),
  text,
});

const OPEN = 1;
/** Chat lines kept on this device, as many as the server keeps. */
const MAX_CHAT = 50;
const PING_MS = 20_000;
/** With no sign of life for this long the connection is taken for dead. */
const SILENCE_MS = 45_000;
const RETRY_MS = [400, 1000, 2000, 4000, 8000];
/** A connection that hangs while opening is given up after this. */
const OPENING_MS = 10_000;

/**
 * This device's side of a room. It reconnects by itself, catches up on what it missed and
 * resends actions the server never recorded, so games only ever see one ordered list.
 */
export class RoomClient {
  private socket: Socket | null = null;
  private room: string | null = null;
  private seat: Seat | null = null;
  /** Number of the next entry this device needs. */
  private have = 0;
  private k = 0;
  /** Sent but not yet seen in the shared list. */
  private pending: Extract<ClientMessage, { t: 'act' | 'say' }>[] = [];
  private chat: ChatLine[] = [];
  private welcomed = false;
  private done = false;
  private tries = 0;
  private retry: ReturnType<typeof setTimeout> | undefined;
  private readonly pulse: ReturnType<typeof setInterval>;
  private heard = 0;

  constructor(private readonly o: RoomClientOptions) {
    this.pulse = setInterval(() => this.checkPulse(), PING_MS);
    if (typeof window !== 'undefined') {
      window.addEventListener('online', this.wake);
      document.addEventListener('visibilitychange', this.wake);
    }
    this.open();
  }

  /**
   * Records an action for every player. `reset` makes it the start of a new list. Of several
   * with the same `turn`, only the first to reach the server counts.
   */
  act(d: unknown, reset = false, turn?: number) {
    if (this.done) return;
    const m = {
      t: 'act' as const,
      k: ++this.k,
      d,
      ...(reset ? { reset } : {}),
      ...(turn === undefined ? {} : { turn }),
    };
    this.pending.push(m);
    if (this.welcomed) this.post(m);
  }

  /** Sends a chat message; it is kept and sent later if the connection is down. */
  say(raw: string) {
    const text = cleanChat(raw);
    if (this.done || !text) return;
    const m = { t: 'say' as const, k: ++this.k, text };
    this.pending.push(m);
    if (this.welcomed) this.post(m);
    this.showChat();
  }

  /** Shows the other players something passing, such as where you are aiming. */
  live(d: unknown) {
    if (this.welcomed) this.post({ t: 'live', d });
  }

  /** Leaves for good: the host closes the room, a friend gives up the seat. */
  leave() {
    if (this.done) return;
    this.post({ t: 'leave' });
    this.stop();
  }

  /** Lets go without telling the server, as when the page closes; the seat is kept. */
  stop() {
    this.done = true;
    clearTimeout(this.retry);
    clearInterval(this.pulse);
    if (typeof window !== 'undefined') {
      window.removeEventListener('online', this.wake);
      document.removeEventListener('visibilitychange', this.wake);
    }
    this.detach();
  }

  private open() {
    this.detach();
    clearTimeout(this.retry);
    this.welcomed = false;
    this.heard = Date.now();
    let socket: Socket;
    try {
      socket = (this.o.connect ?? ((url) => new WebSocket(url) as unknown as Socket))(this.o.url);
    } catch {
      this.lost();
      return;
    }
    this.socket = socket;
    socket.onopen = () =>
      this.post({
        t: 'hello',
        role: this.o.role,
        secret: this.o.secret,
        player: this.o.player,
        ...(this.o.game ? { game: this.o.game } : {}),
        ...(this.room ? { room: this.room, have: this.have } : {}),
      });
    socket.onmessage = (e) => {
      this.heard = Date.now();
      if (typeof e.data === 'string' && e.data !== 'pong') this.read(e.data);
    };
    socket.onclose = () => this.lost();
    this.retry = setTimeout(() => {
      if (!this.welcomed) this.lost();
    }, OPENING_MS);
  }

  private read(text: string) {
    let m: ServerMessage;
    try {
      m = JSON.parse(text) as ServerMessage;
    } catch {
      return;
    }
    const { events } = this.o;
    switch (m.t) {
      case 'welcome': {
        clearTimeout(this.retry);
        this.tries = 0;
        const fresh = m.room !== this.room;
        this.room = m.room;
        this.seat = m.seat;
        this.welcomed = true;
        if (fresh) {
          this.have = 0;
          this.pending = [];
          this.k = m.k;
        }
        events.link(true);
        events.seated(m.seat, m.game, fresh);
        if (this.done) break;
        for (const e of m.log) this.take(e, true);
        this.have = m.next;
        // Anything the server had not recorded before the connection dropped. If everyone
        // left meanwhile it was meant for nobody else.
        this.pending = alone(m.players) ? [] : this.pending.filter((p) => p.k > m.k);
        for (const p of this.pending) this.post(p);
        this.showState(m.state);
        this.chat = m.chat;
        this.showChat();
        events.room(m.players, m.here);
        break;
      }
      case 'act':
        this.take(m, false);
        break;
      case 'room':
        // The room forgets the game when the last friend leaves; so must anything still unsent.
        if (alone(m.players)) {
          this.pending = [];
          this.chat = [];
          this.showChat();
        }
        events.room(m.players, m.here);
        break;
      case 'say':
        this.chat = [...this.chat, readLine(m)].slice(-MAX_CHAT);
        this.confirm(m.seat, m.k);
        this.showChat();
        break;
      case 'skip':
        if (this.seat !== null) this.confirm(this.seat, m.k);
        break;
      case 'live':
        events.live(m.d);
        break;
      case 'state':
        if (this.seat !== null) this.confirm(this.seat, m.k);
        this.showState(m.d);
        break;
      case 'over':
        this.finish(m.why);
        break;
      case 'error':
        this.finish(m.code);
        break;
    }
  }

  private take(e: RoomEntry, replay: boolean) {
    if (e.n < this.have) return;
    this.have = e.n + 1;
    this.confirm(e.seat, e.k);
    this.o.events.entry(e, replay);
  }

  /** The server has recorded everything up to `k` from this seat. */
  private confirm(seat: Seat, k: number) {
    if (seat === this.seat) this.pending = this.pending.filter((p) => p.k > k);
  }

  private showState(d: unknown) {
    if (d !== undefined && !this.pending.some((p) => p.t === 'act')) this.o.events.state?.(d);
  }

  private showChat() {
    this.o.events.chat(
      this.chat,
      this.pending.flatMap((p) => (p.t === 'say' ? [p.text] : [])),
    );
  }

  private finish(why: RoomEnd) {
    if (this.done) return;
    this.stop();
    this.o.events.end(why);
  }

  private lost() {
    if (this.done) return;
    const wasUp = this.welcomed;
    this.detach();
    this.welcomed = false;
    if (wasUp) this.o.events.link(false);
    clearTimeout(this.retry);
    this.retry = setTimeout(
      () => this.open(),
      RETRY_MS[Math.min(this.tries++, RETRY_MS.length - 1)],
    );
  }

  /** Back on the network or back on screen: don't wait for the next try. */
  private readonly wake = () => {
    if (this.done || (typeof document !== 'undefined' && document.hidden)) return;
    if (!this.socket) this.open();
    else this.checkPulse();
  };

  private checkPulse() {
    if (!this.welcomed) return;
    if (Date.now() - this.heard > SILENCE_MS) this.lost();
    else if (this.socket?.readyState === OPEN) this.socket.send('ping');
  }

  private post(m: ClientMessage) {
    if (this.socket?.readyState === OPEN) this.socket.send(JSON.stringify(m));
  }

  private detach() {
    const s = this.socket;
    this.socket = null;
    if (!s) return;
    s.onopen = s.onmessage = s.onclose = null;
    s.close();
  }
}
