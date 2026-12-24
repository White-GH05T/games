import { BISHOP, Chess, KING, KNIGHT, PAWN, QUEEN, ROOK, type Move } from '@frontier/shared/chess';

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

const VALUE = [0, 100, 320, 330, 500, 900, 0];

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

const MATE = 100000;

/** Score of the position for the side to move, in centipawns. */
export function evaluate(chess: Chess): number {
  const b = chess.board;
  let material = 0;
  for (const p of b) {
    const t = Math.abs(p);
    if (t !== PAWN && t !== KING) material += VALUE[t]!;
  }
  const endgame = material <= 2600;
  let score = 0;
  for (let sq = 0; sq < 64; sq++) {
    const p = b[sq]!;
    if (p === 0) continue;
    const t = Math.abs(p);
    // Black reads the table mirrored top to bottom.
    const idx = p > 0 ? sq : (7 - (sq >> 3)) * 8 + (sq & 7);
    const table = t === KING && endgame ? KING_END : PST[t]!;
    const v = VALUE[t]! + table[idx]!;
    score += p > 0 ? v : -v;
  }
  return score * chess.side;
}

/** Most valuable victim, least valuable attacker first; promotions near the top. */
function order(moves: Move[], best?: Move | null): Move[] {
  const score = (m: Move) => {
    if (best && m.from === best.from && m.to === best.to && m.promo === best.promo) return 1e6;
    let s = 0;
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
}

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
  const moves = chess.moves();
  if (moves.length === 0) return chess.inCheck() ? -MATE + ply : 0;
  if (chess.half >= 100) return 0;
  if (depth <= 0) return quiesce(chess, alpha, beta, s);
  for (const m of order(moves)) {
    chess.make(m);
    const v = -negamax(chess, depth - 1, -beta, -alpha, ply + 1, s);
    chess.unmake();
    if (v >= beta) return beta;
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
  const s: Search = { deadline: performance.now() + info.ms, nodes: 0 };
  let best: Move = root[0]!;
  let scored: { m: Move; v: number }[] = root.map((m) => ({ m, v: 0 }));
  for (let depth = 1; depth <= info.depth; depth++) {
    try {
      const results: { m: Move; v: number }[] = [];
      let alpha = -MATE * 2;
      for (const m of order(root, best)) {
        chess.make(m);
        // Full window at the root's first move, so every move gets a real score for noise.
        const v = -negamax(chess, depth - 1, -MATE * 2, info.noise > 0 ? MATE * 2 : -alpha, 1, s);
        chess.unmake();
        results.push({ m, v });
        if (v > alpha) alpha = v;
      }
      scored = results;
      best = results.reduce((a, b) => (b.v > a.v ? b : a)).m;
      // A forced mate found: no need to look deeper.
      if (Math.abs(alpha) > MATE - 100) break;
    } catch (e) {
      if (!(e instanceof Timeout)) throw e;
      break;
    }
  }
  if (info.noise > 0) {
    // Weaker levels pick among the good moves with some randomness.
    const noisy = scored.map(({ m, v }) => ({ m, v: v + (rng() - 0.5) * 2 * info.noise }));
    best = noisy.reduce((a, b) => (b.v > a.v ? b : a)).m;
  }
  return { from: best.from, to: best.to, promo: best.promo };
}
