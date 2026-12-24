/**
 * Madness Chess: chess with money. Every piece has a hidden worth in coins, pieces that move a
 * lot get frustrated and can be bribed, and squares can be broken.
 *
 * This is the only place that knows the rules. Two players on one device, the computer and the
 * online server all play through `MadnessChess`, and whoever looks at a game sees it through
 * `view`, which leaves out everything the other player keeps secret.
 */
import {
  BROKEN,
  Chess,
  KING,
  PAWN,
  QUEEN,
  sideOf,
  squareName,
  type Color,
  type Move,
  type Status,
} from './chess.js';

/** What each player splits between their pieces; the rest goes into storage. */
export const COINS = 250;
/** Every piece but the king gets at least this much. */
export const MIN_WORTH = 5;
/** How much of a piece's patience one move uses up. */
export const PATIENCE = 5;
export const BREAK_COST = 20;
export const MAX_BREAKS = 3;

/** A split lists the back row from the a-file to the h-file, then the pawns: 16 amounts. */
export const SPLIT_SIZE = 16;
/** The king's place in a split. It always gets 0. */
export const SPLIT_KING = 4;

export type MadAct =
  | { a: 'split'; coins: readonly number[] }
  /** `rage` makes this the first of two moves in one turn. */
  | { a: 'move'; from: number; to: number; promo?: number; rage?: boolean }
  | { a: 'donate'; sq: number; coins: number }
  | { a: 'bribe'; sq: number; coins: number }
  /** Offers to buy an enemy piece; the other player then answers. */
  | { a: 'offer'; sq: number; coins: number }
  | { a: 'answer'; yes: boolean }
  | { a: 'break'; sq: number }
  | { a: 'resign' };

/** What happened, for showing it. Holds nothing secret, apart from donations: see `seenBy`. */
export type MadEvent =
  | { t: 'split'; by: Color }
  | { t: 'resign'; by: Color }
  | { t: 'move'; by: Color; move: Move; san: string; rage: boolean }
  | { t: 'donate'; by: Color; sq: number }
  | { t: 'bribe'; by: Color; sq: number; piece: number; ok: boolean }
  | { t: 'offer'; by: Color; sq: number; piece: number; coins: number }
  /** The answer to an offer. `by` made the offer. */
  | { t: 'buy'; by: Color; sq: number; piece: number; coins: number; ok: boolean }
  | { t: 'break'; by: Color; sq: number };

export type MadPhase = 'split' | 'playing' | 'over';
export type RageState = 'locked' | 'ready' | 'used';

export interface Offer {
  by: Color;
  sq: number;
  coins: number;
}

/** What a player got with their latest capture or takeover. */
export interface Gain {
  /** The piece as it was, in its old colour. */
  piece: number;
  coins: number;
}

interface Purse {
  ready: boolean;
  storage: number;
  rage: RageState;
  breaks: number;
  gain: Gain | null;
}

/** What one player may know about a game. */
export interface MadView {
  me: Color;
  phase: MadPhase;
  /** The position, with the castling and en passant rights the board alone doesn't show. */
  fen: string;
  turn: Color;
  /** Who has to act now: the player to move, or the one who has an offer to answer. */
  actor: Color;
  board: number[];
  /** How often each piece has moved since it joined its side. */
  moved: number[];
  /** Pieces playing for the side they didn't start on. */
  turned: boolean[];
  /** The worth of my pieces; null for everything else. */
  worth: (number | null)[];
  /** Which of my pieces could be bribed. */
  frustrated: boolean[];
  storage: number;
  gain: Gain | null;
  /** I have already donated this turn. */
  donated: boolean;
  /** An offer has been made this turn. */
  offered: boolean;
  offer: Offer | null;
  /** The second move of a rage is still to come. */
  raging: boolean;
  ready: Record<Color, boolean>;
  rage: Record<Color, RageState>;
  breaks: Record<Color, number>;
  check: boolean;
  status: Status;
  winner: Color | null;
  resigned: boolean;
  log: MadEvent[];
}

/** What the room server tells one player about an online game. */
export interface MadTable {
  /** Names this game, so a rematch isn't taken for more of the last one. */
  id: string;
  view: MadView;
  /** Who has asked for a rematch. */
  again: { mine: boolean; theirs: boolean };
}

export const other = (c: Color): Color => (c === 'w' ? 'b' : 'w');
const signOf = (c: Color) => (c === 'w' ? 1 : -1);

/** Where the piece at place `i` of a split stands when the game starts. */
export function homeSquare(color: Color, i: number): number {
  return color === 'w' ? i : i < 8 ? 56 + i : 40 + i;
}

const amount = (n: number) => Number.isInteger(n) && n > 0;
const square = (n: number) => Number.isInteger(n) && n >= 0 && n < 64;

/** Reads an action sent by a browser, or null if it isn't one. The rules may still refuse it. */
export function readAct(d: unknown): MadAct | null {
  if (typeof d !== 'object' || d === null) return null;
  const { a, coins, from, to, promo, rage, sq, yes } = d as Record<string, unknown>;
  const whole = (v: unknown): v is number => Number.isSafeInteger(v);
  const onBoard = (v: unknown): v is number => whole(v) && square(v);
  switch (a) {
    case 'split':
      return Array.isArray(coins) && coins.length === SPLIT_SIZE && coins.every(whole)
        ? { a, coins: [...coins] }
        : null;
    case 'move':
      return onBoard(from) && onBoard(to)
        ? { a, from, to, promo: whole(promo) ? promo : 0, rage: rage === true }
        : null;
    case 'donate':
    case 'bribe':
    case 'offer':
      return onBoard(sq) && whole(coins) ? { a, sq, coins } : null;
    case 'break':
      return onBoard(sq) ? { a, sq } : null;
    case 'answer':
      return typeof yes === 'boolean' ? { a, yes } : null;
    case 'resign':
      return { a };
    default:
      return null;
  }
}

/** Why a split is not allowed, or null if it is. */
export function splitProblem(coins: readonly number[]): string | null {
  if (coins.length !== SPLIT_SIZE) return 'A split has 16 amounts.';
  let total = 0;
  for (let i = 0; i < SPLIT_SIZE; i++) {
    const n = coins[i]!;
    if (i === SPLIT_KING) {
      if (n !== 0) return 'The king gets no coins.';
      continue;
    }
    if (!Number.isInteger(n) || n < MIN_WORTH) return `Every piece needs at least ${MIN_WORTH}.`;
    total += n;
  }
  return total > COINS ? `That is more than ${COINS} coins.` : null;
}

/** The actions that need a square. */
export type Tool = 'bribe' | 'offer' | 'donate' | 'break';

/** The squares the player to move could move a piece to now, captures included. */
export function reach(chess: Chess): Set<number> {
  return new Set(chess.moves().map((m) => m.to));
}

/**
 * The squares an action can be used on now, whatever it costs. Bribes and broken squares need
 * contact: one of the player's own pieces must be able to get there with a normal move.
 * Everything here is public.
 */
export function toolSquares(chess: Chess, tool: Tool): number[] {
  const { board, side } = chess;
  const squares = Array.from(board.keys());
  if (tool === 'break') {
    const near = reach(chess);
    return squares.filter((sq) => board[sq] === 0 && near.has(sq) && !besideKing(chess, sq));
  }
  const wanted = tool === 'donate' ? side : -side;
  const near = tool === 'bribe' ? reach(chess) : null;
  return squares.filter((sq) => {
    const p = board[sq]!;
    return sideOf(p) === wanted && Math.abs(p) !== KING && (!near || near.has(sq));
  });
}

function besideKing(chess: Chess, sq: number): boolean {
  return [1, -1].some((side) => {
    const k = chess.kingSquare(side);
    return Math.abs((k & 7) - (sq & 7)) <= 1 && Math.abs((k >> 3) - (sq >> 3)) <= 1;
  });
}

/** Whether `color` may be told about an event. */
export function seenBy(e: MadEvent, color: Color): boolean {
  return e.t !== 'donate' || e.by === color;
}

export class MadnessChess {
  readonly chess: Chess;
  phase: MadPhase = 'split';
  private readonly worth: number[] = new Array<number>(64).fill(0);
  private readonly moved: number[] = new Array<number>(64).fill(0);
  private readonly turned: boolean[] = new Array<boolean>(64).fill(false);
  private readonly purses: Record<Color, Purse>;
  private donated = false;
  private offered = false;
  private raging = false;
  private offer: Offer | null = null;
  private resigned: Color | null = null;
  private status: Status = 'playing';
  private readonly log: MadEvent[] = [];

  /** Starts with both players still to split their coins. */
  constructor(fen?: string) {
    this.chess = new Chess(fen);
    const purse = (): Purse => ({
      ready: false,
      storage: 0,
      rage: 'locked',
      breaks: 0,
      gain: null,
    });
    this.purses = { w: purse(), b: purse() };
  }

  /**
   * A game already under way from any position, for tests and puzzles. `worth` gives the coins
   * on each occupied square by name, e.g. `{ e4: 12 }`; the rest are worth the minimum.
   */
  static at(
    fen: string,
    storage: Record<Color, number>,
    worth: Record<string, number> = {},
    moved: Record<string, number> = {},
  ): MadnessChess {
    const game = new MadnessChess(fen);
    for (let sq = 0; sq < 64; sq++) {
      if (sideOf(game.chess.board[sq]!) === 0 || game.isKing(sq)) continue;
      game.worth[sq] = worth[squareName(sq)] ?? MIN_WORTH;
      game.moved[sq] = moved[squareName(sq)] ?? 0;
    }
    for (const c of ['w', 'b'] as const) {
      game.purses[c].storage = storage[c];
      game.purses[c].ready = true;
    }
    game.phase = 'playing';
    game.judge();
    return game;
  }

  /**
   * The game as far as one player knows it. The other player's coins are missing, so this can
   * tell what `view.me` may do and what most of it leads to, but not whether a bribe works or
   * what a captured piece was worth. For that, ask whoever has the real game.
   */
  static known(view: MadView): MadnessChess {
    const game = new MadnessChess(view.fen);
    for (let sq = 0; sq < 64; sq++) {
      game.worth[sq] = view.worth[sq] ?? 0;
      game.moved[sq] = view.moved[sq]!;
      game.turned[sq] = view.turned[sq]!;
    }
    for (const c of ['w', 'b'] as const)
      Object.assign(game.purses[c], {
        ready: view.ready[c],
        rage: view.rage[c],
        breaks: view.breaks[c],
      });
    Object.assign(game.purses[view.me], { storage: view.storage, gain: view.gain });
    game.phase = view.phase;
    game.donated = view.donated;
    game.offered = view.offered;
    game.raging = view.raging;
    game.offer = view.offer;
    game.resigned = view.resigned && view.winner ? other(view.winner) : null;
    game.status = view.status;
    game.log.push(...view.log);
    return game;
  }

  get turn(): Color {
    return this.chess.turn;
  }

  get actor(): Color {
    return this.offer ? other(this.turn) : this.turn;
  }

  get winner(): Color | null {
    if (this.resigned) return other(this.resigned);
    return this.status === 'checkmate' ? other(this.turn) : null;
  }

  private isKing(sq: number) {
    return Math.abs(this.chess.board[sq]!) === KING;
  }

  /** The piece has moved more often than its worth pays for. */
  private frustrated(sq: number): boolean {
    const piece = this.chess.board[sq]!;
    if (sideOf(piece) === 0 || this.isKing(sq)) return false;
    return this.moved[sq]! * PATIENCE > this.worth[sq]!;
  }

  /** The chess moves allowed now. The first move of a rage must not give check. */
  moves(from?: number, rage = false): Move[] {
    if (this.phase !== 'playing' || this.offer) return [];
    const moves = this.chess.moves(from);
    if (!rage) return moves;
    if (this.raging || this.purses[this.turn].rage !== 'ready') return [];
    return moves.filter((m) => {
      this.chess.make(m);
      const check = this.chess.inCheck();
      this.chess.unmake();
      return !check;
    });
  }

  /** Why `by` can't do this now, in words for the player, or null if they can. */
  problem(by: Color, act: MadAct): string | null {
    const purse = this.purses[by];
    if (act.a === 'split') {
      if (this.phase !== 'split' || purse.ready) return 'The coins are already split.';
      return splitProblem(act.coins);
    }
    if (this.phase !== 'playing') return 'The game is not running.';
    if (act.a === 'resign') return null;
    if (by !== this.actor) return "It is the other player's turn.";
    if (act.a === 'answer') return this.offer ? null : 'There is no offer to answer.';
    if (this.offer) return 'Answer the offer first.';

    if (act.a === 'move') {
      if (act.rage) {
        const why = this.cannotStart(by, 'rage');
        if (why) return why;
      }
      if (this.find(act)) return null;
      return act.rage && this.moves(act.from).some((m) => m.to === act.to)
        ? "The first move of a rage can't give check."
        : "That piece can't move there.";
    }

    const why = this.cannotStart(by, act.a);
    if (why) return why;
    if (!square(act.sq)) return 'Pick a square on the board.';
    const side = sideOf(this.chess.board[act.sq]!);
    if (act.a === 'break') {
      if (this.chess.board[act.sq] !== 0) return 'Only an empty square can be broken.';
      if (besideKing(this.chess, act.sq)) return "Squares next to a king can't be broken.";
      if (!reach(this.chess).has(act.sq)) return 'None of your pieces can reach that square.';
      return purse.storage < BREAK_COST ? `Breaking a square costs ${BREAK_COST} coins.` : null;
    }
    const wanted = act.a === 'donate' ? signOf(by) : -signOf(by);
    if (side !== wanted)
      return act.a === 'donate' ? 'Pick one of your own pieces.' : 'Pick an enemy piece.';
    if (this.isKing(act.sq))
      return act.a === 'donate' ? 'The king needs no coins.' : "A king can't be bought or bribed.";
    if (act.a === 'bribe' && !reach(this.chess).has(act.sq))
      return 'None of your pieces can reach that piece.';
    if (!amount(act.coins)) return 'Pay at least 1 coin.';
    return act.coins > purse.storage ? "You don't have that many coins in storage." : null;
  }

  /**
   * Why `by` can't begin this kind of action now, whatever the square or the amount. Uses only
   * what both players know, so it can be shown to anyone.
   */
  cannotStart(by: Color, a: 'rage' | Tool): string | null {
    if (this.phase !== 'playing' || by !== this.actor || this.offer) return 'Not now.';
    const purse = this.purses[by];
    if (a === 'donate') return this.donated ? 'You can donate once per turn.' : null;
    if (this.raging) return 'Make your second rage move first.';
    if (a === 'rage') {
      if (purse.rage === 'used') return 'You can rage once per game.';
      if (purse.rage === 'locked') return 'Rage unlocks when you lose a piece that is not a pawn.';
      return this.moves(undefined, true).length ? null : 'No move without check to start with.';
    }
    if (this.chess.inCheck()) return 'You are in check: make a chess move.';
    if (a === 'offer' && this.offered) return 'You can make one offer per turn.';
    if (a === 'break' && purse.breaks >= MAX_BREAKS)
      return `You can break ${MAX_BREAKS} squares per game.`;
    if (a === 'bribe' && !this.squares(a).length)
      return 'None of your pieces can reach an enemy piece to bribe.';
    if (a === 'break' && !this.squares(a).length)
      return 'None of your pieces can reach a square to break.';
    return null;
  }

  /** The squares the player to move could use an action on, whatever it costs. */
  squares(tool: Tool): number[] {
    return toolSquares(this.chess, tool);
  }

  private find(act: { from: number; to: number; promo?: number; rage?: boolean }) {
    return this.moves(act.from, act.rage).find(
      (m) => m.to === act.to && (m.promo === 0 || m.promo === (act.promo || QUEEN)),
    );
  }

  /** Does what `by` asks if the rules allow it. Returns what happened, or null if refused. */
  act(by: Color, act: MadAct): MadEvent | null {
    if (this.problem(by, act)) return null;
    const purse = this.purses[by];
    let event: MadEvent;
    switch (act.a) {
      case 'split':
        this.split(by, act.coins);
        return { t: 'split', by };
      case 'resign':
        this.resigned = by;
        this.phase = 'over';
        return { t: 'resign', by };
      case 'move':
        event = this.move(by, this.find(act)!, act.rage === true);
        break;
      case 'donate':
        purse.storage -= act.coins;
        this.worth[act.sq]! += act.coins;
        this.donated = true;
        event = { t: 'donate', by, sq: act.sq };
        break;
      case 'bribe': {
        const piece = this.chess.board[act.sq]!;
        const ok = this.frustrated(act.sq) && act.coins >= this.worth[act.sq]!;
        purse.storage -= act.coins;
        if (ok) {
          this.lose(other(by), piece);
          this.takeOver(by, act.sq);
        }
        event = { t: 'bribe', by, sq: act.sq, piece, ok };
        this.endTurn(false);
        break;
      }
      case 'offer':
        this.offer = { by, sq: act.sq, coins: act.coins };
        this.offered = true;
        return { t: 'offer', by, sq: act.sq, piece: this.chess.board[act.sq]!, coins: act.coins };
      case 'answer': {
        const { by: buyer, sq, coins } = this.offer!;
        event = { t: 'buy', by: buyer, sq, piece: this.chess.board[sq]!, coins, ok: act.yes };
        this.offer = null;
        if (act.yes) {
          this.purses[buyer].storage -= coins;
          purse.storage += coins;
          this.takeOver(buyer, sq);
          this.endTurn(false);
        }
        break;
      }
      case 'break':
        purse.storage -= BREAK_COST;
        purse.breaks++;
        this.chess.smash(act.sq);
        event = { t: 'break', by, sq: act.sq };
        this.endTurn(false);
        break;
    }
    this.log.push(event);
    return event;
  }

  private split(by: Color, coins: readonly number[]) {
    let left = COINS;
    coins.forEach((n, i) => {
      this.worth[homeSquare(by, i)] = n;
      left -= n;
    });
    this.purses[by].storage = left;
    this.purses[by].ready = true;
    if (this.purses.w.ready && this.purses.b.ready) this.phase = 'playing';
  }

  private move(by: Color, m: Move, rage: boolean): MadEvent {
    const { chess } = this;
    const purse = this.purses[by];
    const san = chess.san(m);
    if (m.captured) {
      const sq = m.ep ? m.to - 8 * chess.side : m.to;
      purse.storage += this.worth[sq]!;
      purse.gain = { piece: m.captured, coins: this.worth[sq]! };
      this.lose(other(by), m.captured);
      this.worth[sq] = 0;
      this.moved[sq] = 0;
      this.turned[sq] = false;
    }
    chess.make(m);
    this.carry(m.from, m.to);
    this.moved[m.to]!++;
    if (m.castle) {
      if (m.to > m.from) this.carry(m.from + 3, m.from + 1);
      else this.carry(m.from - 4, m.from - 1);
    }
    if (rage) {
      purse.rage = 'used';
      chess.moveAgain();
      this.raging = chess.moves().length > 0;
      // Nowhere left to go: the second move is lost.
      if (!this.raging) this.endTurn(false);
    } else this.endTurn(true);
    return { t: 'move', by, move: m, san, rage };
  }

  /** The coins, the move count and the mark of a takeover go wherever the piece goes. */
  private carry(from: number, to: number) {
    this.worth[to] = this.worth[from]!;
    this.moved[to] = this.moved[from]!;
    this.turned[to] = this.turned[from]!;
    this.worth[from] = 0;
    this.moved[from] = 0;
    this.turned[from] = false;
  }

  /** `color` lost `piece` against their will, which can unlock their rage. */
  private lose(color: Color, piece: number) {
    const purse = this.purses[color];
    if (Math.abs(piece) !== PAWN && purse.rage === 'locked') purse.rage = 'ready';
  }

  private takeOver(by: Color, sq: number) {
    this.purses[by].gain = { piece: this.chess.board[sq]!, coins: this.worth[sq]! };
    this.chess.convert(sq);
    this.moved[sq] = 0;
    this.turned[sq] = !this.turned[sq];
  }

  private endTurn(movedLast: boolean) {
    if (!movedLast) this.chess.pass();
    this.chess.settle();
    this.donated = false;
    this.offered = false;
    this.raging = false;
    this.judge();
  }

  /** Sees whether the player to move still has a game to play. */
  private judge() {
    const { chess } = this;
    if (chess.moves().length === 0) this.status = chess.inCheck() ? 'checkmate' : 'stalemate';
    else if (chess.half >= 100) this.status = 'fifty-moves';
    else if (chess.repeated) this.status = 'repetition';
    // A single piece can mate next to a broken square, so only bare kings are a sure draw.
    else if (chess.board.every((p) => p === 0 || p === BROKEN || Math.abs(p) === KING))
      this.status = 'insufficient';
    else this.status = 'playing';
    if (this.status !== 'playing') this.phase = 'over';
  }

  /** The game as `me` may see it. */
  view(me: Color): MadView {
    const board = Array.from(this.chess.board);
    const mine = signOf(me);
    const own = (sq: number) => sideOf(board[sq]!) === mine && !this.isKing(sq);
    const both = <T>(pick: (p: Purse) => T): Record<Color, T> => ({
      w: pick(this.purses.w),
      b: pick(this.purses.b),
    });
    const purse = this.purses[me];
    return {
      me,
      phase: this.phase,
      fen: this.chess.fen(),
      turn: this.turn,
      actor: this.actor,
      board,
      moved: [...this.moved],
      turned: [...this.turned],
      worth: this.worth.map((n, sq) => (own(sq) ? n : null)),
      frustrated: board.map((_, sq) => own(sq) && this.frustrated(sq)),
      storage: purse.storage,
      gain: purse.gain,
      donated: this.donated && this.turn === me,
      offered: this.offered,
      offer: this.offer,
      raging: this.raging,
      ready: both((p) => p.ready),
      rage: both((p) => p.rage),
      breaks: both((p) => p.breaks),
      check: this.phase !== 'split' && this.chess.inCheck(),
      status: this.status,
      winner: this.winner,
      resigned: this.resigned !== null,
      log: this.log.filter((e) => seenBy(e, me)),
    };
  }
}
