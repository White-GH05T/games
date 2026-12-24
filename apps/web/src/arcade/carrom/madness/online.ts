import type { PerSeat, RoomEntry, RoomPlayer, Seat } from '@frontier/shared/rooms';
import type { RoomPlay } from '../../../online/roomStore';
import { COLORS } from './art';
import { MAX_PLAYERS, MIN_PLAYERS } from './board';
import type { MadLevel } from './powers';
import { defaultName, FIRST_COLORS } from './setup';
import { Madness, type MadEvent, type MadMove, type MadPlayer, type MadState } from './sim';
import { readEvents, readMadState, readMove } from './state';

/** Where the shooter's striker is and how they are aiming, for the others to watch. */
export interface MadAiming {
  s: number;
  aim: { angle: number; power: number } | null;
}

/** Who acts for a player: somebody here, the computer on this device, or another device. */
export type Control = 'here' | 'bot' | 'away';

/** Says who acts for a player after the table has waited so many seconds for them. */
export type Controls = (player: number, waited: number) => Control;

/** A move and how it ends. */
export interface MadStep {
  move: MadMove;
  after: MadState;
  events: MadEvent[];
}

/** The parts of MadnessGame an online game drives. */
export interface MadTable {
  onStep: ((step: MadStep) => void) | null;
  onAiming: ((aiming: MadAiming) => void) | null;
  /** Puts a game on the table. `mine` is this device's player, or -1 to watch. */
  openOnline(state: MadState, mine: number, control: Controls): void;
  /** Plays somebody else's move, which ends as they say. */
  remoteStep(step: MadStep): void;
  remoteAiming(aiming: MadAiming): void;
  /** Goes straight to a state, dropping whatever is still moving. */
  jump(state: MadState): void;
  /** Somebody has taken over a player: null leaves a name as it is. */
  rename(names: (string | null)[]): void;
}

type Act =
  /** Takes a colour, in the lobby. */
  | { a: 'paint'; c: number }
  /**
   * A move with the whole game after it, so it replaces everything before it. Without a move
   * it is the start of a game.
   */
  | {
      a: 'step';
      /** Counts up over all games of the room. */
      no: number;
      /** The room seat of each player; -1 is a computer. */
      seats: number[];
      /** The colour of each room seat. */
      colors: number[];
      move: MadMove | null;
      after: MadState;
      events: MadEvent[];
    };

/** What the lobby and the result screen need to know. */
export interface MadRoom {
  /** Counts the games. */
  game: number;
  /** A game is on the table, or its result. */
  running: boolean;
  /** This device's player in that game; -1 when only watching. */
  mine: number;
  /** The room seat of each player; -1 is a computer. */
  seats: number[];
  /** The colour each seat of the room has chosen. */
  colors: number[];
}

/** Without a connection for this long, the computer plays for somebody until they return. */
const AWAY_MS = 12_000;
/** The computer plays the turn of whoever does nothing for so many seconds. */
export const SLOW_TURN = 60;
/** The next device steps in if the one playing for the computers does nothing. */
const STEP_IN = 10;

const isSeat = (v: unknown): v is Seat =>
  Number.isInteger(v) && (v as number) >= 0 && (v as number) < MAX_PLAYERS;
const isColor = (v: unknown): v is number =>
  Number.isInteger(v) && (v as number) >= 0 && (v as number) < COLORS.length;

function readAct(d: unknown): Act | null {
  if (typeof d !== 'object' || d === null) return null;
  const { a, c, no, seats, colors, move, after, events } = d as Record<string, unknown>;
  if (a === 'paint') return isColor(c) ? { a, c } : null;
  if (a !== 'step' || !Number.isInteger(no) || (no as number) < 0) return null;
  const state = readMadState(after);
  if (!state || !Array.isArray(seats) || seats.length !== state.players.length) return null;
  if (!seats.every((s) => s === -1 || isSeat(s))) return null;
  if (!Array.isArray(colors) || colors.length !== MAX_PLAYERS || !colors.every(isColor))
    return null;
  const made = move === null ? null : readMove(move);
  if (made === null && move !== null) return null;
  return {
    a,
    no: no as number,
    seats: seats as number[],
    colors: colors as number[],
    move: made,
    after: state,
    events: readEvents(events, state),
  };
}

function readAiming(d: unknown): (MadAiming & { no: number }) | null {
  if (typeof d !== 'object' || d === null) return null;
  const { no, s, aim } = d as Record<string, unknown>;
  if (typeof no !== 'number' || typeof s !== 'number' || !(Math.abs(s) <= 300)) return null;
  const { angle, power } = (aim ?? {}) as { angle?: unknown; power?: unknown };
  const aims = typeof angle === 'number' && Number.isFinite(angle) && typeof power === 'number';
  return { no, s, aim: aims && power >= 0 && power <= 1 ? { angle, power } : null };
}

/** The first player who is connected starts the games of a room. */
export const leaderOf = (players: PerSeat<RoomPlayer | null>, here: PerSeat<boolean>): Seat =>
  Math.max(
    0,
    players.findIndex((p, i) => p !== null && here[i]),
  );

/**
 * Plays Madness through a room of up to eight devices. Whoever makes a move works out how it
 * ends and sends the whole game along, so the tables never drift apart and a device that was
 * away needs only the latest move. Moves are numbered: if two devices make the same one, as
 * when somebody returns just as the computer plays for them, the room keeps the first.
 */
export class OnlineMadness implements RoomPlay {
  private seat: Seat = 0;
  private players: PerSeat<RoomPlayer | null> = [];
  private here: PerSeat<boolean> = [];
  /** When each seat lost its connection. */
  private since: PerSeat<number | null> = [];
  private colors: number[] = [...FIRST_COLORS];
  private seats: number[] = [];
  private level: MadLevel = 'normal';
  private game = 0;
  private running = false;
  private over = false;
  /** Number of the last move on this table. */
  private played = -1;

  constructor(
    private readonly board: MadTable,
    private readonly act: (d: Act, reset?: boolean, turn?: number) => void,
    live: (d: MadAiming & { no: number }) => void,
    private readonly onChange: (room: MadRoom) => void,
    private readonly now: () => number = Date.now,
  ) {
    board.onStep = (step) => {
      this.over = step.after.phase === 'over';
      this.record(step);
    };
    board.onAiming = (aiming) => live({ no: this.played, ...aiming });
  }

  begin(seat: Seat) {
    this.seat = seat;
    this.colors = [...FIRST_COLORS];
    this.close();
    this.played = -1;
  }

  ready() {
    // Somebody starts the game when everyone is there.
  }

  people(players: PerSeat<RoomPlayer | null>, here: PerSeat<boolean>) {
    this.players = players;
    this.here = here;
    this.since = here.map((h, i) => (h ? null : (this.since[i] ?? this.now())));
    this.rename();
  }

  entry(e: RoomEntry, replay: boolean) {
    const d = readAct(e.d);
    if (!d) return;
    if (d.a === 'paint') {
      // Whoever had that colour takes this player's old one, so no two are the same.
      const old = this.colors[e.seat]!;
      this.colors = this.colors.map((c, i) => (i === e.seat ? d.c : c === d.c ? old : c));
      this.changed();
      return;
    }
    const { no, move, after, events } = d;
    const { played } = this;
    // Our own move, already on the table.
    if (move && this.running && e.seat === this.seat && played >= no) return;
    this.played = no;
    this.over = after.phase === 'over';
    if (!move || !this.running) {
      // A new game, or a page that has just been opened: take over the table as it stands.
      this.seats = d.seats;
      this.colors = d.colors;
      this.level = after.level;
      this.game++;
      this.running = true;
      this.board.openOnline(after, this.mine, this.control);
      this.rename();
      this.changed();
    } else if (replay || played >= no) this.board.jump(after);
    else this.board.remoteStep({ move, after, events });
  }

  live(d: unknown) {
    const seen = readAiming(d);
    if (!seen || !this.running || seen.no !== this.played) return;
    this.board.remoteAiming({ s: seen.s, aim: seen.aim });
  }

  end() {
    this.played = -1;
    // A result stays on screen.
    if (!this.over) this.close();
  }

  // ── The lobby ──────────────────────────────────────────────────────────────

  /** The game being played. */
  get table() {
    const { level, seats, mine } = this;
    return { level, seats, mine };
  }

  /** Asks for a colour. */
  paint(color: number) {
    this.act({ a: 'paint', c: color });
  }

  /** Starts a game with everyone in the room and some computers. */
  start(level: MadLevel, computers: number) {
    const people = this.players.flatMap((p, i) => (p ? [i] : []));
    const free = this.players.flatMap((p, i) => (p ? [] : [i])).slice(0, computers);
    if (people.length + free.length < MIN_PLAYERS) return;
    const players: MadPlayer[] = [
      ...people.map((i) => ({
        name: this.players[i]!.name,
        color: this.colors[i]!,
        computer: false,
      })),
      ...free.map((i, b) => ({
        name: defaultName(b + 1, true),
        color: this.colors[i]!,
        computer: true,
      })),
    ];
    this.seats = [...people, ...free.map(() => -1)];
    const seed = 1 + Math.floor(Math.random() * 2147483645);
    this.record({ move: null, after: new Madness(players, level, seed).save(), events: [] });
  }

  /** Back to the lobby after a game. */
  close() {
    this.running = false;
    this.over = false;
    this.changed();
  }

  private record(step: MadStep | { move: null; after: MadState; events: MadEvent[] }) {
    const { seats, colors } = this;
    const no = ++this.played;
    this.act({ a: 'step', no, seats, colors, ...step }, true, no);
  }

  private get mine() {
    return this.seats.indexOf(this.seat);
  }

  /** Whether somebody can play for themselves. */
  private present(seat: Seat) {
    if (!this.players[seat]) return false;
    const since = this.since[seat] ?? null;
    return since === null || this.now() - since < AWAY_MS;
  }

  private readonly control: Controls = (player, waited) => {
    const seat = this.seats[player]!;
    if (seat === this.seat) return 'here';
    const patience = seat >= 0 && this.present(seat) ? SLOW_TURN : 0;
    if (waited < patience) return 'away';
    // One device plays for the computers and for whoever has gone. If it has gone to sleep,
    // the next one steps in.
    const drivers = this.players.flatMap((p, i) => (p && this.here[i] && i !== seat ? [i] : []));
    const turn = drivers.indexOf(this.seat);
    return turn >= 0 && turn * STEP_IN <= waited - patience ? 'bot' : 'away';
  };

  /** A friend who joins plays on for somebody who has left. */
  private rename() {
    if (this.running)
      this.board.rename(this.seats.map((s) => (s < 0 ? null : (this.players[s]?.name ?? null))));
  }

  private changed() {
    const { game, running, mine, seats, colors } = this;
    this.onChange({ game, running, mine, seats, colors });
  }
}
