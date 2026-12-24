import { describe, expect, it } from 'vitest';
import { chooseMove, evaluate, LEVELS } from './ai';
import { Chess, QUEEN, squareName, squareOf } from '@frontier/shared/chess';

const sq = squareOf;

function play(chess: Chess, ...moves: string[]) {
  for (const m of moves) {
    const done = chess.play(sq(m.slice(0, 2)), sq(m.slice(2, 4)));
    if (!done) throw new Error(`illegal move ${m} in ${chess.fen()}`);
  }
}

describe('chess rules', () => {
  // Leaf counts from the standard perft suite; they catch any move-generation mistake.
  it.each([
    ['start position', undefined, [20, 400, 8902]],
    [
      'kiwipete',
      'r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1',
      [48, 2039, 97862],
    ],
    ['endgame', '8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1', [14, 191, 2812, 43238]],
    [
      'promotions',
      'r3k2r/Pppp1ppp/1b3nbN/nP6/BBP1P3/q4N2/Pp1P2PP/R2Q1RK1 w kq - 0 1',
      [6, 264, 9467],
    ],
    ['checks', 'rnbq1k1r/pp1Pbppp/2p5/8/2B5/8/PPP1NnPP/RNBQK2R w KQ - 1 8', [44, 1486, 62379]],
  ] as const)(
    'generates exactly the right moves: %s',
    (_name, fen, counts) => {
      const chess = new Chess(fen);
      counts.forEach((n, i) => expect(chess.perft(i + 1)).toBe(n));
      // Making and unmaking every move leaves the position untouched.
      expect(chess.fen()).toBe(new Chess(fen).fen());
    },
    60_000,
  );

  it('reads and writes positions', () => {
    const fen = 'r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1';
    expect(new Chess(fen).fen()).toBe(fen);
    const c = new Chess();
    play(c, 'e2e4');
    expect(c.fen()).toBe('rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq e3 0 1');
  });

  it('spots checkmate, stalemate and draws', () => {
    const fool = new Chess();
    play(fool, 'f2f3', 'e7e5', 'g2g4', 'd8h4');
    expect(fool.status()).toBe('checkmate');
    expect(new Chess('7k/5Q2/6K1/8/8/8/8/8 b - - 0 1').status()).toBe('stalemate');
    expect(new Chess('8/8/4k3/8/8/2B5/4K3/8 w - - 0 1').status()).toBe('insufficient');
    expect(new Chess('8/8/4k3/8/8/2R5/4K3/8 w - - 99 80').status()).toBe('playing');
    expect(new Chess('8/8/4k3/8/8/2R5/4K3/8 w - - 100 80').status()).toBe('fifty-moves');
    const rep = new Chess();
    for (let i = 0; i < 2; i++) play(rep, 'g1f3', 'g8f6', 'f3g1', 'f6g8');
    expect(rep.status()).toBe('repetition');
    rep.undo();
    expect(rep.status()).toBe('playing');
  });

  it('castles, captures en passant and promotes', () => {
    const c = new Chess('r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1');
    expect(c.play(sq('e1'), sq('g1'))?.castle).toBe(true);
    expect(c.board[sq('f1')]).toBe(4);
    const ep = new Chess('4k3/8/8/3Pp3/8/8/8/4K3 w - e6 0 1');
    expect(ep.play(sq('d5'), sq('e6'))?.ep).toBe(true);
    expect(ep.board[sq('e5')]).toBe(0);
    const promo = new Chess('4k3/P7/8/8/8/8/8/4K3 w - - 0 1');
    promo.play(sq('a7'), sq('a8'), 2);
    expect(promo.board[sq('a8')]).toBe(2);
    // Can't castle through check.
    const through = new Chess('4k3/8/8/8/8/8/5r2/R3K2R w KQ - 0 1');
    const castles = through
      .moves(sq('e1'))
      .filter((m) => m.castle)
      .map((m) => squareName(m.to));
    expect(castles).toEqual(['c1']);
  });

  it('writes moves in standard notation', () => {
    const c = new Chess();
    const san = (from: string, to: string) => {
      const m = c.moves(sq(from)).find((x) => x.to === sq(to))!;
      const s = c.san(m);
      c.make(m, true);
      return s;
    };
    expect(san('e2', 'e4')).toBe('e4');
    expect(san('e7', 'e5')).toBe('e5');
    expect(san('g1', 'f3')).toBe('Nf3');
    expect(san('b8', 'c6')).toBe('Nc6');
    expect(san('f1', 'b5')).toBe('Bb5');
    expect(san('a7', 'a6')).toBe('a6');
    expect(san('b5', 'c6')).toBe('Bxc6');
    const mate = new Chess('6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1');
    expect(mate.san(mate.moves(sq('a1')).find((m) => m.to === sq('a8'))!)).toBe('Ra8#');
    expect(squareName(sq('h8'))).toBe('h8');
  });

  it('can undo moves', () => {
    const c = new Chess();
    play(c, 'e2e4', 'e7e5');
    c.undo();
    c.undo();
    expect(c.fen()).toBe(new Chess().fen());
  });
});

describe('chess computer', () => {
  it('scores extra material for the side that has it', () => {
    expect(evaluate(new Chess('4k3/8/8/8/8/8/8/QQ2K3 w - - 0 1'))).toBeGreaterThan(1500);
    expect(evaluate(new Chess('4k3/8/8/8/8/8/8/QQ2K3 b - - 0 1'))).toBeLessThan(-1500);
  });

  it('finds a mate in one at every level but Easy', () => {
    const fen = '6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1';
    for (const level of LEVELS.filter((l) => l !== 'easy')) {
      const m = chooseMove(fen, level);
      expect([squareName(m!.from), squareName(m!.to)], level).toEqual(['a1', 'a8']);
    }
  });

  it('takes a free queen', () => {
    const fen = 'rnb1kbnr/pppp1ppp/8/4p1q1/3P4/2N5/PPP1PPPP/R1BQKBNR w KQkq - 0 1';
    // Bishop c1 takes the queen on g5.
    const m = chooseMove(fen, 'difficult');
    expect([squareName(m!.from), squareName(m!.to)]).toEqual(['c1', 'g5']);
  });

  it('stops a mate in one threatened against it', () => {
    // Black threatens Ra1, mate on the back rank; white must make room for its king.
    const fen = '6k1/5ppp/8/8/8/8/r4PPP/6K1 w - - 0 1';
    const m = chooseMove(fen, 'normal')!;
    const c = new Chess(fen);
    c.play(m.from, m.to, m.promo || QUEEN);
    // After the computer's move, black has no mate in one.
    const mates = c.moves().filter((x) => {
      c.make(x);
      const mate = c.moves().length === 0 && c.inCheck();
      c.unmake();
      return mate;
    });
    expect(mates).toEqual([]);
  });

  it('always returns a legal move, and none when the game is over', () => {
    const c = new Chess();
    for (let i = 0; i < 12; i++) {
      const m = chooseMove(c.fen(), 'easy');
      // Easy plays at random, so now and then a game is over within a few moves.
      if (c.moves().length === 0) {
        expect(m).toBeNull();
        break;
      }
      expect(m).not.toBeNull();
      expect(c.play(m!.from, m!.to, m!.promo || QUEEN)).not.toBeNull();
    }
    const fool = new Chess();
    play(fool, 'f2f3', 'e7e5', 'g2g4', 'd8h4');
    expect(chooseMove(fool.fen(), 'normal')).toBeNull();
  });
});
