import type { Color } from '@frontier/shared/chess';
import {
  MadnessChess,
  other,
  readAct,
  type MadAct,
  type MadTable,
} from '@frontier/shared/madness-chess';
import type { Seat } from '@frontier/shared/rooms';

/** A game of Madness Chess as the room keeps it: enough to play it again from the start. */
export interface MadnessRecord {
  id: string;
  /** The seat that plays White. */
  white: Seat;
  acts: { by: Color; act: MadAct }[];
  /** The seats that have asked for a rematch. */
  again: Seat[];
}

export const newMadness = (id: string, white: Seat): MadnessRecord => ({
  id,
  white,
  acts: [],
  again: [],
});

/**
 * Runs a game of Madness Chess for the room. Only the server knows all the coins: it checks
 * everything the players ask for and `state` is all either of them ever hears.
 */
export class MadnessReferee {
  private readonly game = new MadnessChess();

  constructor(readonly record: MadnessRecord) {
    for (const { by, act } of record.acts) this.game.act(by, act);
  }

  /** Does what a player asks, if the rules allow it. */
  act(seat: Seat, d: unknown) {
    const { record } = this;
    if (this.game.phase === 'over') {
      const again = (d as { a?: unknown } | null)?.a === 'again';
      if (again && !record.again.includes(seat)) record.again.push(seat);
      return;
    }
    const by = this.colorOf(seat);
    const act = readAct(d);
    if (act && this.game.act(by, act)) record.acts.push({ by, act });
  }

  /** Both players want another game. */
  get rematch(): boolean {
    return this.record.again.length === 2;
  }

  /** What the player in this seat may know. */
  state(seat: Seat): MadTable {
    const { id, again } = this.record;
    return {
      id,
      view: this.game.view(this.colorOf(seat)),
      again: { mine: again.includes(seat), theirs: again.some((s) => s !== seat) },
    };
  }

  private colorOf(seat: Seat): Color {
    return seat === this.record.white ? 'w' : other('w');
  }
}
