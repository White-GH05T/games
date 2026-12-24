import type { MadAct, MadTable, MadView } from '@frontier/shared/madness-chess';
import type { RoomPlay } from '../../../online/roomStore';

/** What a player asks the server for: something in the game, or another game after it. */
type Ask = MadAct | { a: 'again' };

/** The parts of MadnessChessGame an online game drives. */
export interface OnlineBoard {
  /** Called with everything the player on this device does. */
  onAct: ((act: MadAct) => void) | null;
  /** The game as the server sees it now. `fresh` means it is a different game. */
  receive(view: MadView, fresh: boolean): void;
  /** The room is gone: an unfinished game goes with it, a result stays on screen. */
  endOnline(): void;
}

/**
 * Plays Madness Chess through a room. The server has the only real game; this device sends it
 * what the player wants and shows whatever comes back.
 */
export class OnlineMadnessChess implements RoomPlay {
  private id: string | null = null;
  private asked = false;

  constructor(
    private readonly board: OnlineBoard,
    private readonly ask: (d: Ask) => void,
    /** Who has asked for a rematch, for the result screen. */
    private readonly onVotes: (mine: boolean, theirs: boolean) => void,
  ) {
    board.onAct = (act) => this.ask(act);
  }

  begin() {
    if (this.id !== null) this.end();
  }

  // The server begins the game by itself, and nothing about it goes through the shared list.
  ready() {}
  entry() {}

  state(d: unknown) {
    const { id, view, again } = d as MadTable;
    const fresh = id !== this.id;
    this.id = id;
    this.vote(again.mine, again.theirs);
    this.board.receive(view, fresh);
  }

  end() {
    this.id = null;
    this.vote(false, false);
    this.board.endOnline();
  }

  again() {
    if (this.asked) return;
    this.vote(true, false);
    this.ask({ a: 'again' });
  }

  private vote(mine: boolean, theirs: boolean) {
    this.asked = mine;
    this.onVotes(mine, theirs);
  }
}
