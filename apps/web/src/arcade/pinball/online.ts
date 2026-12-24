import type { RoomEntry, Seat } from '@frontier/shared/rooms';
import type { RoomPlay } from '../../online/roomStore';
import { BALLS, type Progress } from './sim';
import { HEIGHT, WIDTH } from './table';

/** What online pinball records in the room. */
type Act =
  | { a: 'start' }
  /** The sender has lost a ball: their score, and the ball they play next. */
  | { a: 'ball'; s: number; n: number }
  | { a: 'again' };

/** A player's table as the other one sees it, sent several times a second. */
export interface TableView {
  score: number;
  ball: number;
  balls: { x: number; y: number }[];
  flippers: [boolean, boolean];
}

/** The same in the room's short form: score, ball, x and y of each ball, flippers. */
interface Wire {
  s: number;
  n: number;
  b: number[];
  f: number;
}

/** The parts of PinballGame an online game drives. */
export interface PinballTable {
  onBall: ((mine: Progress) => void) | null;
  onView: ((view: TableView) => void) | null;
  startOnline(mine: Progress, theirs: Progress): void;
  friendBall(theirs: Progress): void;
  friendView(view: TableView): void;
  /** The room is gone: an unfinished game goes with it, a result stays on screen. */
  endOnline(): void;
}

const NEW: Progress = { score: 0, ball: 1 };
const MAX_SCORE = 1e10;

const isScore = (v: unknown): v is number =>
  Number.isSafeInteger(v) && (v as number) >= 0 && (v as number) < MAX_SCORE;

function readAct(d: unknown): Act | null {
  if (typeof d !== 'object' || d === null) return null;
  const { a, s, n } = d as { a?: unknown; s?: unknown; n?: unknown };
  if (a === 'start' || a === 'again') return { a };
  if (a !== 'ball' || !isScore(s)) return null;
  if (!Number.isInteger(n) || (n as number) < 2 || (n as number) > BALLS + 1) return null;
  return { a, s, n: n as number };
}

export function writeView(v: TableView): Wire {
  return {
    s: v.score,
    n: v.ball,
    b: v.balls.flatMap((b) => [Math.round(b.x), Math.round(b.y)]),
    f: (v.flippers[0] ? 1 : 0) + (v.flippers[1] ? 2 : 0),
  };
}

export function readView(d: unknown): TableView | null {
  if (typeof d !== 'object' || d === null) return null;
  const { s, n, b, f } = d as Partial<Record<keyof Wire, unknown>>;
  if (!isScore(s) || !Number.isInteger(n) || !Array.isArray(b) || b.length > 12) return null;
  const balls: TableView['balls'] = [];
  for (let i = 0; i + 1 < b.length; i += 2) {
    const x = Number(b[i]);
    const y = Number(b[i + 1]);
    if (x >= 0 && x <= WIDTH && y >= 0 && y <= HEIGHT + 100) balls.push({ x, y });
  }
  const bits = Number(f) || 0;
  return {
    score: s,
    ball: Math.min(BALLS + 1, Math.max(1, n as number)),
    balls,
    flippers: [(bits & 1) > 0, (bits & 2) > 0],
  };
}

/**
 * Plays pinball through a room. Both players have a table of their own and play at the same
 * time, so there is nothing to keep in step: each reports every ball lost, which also lets a
 * reloaded page carry on, and shows the other its table live. The higher score wins.
 */
export class OnlinePinball implements RoomPlay {
  private seat: Seat = 0;
  private started = false;
  private mine = NEW;
  private theirs = NEW;
  private votes: [boolean, boolean] = [false, false];

  constructor(
    private readonly table: PinballTable,
    private readonly act: (d: Act, reset?: boolean) => void,
    live: (d: Wire) => void,
    /** Who has asked for a rematch, for the result screen. */
    private readonly onVotes: (mine: boolean, theirs: boolean) => void,
  ) {
    table.onBall = (mine) => {
      this.mine = mine;
      this.act({ a: 'ball', s: mine.score, n: mine.ball });
    };
    table.onView = (view) => live(writeView(view));
  }

  begin(seat: Seat) {
    if (this.started) this.end();
    this.seat = seat;
    this.started = false;
    this.vote([false, false]);
  }

  ready() {
    if (this.seat === 0 && !this.started) this.deal();
  }

  entry(e: RoomEntry) {
    const d = readAct(e.d);
    if (!d) return;
    switch (d.a) {
      case 'start':
        if (e.seat !== 0) return;
        this.started = true;
        this.mine = NEW;
        this.theirs = NEW;
        this.vote([false, false]);
        this.table.startOnline(this.mine, this.theirs);
        break;
      case 'ball': {
        const now: Progress = { score: d.s, ball: d.n };
        if (e.seat !== this.seat) {
          if (d.n <= this.theirs.ball) return;
          this.theirs = now;
          this.table.friendBall(now);
        } else if (d.n > this.mine.ball) {
          // A reloaded page: carry on with the next ball.
          this.mine = now;
          this.table.startOnline(this.mine, this.theirs);
        }
        break;
      }
      case 'again': {
        const votes: [boolean, boolean] = [...this.votes];
        votes[e.seat] = true;
        this.vote(votes);
        if (votes[0] && votes[1] && this.seat === 0) this.deal();
        break;
      }
    }
  }

  live(d: unknown) {
    const view = this.started ? readView(d) : null;
    if (view) this.table.friendView(view);
  }

  end() {
    this.started = false;
    this.vote([false, false]);
    this.table.endOnline();
  }

  again() {
    if (!this.votes[this.seat]) this.act({ a: 'again' });
  }

  private deal() {
    this.started = true;
    this.act({ a: 'start' }, true);
  }

  private vote(votes: [boolean, boolean]) {
    this.votes = votes;
    this.onVotes(votes[this.seat]!, votes[this.seat === 0 ? 1 : 0]);
  }
}
