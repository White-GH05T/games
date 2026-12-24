import {
  BISHOP,
  BROKEN,
  Chess,
  KING,
  KNIGHT,
  PAWN,
  QUEEN,
  ROOK,
  type Move,
} from '@frontier/shared/chess';

export type Level = 'easy' | 'normal' | 'difficult' | 'hell';

export const LEVELS: readonly Level[] = ['easy', 'normal', 'difficult', 'hell'];

/** How hard the computer thinks at each level. */
export const LEVEL_INFO: Record<
  Level,
  {
    label: string;
    blurb: string;
    color: string;
    depth: number;
    ms: number;
    noise: number;
    prize: number;
  }
> = {
  easy: {
    label: 'Easy',
    blurb: 'Looks one move ahead and makes mistakes.',
    color: '#5ee07a',
    depth: 1,
    ms: 300,
    noise: 180,
    prize: 10,
  },
  normal: {
    label: 'Normal',
    blurb: 'Thinks a couple of moves ahead.',
    color: '#4da3ff',
    depth: 2,
    ms: 600,
    noise: 25,
    prize: 25,
  },
  difficult: {
    label: 'Difficult',
    blurb: 'Plans three moves deep and punishes loose pieces.',
    color: '#ff9a2e',
    depth: 3,
    ms: 1200,
    noise: 0,
    prize: 60,
  },
  hell: {
    label: 'Hell',
    blurb: 'Searches as deep as it can. Good luck.',
    color: '#ff3b3b',
    depth: 6,
    ms: 2500,
    noise: 0,
    prize: 150,
  },
};

/** What each kind of piece is worth in centipawns, by its number. */
export const VALUE: readonly number[] = [0, 100, 320, 330, 500, 900, 0];

// Piece-square tables from white's point of view, a1 = index 0 (rank 1 first).
// prettier-ignore
const PST: Record<number, number[]> = {
  [PAWN]: [
    0, 0, 0, 0, 0, 0, 0, 0,
    5, 10, 10, -20, -20, 10, 10, 5,
    5, -5, -10, 0, 0, -10, -5, 5,
    0, 0, 0, 20, 20, 0, 0, 0,
    5, 5, 10, 25, 25, 10, 5, 5,
    10, 10, 20, 30, 30, 20, 10, 10,
    50, 50, 50, 50, 50, 50, 50, 50,
    0, 0, 0, 0, 0, 0, 0, 0,
  ],
  [KNIGHT]: [
    -50, -40, -30, -30, -30, -30, -40, -50,
    -40, -20, 0, 5, 5, 0, -20, -40,
    -30, 5, 10, 15, 15, 10, 5, -30,
    -30, 0, 15, 20, 20, 15, 0, -30,
    -30, 5, 15, 20, 20, 15, 5, -30,
    -30, 0, 10, 15, 15, 10, 0, -30,
    -40, -20, 0, 0, 0, 0, -20, -40,
    -50, -40, -30, -30, -30, -30, -40, -50,
  ],
  [BISHOP]: [
    -20, -10, -10, -10, -10, -10, -10, -20,
    -10, 5, 0, 0, 0, 0, 5, -10,
    -10, 10, 10, 10, 10, 10, 10, -10,
    -10, 0, 10, 10, 10, 10, 0, -10,
    -10, 5, 5, 10, 10, 5, 5, -10,
    -10, 0, 5, 10, 10, 5, 0, -10,
    -10, 0, 0, 0, 0, 0, 0, -10,
    -20, -10, -10, -10, -10, -10, -10, -20,
  ],
  [ROOK]: [
    0, 0, 0, 5, 5, 0, 0, 0,
    -5, 0, 0, 0, 0, 0, 0, -5,
    -5, 0, 0, 0, 0, 0, 0, -5,
    -5, 0, 0, 0, 0, 0, 0, -5,
    -5, 0, 0, 0, 0, 0, 0, -5,
    -5, 0, 0, 0, 0, 0, 0, -5,
    5, 10, 10, 10, 10, 10, 10, 5,
    0, 0, 0, 0, 0, 0, 0, 0,
  ],
  [QUEEN]: [
    -20, -10, -10, -5, -5, -10, -10, -20,
    -10, 0, 5, 0, 0, 0, 0, -10,
    -10, 5, 5, 5, 5, 5, 0, -10,
    0, 0, 5, 5, 5, 5, 0, -5,
    -5, 0, 5, 5, 5, 5, 0, -5,
    -10, 0, 5, 5, 5, 5, 0, -10,
    -10, 0, 0, 0, 0, 0, 0, -10,
    -20, -10, -10, -5, -5, -10, -10, -20,
  ],
  [KING]: [
    20, 30, 10, 0, 0, 10, 30, 20,
    20, 20, 0, 0, 0, 0, 20, 20,
    -10, -20, -20, -20, -20, -20, -20, -10,
    -20, -30, -30, -40, -40, -30, -30, -20,
    -30, -40, -40, -50, -50, -40, -40, -30,
    -30, -40, -40, -50, -50, -40, -40, -30,
    -30, -40, -40, -50, -50, -40, -40, -30,
    -30, -40, -40, -50, -50, -40, -40, -30,
  ],
};

// In the endgame the king should come to the centre.
// prettier-ignore
const KING_END = [
  -50, -30, -30, -30, -30, -30, -30, -50,
  -30, -30, 0, 0, 0, 0, -30, -30,
  -30, -10, 20, 30, 30, 20, -10, -30,
  -30, -10, 30, 40, 40, 30, -10, -30,
  -30, -10, 30, 40, 40, 30, -10, -30,
  -30, -10, 20, 30, 30, 20, -10, -30,
  -30, -20, -10, 0, 0, -10, -20, -30,
  -50, -40, -30, -20, -20, -30, -40, -50,
];

/** The score of being mated is a little above minus this: sooner is worse. */
export const MATE = 100000;
/** A pawn that a broken square has stopped for good. */
const SEALED = 45;

/** Score of the position for the side to move, in centipawns. */
export function evaluate(chess: Chess): number {
  const b = chess.board;
  let material = 0;
  for (const p of b) {
    const t = Math.abs(p);
    if (p !== BROKEN && t !== PAWN && t !== KING) material += VALUE[t]!;
  }
  const endgame = material <= 2600;
  let score = 0;
  for (let sq = 0; sq < 64; sq++) {
    const p = b[sq]!;
    if (p === 0 || p === BROKEN) continue;
    const t = Math.abs(p);
    // Black reads the table mirrored top to bottom.
    const idx = p > 0 ? sq : (7 - (sq >> 3)) * 8 + (sq & 7);
    const table = t === KING && endgame ? KING_END : PST[t]!;
    let v = VALUE[t]! + table[idx]!;
    if (t === PAWN && b[p > 0 ? sq + 8 : sq - 8] === BROKEN) v -= SEALED;
    score += p > 0 ? v : -v;
  }
  return score * chess.side;
}

/**
 * Most valuable victim, least valuable attacker first; promotions near the top; then quiet moves
 * that refuted something elsewhere. The order only makes the search faster, never different.
 */
function order(moves: Move[], search?: Search, ply = 0): Move[] {
  const killer = search?.killers[ply];
  const score = (m: Move) => {
    let s = 0;
    if (search && !m.captured && !m.promo) {
      const id = m.from * 64 + m.to;
      return id === killer ? 900 : Math.min(800, search.history[id]!);
    }
    if (m.captured) s += 10 * VALUE[Math.abs(m.captured)]! - VALUE[Math.abs(m.piece)]! + 1000;
    if (m.promo) s += VALUE[m.promo]! + 900;
    return s;
  };
  return moves
    .map((m) => [score(m), m] as const)
    .sort((a, b) => b[0] - a[0])
    .map(([, m]) => m);
}

class Timeout extends Error {}

interface Search {
  deadline: number;
  nodes: number;
  /** For each depth of the tree, the quiet move that last refuted a line there. */
  killers: number[];
  /** How useful each quiet move has been, by its two squares. */
  history: Float64Array;
}

const newSearch = (deadline: number): Search => ({
  deadline,
  nodes: 0,
  killers: [],
  history: new Float64Array(64 * 64),
});

function quiesce(chess: Chess, alpha: number, beta: number, s: Search, depth = 0): number {
  if ((++s.nodes & 1023) === 0 && performance.now() > s.deadline) throw new Timeout();
  const stand = evaluate(chess);
  if (stand >= beta) return beta;
  if (stand > alpha) alpha = stand;
  if (depth > 6) return alpha;
  for (const m of order(chess.captureMoves())) {
    chess.make(m);
    const v = -quiesce(chess, -beta, -alpha, s, depth + 1);
    chess.unmake();
    if (v >= beta) return beta;
    if (v > alpha) alpha = v;
  }
  return alpha;
}

function negamax(
  chess: Chess,
  depth: number,
  alpha: number,
  beta: number,
  ply: number,
  s: Search,
): number {
  if ((++s.nodes & 1023) === 0 && performance.now() > s.deadline) throw new Timeout();
  // At the end of a line it is enough to know that there is a move.
  const moves = depth > 0 ? chess.moves() : null;
  if (moves ? moves.length === 0 : !chess.canMove()) return chess.inCheck() ? -MATE + ply : 0;
  if (chess.half >= 100) return 0;
  if (!moves) return quiesce(chess, alpha, beta, s);
  for (const m of order(moves, s, ply)) {
    chess.make(m);
    const v = -negamax(chess, depth - 1, -beta, -alpha, ply + 1, s);
    chess.unmake();
    if (v >= beta) {
      if (!m.captured && !m.promo) {
        const id = m.from * 64 + m.to;
        s.killers[ply] = id;
        s.history[id]! += depth * depth;
      }
      return beta;
    }
    if (v > alpha) alpha = v;
  }
  return alpha;
}

export interface Choice {
  from: number;
  to: number;
  promo: number;
}

/**
 * The score for the side to move, `depth` half-moves ahead and then until the captures are
 * over; null if there was no time for it.
 */
export function lookAhead(chess: Chess, depth: number, deadline: number): number | null {
  if (performance.now() > deadline) return null;
  const fen = chess.fen();
  try {
    return negamax(chess, depth, -MATE * 2, MATE * 2, 1, newSearch(deadline));
  } catch (e) {
    if (!(e instanceof Timeout)) throw e;
    // The search stopped with moves still made on the board.
    chess.load(fen);
    return null;
  }
}

export interface Ranked {
  m: Move;
  v: number;
}

/**
 * Scores every legal move, one entry per depth it had time for, shallowest first. Moves within
 * `margin` of the best get their real score; worse ones at most that much below it.
 */
export function rankMoves(
  chess: Chess,
  depth: number,
  deadline: number,
  margin: number,
): Ranked[][] {
  const fen = chess.fen();
  const root = chess.moves();
  const s = newSearch(deadline);
  const out: Ranked[][] = [];
  // The best of the last round go first in the next.
  let line = order(root);
  for (let d = 1; d <= depth && root.length > 0; d++) {
    try {
      const results: Ranked[] = [];
      let alpha = -MATE * 2;
      for (const m of line) {
        chess.make(m);
        const v = -negamax(chess, d - 1, -MATE * 2, Math.min(MATE * 2, margin - alpha), 1, s);
        chess.unmake();
        results.push({ m, v });
        if (v > alpha) alpha = v;
      }
      out.push(results);
      line = [...results].sort((a, b) => b.v - a.v).map((r) => r.m);
      // A forced mate found: no need to look deeper.
      if (Math.abs(alpha) > MATE - 100) break;
    } catch (e) {
      if (!(e instanceof Timeout)) throw e;
      // The search stopped with moves still made on the board.
      chess.load(fen);
      break;
    }
  }
  return out;
}

/**
 * Picks the computer's move. Deeper levels search more moves ahead (iterative deepening
 * within a time budget); easier levels add noise so they sometimes miss the best move.
 */
export function chooseMove(
  fen: string,
  level: Level,
  rng: () => number = Math.random,
): Choice | null {
  const info = LEVEL_INFO[level];
  const chess = new Chess(fen);
  const root = chess.moves();
  if (root.length === 0) return null;
  // Full marks for every move only matter when noise may pick a worse one.
  const ranks = rankMoves(
    chess,
    info.depth,
    performance.now() + info.ms,
    info.noise > 0 ? Infinity : 0,
  );
  const scored = ranks[ranks.length - 1] ?? root.map((m) => ({ m, v: 0 }));
  let best = scored.reduce((a, b) => (b.v > a.v ? b : a)).m;
  if (info.noise > 0) {
    // Weaker levels pick among the good moves with some randomness.
    const noisy = scored.map(({ m, v }) => ({ m, v: v + (rng() - 0.5) * 2 * info.noise }));
    best = noisy.reduce((a, b) => (b.v > a.v ? b : a)).m;
  }
  return { from: best.from, to: best.to, promo: best.promo };
}
