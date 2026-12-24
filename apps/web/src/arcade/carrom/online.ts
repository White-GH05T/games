import type { RoomEntry, Seat } from '@frontier/shared/rooms';
import type { RoomPlay } from '../../online/roomStore';
import { BASELINE_MAX, BASELINE_MIN, type Side } from './physics';
import { readShot, type OnlineShot, type TableState } from './table';

/** What online carrom records in the room. Seat `w` plays white, who breaks. */
type Act =
  | { a: 'start'; w: Seat }
  /** Holds the whole table afterwards, so it replaces everything before it. */
  | ({ a: 'shot'; w: Seat } & OnlineShot)
  | { a: 'again' };

/** Where the shooter's striker is and how they are aiming, for the other player to watch. */
export interface Aiming {
  x: number;
  aim: { angle: number; power: number } | null;
}

/** The parts of CarromGame an online game drives. */
export interface CarromTable {
  onShot: ((shot: OnlineShot) => void) | null;
  onAiming: ((aiming: Aiming) => void) | null;
  startOnline(mine: Side, state?: TableState): void;
  remoteShot(shot: OnlineShot): void;
  remoteAiming(aiming: Aiming): void;
  /** The room is gone: an unfinished game goes with it, a result stays on screen. */
  endOnline(): void;
}

const isSeat = (v: unknown): v is Seat => v === 0 || v === 1;

function readAct(d: unknown): Act | null {
  if (typeof d !== 'object' || d === null) return null;
  const { a, w } = d as { a?: unknown; w?: unknown };
  if (a === 'again') return { a };
  if (!isSeat(w)) return null;
  if (a === 'start') return { a, w };
  const shot = a === 'shot' ? readShot(d) : null;
  return shot && { a: 'shot', w, ...shot };
}

function readAiming(d: unknown): Aiming | null {
  if (typeof d !== 'object' || d === null) return null;
  const { x, aim } = d as { x?: unknown; aim?: unknown };
  if (typeof x !== 'number' || !(x >= BASELINE_MIN && x <= BASELINE_MAX)) return null;
  if (typeof aim !== 'object' || aim === null) return { x, aim: null };
  const { angle, power } = aim as { angle?: unknown; power?: unknown };
  if (typeof angle !== 'number' || typeof power !== 'number') return { x, aim: null };
  return Number.isFinite(angle) && power >= 0 && power <= 1
    ? { x, aim: { angle, power } }
    : { x, aim: null };
}

/**
 * Plays carrom through a room. The shooter's device decides how each shot ends and sends the
 * result along with the shot; the other device plays the same shot and finishes on exactly
 * that result, so the tables never drift apart.
 */
export class OnlineCarrom implements RoomPlay {
  private seat: Seat = 0;
  private white: Seat = 0;
  private started = false;
  private turn: Side = 'white';
  /** Shots already played on this board that the room has yet to confirm. */
  private ahead = 0;
  private votes: [boolean, boolean] = [false, false];

  constructor(
    private readonly table: CarromTable,
    private readonly act: (d: Act, reset?: boolean) => void,
    live: (d: Aiming) => void,
    /** Who has asked for a rematch, for the result screen. */
    private readonly onVotes: (mine: boolean, theirs: boolean) => void,
  ) {
    table.onShot = (shot) => {
      this.ahead++;
      this.act({ a: 'shot', w: this.white, ...shot }, true);
    };
    table.onAiming = live;
  }

  begin(seat: Seat) {
    if (this.started) this.end();
    this.seat = seat;
    this.started = false;
    this.ahead = 0;
    this.vote([false, false]);
  }

  ready() {
    if (this.seat === 0 && !this.started) this.deal(0);
  }

  entry(e: RoomEntry, replay: boolean) {
    const d = readAct(e.d);
    if (!d) return;
    switch (d.a) {
      case 'start':
        if (e.seat !== 0) return;
        this.started = true;
        this.white = d.w;
        this.turn = 'white';
        this.ahead = 0;
        this.vote([false, false]);
        this.table.startOnline(this.mine());
        break;
      case 'shot':
        if (e.seat === this.seat && this.ahead > 0) this.ahead--;
        else if (!this.started) {
          // A reloaded page: carry on from the table as it stands.
          this.started = true;
          this.white = d.w;
          this.table.startOnline(this.mine(), d.after);
        } else if (d.w !== this.white || this.turn !== this.side(e.seat)) return;
        else if (replay) this.table.startOnline(this.mine(), d.after);
        else this.table.remoteShot(d);
        this.turn = d.after.turn;
        break;
      case 'again': {
        const votes: [boolean, boolean] = [...this.votes];
        votes[e.seat] = true;
        this.vote(votes);
        // The other player breaks in the rematch.
        if (votes[0] && votes[1] && this.seat === 0) this.deal(this.white === 0 ? 1 : 0);
        break;
      }
    }
  }

  live(d: unknown) {
    const aiming = readAiming(d);
    if (aiming && this.started && this.turn !== this.mine()) this.table.remoteAiming(aiming);
  }

  end() {
    this.started = false;
    this.ahead = 0;
    this.vote([false, false]);
    this.table.endOnline();
  }

  again() {
    if (!this.votes[this.seat]) this.act({ a: 'again' });
  }

  private deal(white: Seat) {
    this.started = true;
    this.act({ a: 'start', w: white }, true);
  }

  private side(seat: Seat): Side {
    return seat === this.white ? 'white' : 'black';
  }

  private mine(): Side {
    return this.side(this.seat);
  }

  private vote(votes: [boolean, boolean]) {
    this.votes = votes;
    this.onVotes(votes[this.seat]!, votes[this.seat === 0 ? 1 : 0]);
  }
}
