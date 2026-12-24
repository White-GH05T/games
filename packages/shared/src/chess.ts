/**
 * Chess rules: legal moves (castling, en passant, promotion), check, mate, stalemate and
 * draws. Squares are 0..63 with a1 = 0, h1 = 7, a8 = 56; file = sq & 7, rank = sq >> 3.
 * Pieces are signed: white positive, black negative (1 pawn … 6 king).
 *
 * Shared by normal chess and Madness Chess, on every device and on the server.
 */

export const PAWN = 1;
export const KNIGHT = 2;
export const BISHOP = 3;
export const ROOK = 4;
export const QUEEN = 5;
export const KING = 6;
/** Madness: a broken square. Nothing stands on it or slides over it; knights jump it. */
export const BROKEN = 100;

export type Color = 'w' | 'b';
export type PieceType = 'p' | 'n' | 'b' | 'r' | 'q' | 'k';

export const PIECE_TYPES: readonly PieceType[] = ['p', 'n', 'b', 'r', 'q', 'k'];

export interface Move {
  from: number;
  to: number;
  /** Signed piece that moves. */
  piece: number;
  /** Signed piece captured (0 if none). */
  captured: number;
  /** Piece type to promote to (2..5), or 0. */
  promo: number;
  /** En passant capture; the captured pawn is not on `to`. */
  ep: boolean;
  /** Castling: the rook moves too. */
  castle: boolean;
}

export type Status =
  'playing' | 'checkmate' | 'stalemate' | 'fifty-moves' | 'repetition' | 'insufficient';

interface Undo {
  move: Move;
  castling: number;
  ep: number;
  half: number;
  key: string;
}

const WK = 1;
const WQ = 2;
const BK = 4;
const BQ = 8;

const KNIGHT_STEPS = [
  [1, 2],
  [2, 1],
  [2, -1],
  [1, -2],
  [-1, -2],
  [-2, -1],
  [-2, 1],
  [-1, 2],
] as const;
const KING_STEPS = [
  [1, 0],
  [1, 1],
  [0, 1],
  [-1, 1],
  [-1, 0],
  [-1, -1],
  [0, -1],
  [1, -1],
] as const;
const BISHOP_DIRS = [
  [1, 1],
  [1, -1],
  [-1, 1],
  [-1, -1],
] as const;
const ROOK_DIRS = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
] as const;

export const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

const LETTERS = ' pnbrqk';

export function squareName(sq: number): string {
  return 'abcdefgh'[sq & 7]! + String((sq >> 3) + 1);
}

export function squareOf(name: string): number {
  return (name.charCodeAt(1) - 49) * 8 + (name.charCodeAt(0) - 97);
}

/** 1 for a white piece, -1 for a black one, 0 for an empty or broken square. */
export function sideOf(piece: number): number {
  return piece === BROKEN ? 0 : Math.sign(piece);
}

export function colorOf(piece: number): Color {
  return piece > 0 ? 'w' : 'b';
}

export function typeOf(piece: number): PieceType {
  return LETTERS[Math.abs(piece)] as PieceType;
}

const onBoard = (f: number, r: number) => f >= 0 && f < 8 && r >= 0 && r < 8;

export class Chess {
  readonly board = new Int8Array(64);
  /** 1 for white to move, -1 for black. */
  side = 1;
  castling = 0;
  ep = -1;
  half = 0;
  full = 1;
  private readonly undos: Undo[] = [];
  /** How many times each position (board, side, castling, ep) has occurred. */
  private readonly seen = new Map<string, number>();

  constructor(fen = START_FEN) {
    this.load(fen);
  }

  get turn(): Color {
    return this.side > 0 ? 'w' : 'b';
  }

  get history(): readonly Move[] {
    return this.undos.map((u) => u.move);
  }

  load(fen: string) {
    const [placement = '', side = 'w', castling = '-', ep = '-', half = '0', full = '1'] = fen
      .trim()
      .split(/\s+/);
    this.board.fill(0);
    const rows = placement.split('/');
    for (let i = 0; i < 8; i++) {
      const row = rows[i] ?? '';
      let f = 0;
      const r = 7 - i;
      for (const ch of row) {
        if (ch >= '1' && ch <= '8') {
          f += Number(ch);
          continue;
        }
        if (ch === 'x' && f < 8) this.board[r * 8 + f] = BROKEN;
        const t = LETTERS.indexOf(ch.toLowerCase());
        if (t > 0 && f < 8) this.board[r * 8 + f] = ch === ch.toUpperCase() ? t : -t;
        f++;
      }
    }
    this.side = side === 'b' ? -1 : 1;
    this.castling =
      (castling.includes('K') ? WK : 0) |
      (castling.includes('Q') ? WQ : 0) |
      (castling.includes('k') ? BK : 0) |
      (castling.includes('q') ? BQ : 0);
    this.ep = ep !== '-' && ep.length === 2 ? squareOf(ep) : -1;
    this.half = Number(half) || 0;
    this.full = Number(full) || 1;
    this.undos.length = 0;
    this.seen.clear();
    this.seen.set(this.key(), 1);
  }

  fen(): string {
    const rows: string[] = [];
    for (let r = 7; r >= 0; r--) {
      let row = '';
      let empty = 0;
      for (let f = 0; f < 8; f++) {
        const p = this.board[r * 8 + f]!;
        if (p === 0) {
          empty++;
          continue;
        }
        if (empty) row += String(empty);
        empty = 0;
        const ch = p === BROKEN ? 'x' : LETTERS[Math.abs(p)]!;
        row += p > 0 && p !== BROKEN ? ch.toUpperCase() : ch;
      }
      if (empty) row += String(empty);
      rows.push(row);
    }
    const c =
      (this.castling & WK ? 'K' : '') +
        (this.castling & WQ ? 'Q' : '') +
        (this.castling & BK ? 'k' : '') +
        (this.castling & BQ ? 'q' : '') || '-';
    return `${rows.join('/')} ${this.turn} ${c} ${this.ep >= 0 ? squareName(this.ep) : '-'} ${this.half} ${this.full}`;
  }

  /** Position identity for repetition: everything in the FEN but the move counters. */
  key(): string {
    return this.fen().split(' ').slice(0, 4).join(' ');
  }

  // ── Attacks ────────────────────────────────────────────────────────────────

  /** Whether `sq` is attacked by side `by` (1 white, -1 black). */
  attacked(sq: number, by: number): boolean {
    const b = this.board;
    const f = sq & 7;
    const r = sq >> 3;
    // Pawns: a white pawn attacks upward, so look one rank below for it.
    const pr = r - by;
    if (pr >= 0 && pr < 8) {
      if (f > 0 && b[pr * 8 + f - 1] === by * PAWN) return true;
      if (f < 7 && b[pr * 8 + f + 1] === by * PAWN) return true;
    }
    for (const [df, dr] of KNIGHT_STEPS) {
      const nf = f + df;
      const nr = r + dr;
      if (onBoard(nf, nr) && b[nr * 8 + nf] === by * KNIGHT) return true;
    }
    for (const [df, dr] of KING_STEPS) {
      const nf = f + df;
      const nr = r + dr;
      if (onBoard(nf, nr) && b[nr * 8 + nf] === by * KING) return true;
    }
    for (const [dirs, a, q] of [
      [BISHOP_DIRS, BISHOP, QUEEN],
      [ROOK_DIRS, ROOK, QUEEN],
    ] as const) {
      for (const [df, dr] of dirs) {
        let nf = f + df;
        let nr = r + dr;
        while (onBoard(nf, nr)) {
          const p = b[nr * 8 + nf]!;
          if (p !== 0) {
            if (p === by * a || p === by * q) return true;
            break;
          }
          nf += df;
          nr += dr;
        }
      }
    }
    return false;
  }

  kingSquare(side: number): number {
    return this.board.indexOf(side * KING);
  }

  inCheck(side = this.side): boolean {
    const k = this.kingSquare(side);
    return k >= 0 && this.attacked(k, -side);
  }

  // ── Move generation ────────────────────────────────────────────────────────

  /** All moves that follow piece movement rules, before checking the own king's safety. */
  pseudoMoves(capturesOnly = false): Move[] {
    const out: Move[] = [];
    const b = this.board;
    const s = this.side;
    const add = (from: number, to: number, extra: Partial<Move> = {}) => {
      out.push({
        from,
        to,
        piece: b[from]!,
        captured: b[to]!,
        promo: 0,
        ep: false,
        castle: false,
        ...extra,
      });
    };
    for (let sq = 0; sq < 64; sq++) {
      const p = b[sq]!;
      if (p === 0 || sideOf(p) !== s) continue;
      const t = Math.abs(p);
      const f = sq & 7;
      const r = sq >> 3;
      if (t === PAWN) {
        const fwd = sq + 8 * s;
        const lastRank = s > 0 ? 7 : 0;
        const startRank = s > 0 ? 1 : 6;
        const pushPromo = (from: number, to: number, captured: number) => {
          if (to >> 3 === lastRank)
            for (const promo of [QUEEN, KNIGHT, ROOK, BISHOP]) add(from, to, { captured, promo });
          else add(from, to, { captured });
        };
        if (!capturesOnly && fwd >= 0 && fwd < 64 && b[fwd] === 0) {
          pushPromo(sq, fwd, 0);
          const two = sq + 16 * s;
          if (r === startRank && b[two] === 0) add(sq, two);
        }
        // Promotions are worth searching even in quiet-move-free search.
        if (capturesOnly && fwd >= 0 && fwd < 64 && b[fwd] === 0 && fwd >> 3 === lastRank)
          add(sq, fwd, { promo: QUEEN });
        for (const df of [-1, 1]) {
          const nf = f + df;
          const nr = r + s;
          if (!onBoard(nf, nr)) continue;
          const to = nr * 8 + nf;
          const target = b[to]!;
          if (sideOf(target) === -s) pushPromo(sq, to, target);
          else if (to === this.ep) add(sq, to, { captured: -s * PAWN, ep: true });
        }
        continue;
      }
      if (t === KNIGHT || t === KING) {
        for (const [df, dr] of t === KNIGHT ? KNIGHT_STEPS : KING_STEPS) {
          const nf = f + df;
          const nr = r + dr;
          if (!onBoard(nf, nr)) continue;
          const to = nr * 8 + nf;
          const target = b[to]!;
          if (target === 0 ? !capturesOnly : sideOf(target) === -s) add(sq, to);
        }
        if (t === KING && !capturesOnly) this.castleMoves(sq, add);
        continue;
      }
      const dirs =
        t === BISHOP ? BISHOP_DIRS : t === ROOK ? ROOK_DIRS : [...BISHOP_DIRS, ...ROOK_DIRS];
      for (const [df, dr] of dirs) {
        let nf = f + df;
        let nr = r + dr;
        while (onBoard(nf, nr)) {
          const to = nr * 8 + nf;
          const target = b[to]!;
          if (target === 0) {
            if (!capturesOnly) add(sq, to);
          } else {
            if (sideOf(target) === -s) add(sq, to);
            break;
          }
          nf += df;
          nr += dr;
        }
      }
    }
    return out;
  }

  private castleMoves(sq: number, add: (from: number, to: number, extra: Partial<Move>) => void) {
    const s = this.side;
    const home = s > 0 ? 4 : 60;
    if (sq !== home || this.attacked(home, -s)) return;
    const b = this.board;
    const [kingSide, queenSide] = s > 0 ? [WK, WQ] : [BK, BQ];
    if (
      this.castling & kingSide &&
      b[home + 1] === 0 &&
      b[home + 2] === 0 &&
      b[home + 3] === s * ROOK &&
      !this.attacked(home + 1, -s) &&
      !this.attacked(home + 2, -s)
    )
      add(home, home + 2, { castle: true });
    if (
      this.castling & queenSide &&
      b[home - 1] === 0 &&
      b[home - 2] === 0 &&
      b[home - 3] === 0 &&
      b[home - 4] === s * ROOK &&
      !this.attacked(home - 1, -s) &&
      !this.attacked(home - 2, -s)
    )
      add(home, home - 2, { castle: true });
  }

  /** Legal moves for the side to move (optionally only from one square). */
  moves(from?: number): Move[] {
    const out: Move[] = [];
    for (const m of this.pseudoMoves()) {
      if (from !== undefined && m.from !== from) continue;
      this.make(m);
      if (!this.inCheck(-this.side)) out.push(m);
      this.unmake();
    }
    return out;
  }

  /** Whether the side to move has any legal move, without making the whole list. */
  canMove(): boolean {
    return this.pseudoMoves().some((m) => {
      this.make(m);
      const legal = !this.inCheck(-this.side);
      this.unmake();
      return legal;
    });
  }

  /** Legal captures and queen promotions, for the computer's quiet-position search. */
  captureMoves(): Move[] {
    const out: Move[] = [];
    for (const m of this.pseudoMoves(true)) {
      this.make(m);
      if (!this.inCheck(-this.side)) out.push(m);
      this.unmake();
    }
    return out;
  }

  // ── Making moves ───────────────────────────────────────────────────────────

  make(m: Move, track = false) {
    const b = this.board;
    const s = this.side;
    this.undos.push({
      move: m,
      castling: this.castling,
      ep: this.ep,
      half: this.half,
      key: track ? '' : '-',
    });
    b[m.to] = m.promo ? s * m.promo : m.piece;
    b[m.from] = 0;
    if (m.ep) b[m.to - 8 * s] = 0;
    if (m.castle) {
      if (m.to > m.from) {
        b[m.from + 1] = b[m.from + 3]!;
        b[m.from + 3] = 0;
      } else {
        b[m.from - 1] = b[m.from - 4]!;
        b[m.from - 4] = 0;
      }
    }
    // Castling rights go when the king or a rook moves, or a rook is captured.
    this.dropCastling(m.from);
    this.dropCastling(m.to);
    this.ep =
      Math.abs(m.piece) === PAWN && Math.abs(m.to - m.from) === 16 ? (m.from + m.to) / 2 : -1;
    this.half = Math.abs(m.piece) === PAWN || m.captured ? 0 : this.half + 1;
    if (s < 0) this.full++;
    this.side = -s;
    if (track) this.undos[this.undos.length - 1]!.key = this.record();
  }

  /** Something happened on `sq`: a king or rook that started there can no longer castle. */
  private dropCastling(sq: number) {
    if (sq === 4) this.castling &= ~(WK | WQ);
    else if (sq === 60) this.castling &= ~(BK | BQ);
    else if (sq === 0) this.castling &= ~WQ;
    else if (sq === 7) this.castling &= ~WK;
    else if (sq === 56) this.castling &= ~BQ;
    else if (sq === 63) this.castling &= ~BK;
  }

  /** Counts the current position for the repetition rule, and names it. */
  private record(): string {
    const k = this.key();
    this.seen.set(k, (this.seen.get(k) ?? 0) + 1);
    return k;
  }

  unmake() {
    const u = this.undos.pop();
    if (!u) return;
    const m = u.move;
    const b = this.board;
    if (u.key && u.key !== '-') {
      const n = (this.seen.get(u.key) ?? 1) - 1;
      if (n <= 0) this.seen.delete(u.key);
      else this.seen.set(u.key, n);
    }
    this.side = -this.side;
    const s = this.side;
    if (s < 0) this.full--;
    this.castling = u.castling;
    this.ep = u.ep;
    this.half = u.half;
    b[m.from] = m.piece;
    b[m.to] = m.ep ? 0 : m.captured;
    if (m.ep) b[m.to - 8 * s] = m.captured;
    if (m.castle) {
      if (m.to > m.from) {
        b[m.from + 3] = b[m.from + 1]!;
        b[m.from + 1] = 0;
      } else {
        b[m.from - 4] = b[m.from - 1]!;
        b[m.from - 1] = 0;
      }
    }
  }

  /** Plays a legal move by squares, as in a real game (tracked for repetition). */
  play(from: number, to: number, promo: number = QUEEN): Move | null {
    const m = this.moves(from).find((x) => x.to === to && (x.promo === 0 || x.promo === promo));
    if (!m) return null;
    this.make(m, true);
    return m;
  }

  /** Takes back the last move played. */
  undo(): Move | null {
    const u = this.undos[this.undos.length - 1];
    if (!u) return null;
    this.unmake();
    return u.move;
  }

  // ── Madness: changes no normal move makes. They can't be taken back. ───────

  /** The piece on `sq` changes sides. */
  convert(sq: number) {
    this.board[sq] = -this.board[sq]!;
    this.dropCastling(sq);
    this.half = 0;
  }

  /** Breaks an empty square for the rest of the game. */
  smash(sq: number) {
    this.board[sq] = BROKEN;
    this.half = 0;
  }

  /** Ends a turn in which no piece moved. */
  pass() {
    this.ep = -1;
    this.half++;
    if (this.side < 0) this.full++;
    this.side = -this.side;
  }

  /** The side that has just moved moves once more. */
  moveAgain() {
    this.ep = -1;
    this.side = -this.side;
    if (this.side < 0) this.full--;
  }

  /** Closes a turn: counts the position, which is final from here on. */
  settle() {
    this.undos.length = 0;
    this.record();
  }

  /** The position has come up three times. */
  get repeated(): boolean {
    return (this.seen.get(this.key()) ?? 0) >= 3;
  }

  // ── Game state ─────────────────────────────────────────────────────────────

  status(): Status {
    if (this.moves().length === 0) return this.inCheck() ? 'checkmate' : 'stalemate';
    if (this.half >= 100) return 'fifty-moves';
    if (this.repeated) return 'repetition';
    if (this.insufficient()) return 'insufficient';
    return 'playing';
  }

  /** Neither side can possibly mate: bare kings, or one minor piece. */
  insufficient(): boolean {
    let minors = 0;
    for (const p of this.board) {
      const t = Math.abs(p);
      if (t === PAWN || t === ROOK || t === QUEEN) return false;
      if (t === KNIGHT || t === BISHOP) minors++;
    }
    return minors <= 1;
  }

  /** Standard algebraic notation for a legal move in the current position (e.g. Nf3, exd5, O-O, e8=Q+). */
  san(m: Move): string {
    let s: string;
    const t = Math.abs(m.piece);
    if (m.castle) s = m.to > m.from ? 'O-O' : 'O-O-O';
    else if (t === PAWN) {
      s = m.captured ? `${'abcdefgh'[m.from & 7]}x${squareName(m.to)}` : squareName(m.to);
      if (m.promo) s += `=${'  NBRQ'[m.promo]}`;
    } else {
      const letter = ' PNBRQK'[t]!;
      const rivals = this.moves().filter(
        (o) => o.piece === m.piece && o.to === m.to && o.from !== m.from,
      );
      let dis = '';
      if (rivals.length) {
        const sameFile = rivals.some((o) => (o.from & 7) === (m.from & 7));
        const sameRank = rivals.some((o) => o.from >> 3 === m.from >> 3);
        if (!sameFile) dis = 'abcdefgh'[m.from & 7]!;
        else if (!sameRank) dis = String((m.from >> 3) + 1);
        else dis = squareName(m.from);
      }
      s = `${letter}${dis}${m.captured ? 'x' : ''}${squareName(m.to)}`;
    }
    this.make(m);
    if (this.inCheck()) s += this.moves().length === 0 ? '#' : '+';
    this.unmake();
    return s;
  }

  /** Counts leaf positions `depth` moves deep: the standard test of move generation. */
  perft(depth: number): number {
    if (depth === 0) return 1;
    let n = 0;
    for (const m of this.pseudoMoves()) {
      this.make(m);
      if (!this.inCheck(-this.side)) n += depth === 1 ? 1 : this.perft(depth - 1);
      this.unmake();
    }
    return n;
  }
}
