import type { RoomEntry, Seat } from '@frontier/shared/rooms';
import type { RoomPlay } from '../../online/roomStore';
import type { Color } from '@frontier/shared/chess';

/** What online chess records in the room. */
type Act =
  /** Seat `w` plays white. Always the first entry of a game. */
  | { a: 'start'; w: Seat }
  | { a: 'move'; m: [from: number, to: number, promo: number] }
  | { a: 'resign' }
  /** This player wants a rematch. */
  | { a: 'again' };

/** The parts of ChessGame an online game drives. */
export interface ChessTable {
  onMove: ((from: number, to: number, promo: number) => void) | null;
  startOnline(human: Color): void;
  remoteMove(side: Color, from: number, to: number, promo: number, quiet: boolean): boolean;
  sync(): void;
  remoteResign(side: Color): void;
  /** The room is gone: an unfinished game goes with it, a result stays on screen. */
  endOnline(): void;
}

function readAct(d: unknown): Act | null {
  if (typeof d !== 'object' || d === null) return null;
  const { a, w, m } = d as { a?: unknown; w?: unknown; m?: unknown };
  if (a === 'start') return w === 0 || w === 1 ? { a, w } : null;
  if (a === 'resign' || a === 'again') return { a };
  if (a !== 'move' || !Array.isArray(m) || m.length !== 3) return null;
  return m.every((v) => Number.isInteger(v)) ? { a, m: m as [number, number, number] } : null;
}

/**
 * Plays chess through a room. Both devices apply the same list of actions in the same order
 * and check every move against the rules, so their boards always agree.
 */
export class OnlineChess implements RoomPlay {
  private seat: Seat = 0;
  private white: Seat = 0;
  private started = false;
  /** Moves already made on this board that the room has yet to confirm. */
  private ahead = 0;
  private votes: [boolean, boolean] = [false, false];
  /** Missed moves have been applied but not shown. */
  private stale = false;

  constructor(
    private readonly table: ChessTable,
    private readonly act: (d: Act, reset?: boolean) => void,
    /** Who has asked for a rematch, for the result screen. */
    private readonly onVotes: (mine: boolean, theirs: boolean) => void,
  ) {
    table.onMove = (from, to, promo) => {
      this.ahead++;
      this.act({ a: 'move', m: [from, to, promo] });
    };
  }

  begin(seat: Seat) {
    if (this.started) this.end();
    this.seat = seat;
    this.started = false;
    this.ahead = 0;
    this.vote([false, false]);
  }

  /** The host deals the first game; whose room it is plays white. */
  ready() {
    if (this.stale) this.table.sync();
    this.stale = false;
    if (this.seat === 0 && !this.started) this.deal(0);
  }

  entry(e: RoomEntry, replay: boolean) {
    const d = readAct(e.d);
    if (!d) return;
    const color = e.seat === this.white ? 'w' : 'b';
    switch (d.a) {
      case 'start':
        if (e.seat !== 0) return;
        this.started = true;
        this.white = d.w;
        this.ahead = 0;
        this.vote([false, false]);
        this.table.startOnline(this.seat === d.w ? 'w' : 'b');
        break;
      case 'move':
        if (e.seat === this.seat && this.ahead > 0) this.ahead--;
        else {
          this.table.remoteMove(color, ...d.m, replay);
          if (replay) this.stale = true;
        }
        break;
      case 'resign':
        this.table.remoteResign(color);
        break;
      case 'again': {
        const votes: [boolean, boolean] = [...this.votes];
        votes[e.seat] = true;
        this.vote(votes);
        // Colours swap for the rematch.
        if (votes[0] && votes[1] && this.seat === 0) this.deal(this.white === 0 ? 1 : 0);
        break;
      }
    }
  }

  end() {
    this.started = false;
    this.ahead = 0;
    this.vote([false, false]);
    this.table.endOnline();
  }

  resign() {
    this.act({ a: 'resign' });
  }

  again() {
    if (!this.votes[this.seat]) this.act({ a: 'again' });
  }

  private deal(white: Seat) {
    this.started = true;
    this.act({ a: 'start', w: white }, true);
  }

  private vote(votes: [boolean, boolean]) {
    this.votes = votes;
    this.onVotes(votes[this.seat]!, votes[this.seat === 0 ? 1 : 0]);
  }
}
