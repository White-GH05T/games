import { describe, expect, it } from 'vitest';
import { BROKEN, KNIGHT, PAWN, QUEEN, ROOK, squareOf, type Color } from './chess';
import {
  COINS,
  homeSquare,
  MadnessChess,
  other,
  readAct,
  splitProblem,
  type MadAct,
  type MadEvent,
  type MadView,
} from './madness-chess';

/** 10 coins on every piece: 150 on the board, 100 in storage. */
const EVEN = Array.from({ length: 16 }, (_, i) => (i === 4 ? 0 : 10));

const sq = squareOf;

function started(white: number[] = EVEN, black: number[] = EVEN) {
  const game = new MadnessChess();
  expect(game.act('w', { a: 'split', coins: white })).toBeTruthy();
  expect(game.act('b', { a: 'split', coins: black })).toBeTruthy();
  return game;
}

const move = (text: string, extra: { promo?: number; rage?: boolean } = {}): MadAct => ({
  a: 'move',
  from: sq(text.slice(0, 2)),
  to: sq(text.slice(2, 4)),
  ...extra,
});

/** Plays moves in turn, e.g. 'e2e4 e7e5'. */
function play(game: MadnessChess, moves: string) {
  for (const m of moves.split(' ')) {
    const act = move(m);
    expect(game.problem(game.turn, act), m).toBeNull();
    expect(game.act(game.turn, act)).toBeTruthy();
  }
}

/** Every coin in the game, on pieces and in storage. */
function total(game: MadnessChess) {
  return (['w', 'b'] as const).reduce((sum, c) => {
    const v = game.view(c);
    return sum + v.storage + v.worth.reduce<number>((a, n) => a + (n ?? 0), 0);
  }, 0);
}

describe('splitting the coins', () => {
  it('needs 5 on every piece but the king, and no more than 250 in all', () => {
    expect(splitProblem(EVEN)).toBeNull();
    const change = (i: number, n: number) => EVEN.map((v, j) => (j === i ? n : v));
    expect(splitProblem(change(0, 4))).toMatch(/at least 5/);
    expect(splitProblem(change(4, 5))).toMatch(/king/);
    expect(splitProblem(change(3, 110))).toBeNull();
    expect(splitProblem(change(3, 111))).toMatch(/250/);
    expect(splitProblem(change(3, 10.5))).not.toBeNull();
    expect(splitProblem(EVEN.slice(1))).not.toBeNull();
  });

  it('puts the coins on the right pieces for both colours and the rest in storage', () => {
    const coins = [11, 12, 13, 40, 0, 14, 15, 16, 5, 6, 7, 8, 9, 10, 5, 5];
    const game = started(coins, coins);
    const left = COINS - coins.reduce((a, b) => a + b, 0);
    for (const c of ['w', 'b'] as const) {
      const v = game.view(c);
      expect(v.storage).toBe(left);
      const [back, front] = c === 'w' ? ['1', '2'] : ['8', '7'];
      expect(v.worth[sq(`a${back}`)]).toBe(11);
      expect(v.worth[sq(`d${back}`)]).toBe(40);
      expect(v.worth[sq(`h${back}`)]).toBe(16);
      expect(v.worth[sq(`a${front}`)]).toBe(5);
      expect(v.worth[sq(`f${front}`)]).toBe(10);
      // Kings have no worth.
      expect(v.worth[homeSquare(c, 4)]).toBeNull();
    }
  });

  it('starts once both players are ready, and nobody can split twice', () => {
    const game = new MadnessChess();
    expect(game.act('w', move('e2e4'))).toBeNull();
    game.act('b', { a: 'split', coins: EVEN });
    expect(game.phase).toBe('split');
    expect(game.act('b', { a: 'split', coins: EVEN })).toBeNull();
    expect(game.view('w').ready).toEqual({ w: false, b: true });
    game.act('w', { a: 'split', coins: EVEN });
    expect(game.phase).toBe('playing');
    expect(game.turn).toBe('w');
  });
});

describe('moving', () => {
  it('refuses the other player and illegal moves', () => {
    const game = started();
    expect(game.act('b', move('e7e5'))).toBeNull();
    expect(game.act('w', move('e2e5'))).toBeNull();
    expect(game.act('w', move('e2e4'))).toBeTruthy();
    expect(game.turn).toBe('b');
  });

  it('counts moves and carries worth along, for the rook in castling too', () => {
    const game = started([30, 10, 10, 20, 0, 10, 10, 25, ...new Array<number>(8).fill(5)]);
    play(game, 'e2e4 e7e5 g1f3 b8c6 f1c4 g8f6 e1g1');
    const v = game.view('w');
    expect(v.worth[sq('f1')]).toBe(25);
    expect(v.moved[sq('f1')]).toBe(0);
    expect(v.worth[sq('h1')]).toBeNull();
    expect(v.moved[sq('e4')]).toBe(1);
    expect(v.worth[sq('c4')]).toBe(10);
  });

  it('gives the worth of a captured piece to the capturer', () => {
    const game = started(EVEN, [10, 10, 10, 10, 0, 10, 10, 10, 10, 10, 10, 33, 10, 10, 10, 10]);
    const all = total(game);
    play(game, 'e2e4 d7d5 e4d5');
    const v = game.view('w');
    expect(v.storage).toBe(133);
    expect(v.gain).toEqual({ piece: -PAWN, coins: 33 });
    expect(v.worth[sq('d5')]).toBe(10);
    expect(total(game)).toBe(all);
  });

  it('takes the coins of a pawn captured in passing', () => {
    const game = started(EVEN, [10, 10, 10, 10, 0, 10, 10, 10, 10, 10, 10, 21, 10, 10, 10, 10]);
    play(game, 'e2e4 a7a6 e4e5 d7d5 e5d6');
    const v = game.view('w');
    expect(v.storage).toBe(121);
    expect(v.board[sq('d5')]).toBe(0);
    expect(v.moved[sq('d6')]).toBe(3);
  });

  it('lets a promoted pawn keep its coins and its moves', () => {
    const game = MadnessChess.at(
      '4k3/P7/8/8/8/8/8/4K3 w - - 0 1',
      { w: 0, b: 0 },
      { a7: 12 },
      { a7: 4 },
    );
    expect(game.act('w', move('a7a8', { promo: ROOK }))).toBeTruthy();
    const v = game.view('w');
    expect(v.board[sq('a8')]).toBe(ROOK);
    expect(v.worth[sq('a8')]).toBe(12);
    expect(v.moved[sq('a8')]).toBe(5);
  });
});

describe('frustration and donating', () => {
  it('frustrates a piece worth 20 from its 5th move', () => {
    const at = (n: number) =>
      MadnessChess.at('4k3/8/8/8/8/8/8/N3K3 w - - 0 1', { w: 0, b: 0 }, { a1: 20 }, { a1: n });
    expect(at(4).view('w').frustrated[0]).toBe(false);
    expect(at(5).view('w').frustrated[0]).toBe(true);
    // Kings never are, however far they walk.
    const king = MadnessChess.at('4k3/8/8/8/8/8/8/N3K3 w - - 0 1', { w: 0, b: 0 }, {}, { e1: 50 });
    expect(king.view('w').frustrated.some(Boolean)).toBe(false);
  });

  it('calms a piece with coins from storage, once per turn, without using up the turn', () => {
    const game = MadnessChess.at(
      '4k3/8/8/8/8/8/P7/N3K3 w - - 0 1',
      { w: 30, b: 0 },
      { a1: 20 },
      { a1: 5 },
    );
    const give = (at: string, coins: number): MadAct => ({ a: 'donate', sq: sq(at), coins });
    expect(game.act('w', give('a1', 31))).toBeNull();
    expect(game.act('w', give('a1', 0))).toBeNull();
    expect(game.act('w', give('a1', -5))).toBeNull();
    expect(game.act('w', give('e1', 5))).toBeNull();
    expect(game.act('w', give('e8', 5))).toBeNull();
    expect(game.act('w', give('a1', 5))).toBeTruthy();
    const v = game.view('w');
    expect(v.worth[0]).toBe(25);
    expect(v.storage).toBe(25);
    expect(v.frustrated[0]).toBe(false);
    expect(game.turn).toBe('w');
    expect(game.act('w', give('a2', 5))).toBeNull();
    play(game, 'a2a3 e8e7');
    expect(game.act('w', give('a3', 5))).toBeTruthy();
  });
});

describe('bribing', () => {
  const position = (moves: number, storage = 50) =>
    MadnessChess.at(
      '4k3/8/8/3n4/8/8/8/3RK3 w - - 0 1',
      { w: storage, b: 0 },
      { d5: 20 },
      { d5: moves },
    );
  const bribe = (coins: number, at = 'd5'): MadAct => ({ a: 'bribe', sq: sq(at), coins });

  it('wins over a frustrated piece for its worth or more', () => {
    const game = position(5);
    expect(game.act('w', bribe(20))).toMatchObject({ t: 'bribe', ok: true, piece: -KNIGHT });
    const v = game.view('w');
    expect(v.board[sq('d5')]).toBe(KNIGHT);
    expect(v.worth[sq('d5')]).toBe(20);
    expect(v.moved[sq('d5')]).toBe(0);
    expect(v.turned[sq('d5')]).toBe(true);
    expect(v.storage).toBe(30);
    expect(v.gain).toEqual({ piece: -KNIGHT, coins: 20 });
    expect(game.turn).toBe('b');
    expect(game.view('b').worth[sq('d5')]).toBeNull();
  });

  it('fails on a calm piece or a low bribe, and the coins and the turn are gone', () => {
    for (const game of [position(4), position(5)]) {
      const coins = game.view('b').frustrated[sq('d5')] ? 19 : 50;
      expect(game.act('w', bribe(coins))).toMatchObject({ ok: false });
      const v = game.view('w');
      expect(v.board[sq('d5')]).toBe(-KNIGHT);
      expect(v.storage).toBe(50 - coins);
      expect(game.turn).toBe('b');
      // The other player keeps what they had.
      expect(game.view('b').worth[sq('d5')]).toBe(20);
      expect(game.view('b').storage).toBe(0);
    }
  });

  it('is refused for kings, own pieces, empty squares and more than is in storage', () => {
    const game = position(9);
    for (const act of [bribe(51), bribe(5, 'e8'), bribe(5, 'e1'), bribe(5, 'a4'), bribe(1.5)]) {
      expect(game.act('w', act)).toBeNull();
    }
    expect(game.turn).toBe('w');
    expect(game.view('w').storage).toBe(50);
  });

  it('needs one of your pieces to reach the piece', () => {
    const at = (white: string) =>
      MadnessChess.at(`4k3/8/8/3n4/8/8/8/${white} w - - 0 1`, { w: 50, b: 0 }, {}, { d5: 9 });
    const alone = at('4K3');
    expect(alone.problem('w', bribe(20))).toMatch(/can reach/);
    expect(alone.act('w', bribe(20))).toBeNull();
    expect(alone.cannotStart('w', 'bribe')).toMatch(/can reach/);
    expect(alone.squares('bribe')).toEqual([]);
    expect(at('3RK3').squares('bribe')).toEqual([sq('d5')]);
    // A bishop on the wrong colour, or something in the way, is no contact.
    expect(at('4KB2').squares('bribe')).toEqual([]);
    const blocked = MadnessChess.at(
      '4k3/8/8/3n4/3P4/8/8/3RK3 w - - 0 1',
      { w: 50, b: 0 },
      {},
      { d5: 9 },
    );
    expect(blocked.act('w', bribe(20))).toBeNull();
    // Nor is a piece that may not move, because it shields its king.
    const pinned = MadnessChess.at(
      '4r1k1/8/8/8/4R2n/8/8/4K3 w - - 0 1',
      { w: 50, b: 0 },
      {},
      { h4: 9 },
    );
    expect(pinned.squares('bribe')).toEqual([sq('e8')]);
    expect(pinned.act('w', bribe(20, 'h4'))).toBeNull();
    // Buying needs no contact.
    expect(alone.act('w', { a: 'offer', sq: sq('d5'), coins: 20 })).toBeTruthy();
  });

  it('can give mate by turning a piece against its own king', () => {
    // The rook on d8 guards the back row until it changes sides.
    const game = MadnessChess.at(
      '3r3k/6pp/8/B7/8/8/8/K7 w - - 0 1',
      { w: 40, b: 0 },
      { d8: 5 },
      { d8: 2 },
    );
    game.act('w', bribe(5, 'd8'));
    expect(game.view('w')).toMatchObject({ phase: 'over', status: 'checkmate', winner: 'w' });
  });

  it('no longer allows castling with a rook that changed sides and came back', () => {
    const game = MadnessChess.at(
      '4k2r/8/8/8/8/5N2/8/4K2R b K - 0 1',
      { w: 50, b: 50 },
      {},
      { h1: 2 },
    );
    expect(game.act('b', bribe(5, 'h1'))).toMatchObject({ ok: true });
    // The knight blocks the check, and white buys the rook back.
    play(game, 'f3g1 e8d8');
    expect(game.act('w', { a: 'offer', sq: sq('h1'), coins: 5 })).toBeTruthy();
    expect(game.act('b', { a: 'answer', yes: true })).toBeTruthy();
    play(game, 'd8e8 g1f3 e8d8');
    const v = game.view('w');
    expect(v.board[sq('h1')]).toBe(ROOK);
    // Home again, so it no longer counts as taken over.
    expect(v.turned[sq('h1')]).toBe(false);
    expect(game.act('w', move('e1g1'))).toBeNull();
  });
});

describe('buying', () => {
  const offer = (at: string, coins: number): MadAct => ({ a: 'offer', sq: sq(at), coins });

  it('moves the piece and the coins if the owner accepts, and ends the turn', () => {
    const game = started();
    const all = total(game);
    expect(game.act('w', offer('b8', 60))).toMatchObject({ t: 'offer', coins: 60 });
    expect(game.actor).toBe('b');
    expect(game.turn).toBe('w');
    // Nothing else happens until the answer.
    expect(game.act('w', move('e2e4'))).toBeNull();
    expect(game.act('w', { a: 'answer', yes: true })).toBeNull();
    expect(game.act('b', move('e7e5'))).toBeNull();
    expect(game.act('b', { a: 'answer', yes: true })).toMatchObject({
      t: 'buy',
      by: 'w',
      ok: true,
    });
    expect(game.view('w').board[sq('b8')]).toBe(KNIGHT);
    expect(game.view('w').storage).toBe(40);
    expect(game.view('b').storage).toBe(160);
    expect(game.view('w').worth[sq('b8')]).toBe(10);
    expect(game.turn).toBe('b');
    expect(total(game)).toBe(all);
    // Selling is not losing: rage stays locked.
    expect(game.view('b').rage.b).toBe('locked');
  });

  it('lets the buyer play on after a no, but not offer again that turn', () => {
    const game = started();
    game.act('w', offer('b8', 60));
    game.act('b', { a: 'answer', yes: false });
    expect(game.turn).toBe('w');
    expect(game.view('w').storage).toBe(100);
    expect(game.act('w', offer('g8', 60))).toBeNull();
    play(game, 'e2e4 e7e5');
    expect(game.act('w', offer('g8', 60))).toBeTruthy();
  });

  it('refuses offers for kings and beyond the storage, and stray answers', () => {
    const game = started();
    expect(game.act('w', offer('e8', 10))).toBeNull();
    expect(game.act('w', offer('b8', 101))).toBeNull();
    expect(game.act('b', { a: 'answer', yes: true })).toBeNull();
    expect(game.act('w', { a: 'answer', yes: true })).toBeNull();
  });
});

describe('rage', () => {
  it('unlocks when a piece other than a pawn is lost, by capture or by bribe', () => {
    const game = started();
    play(game, 'e2e4 d7d5 e4d5');
    expect(game.view('b').rage).toEqual({ w: 'locked', b: 'locked' });
    play(game, 'd8d5 b1c3 a7a6 c3d5');
    expect(game.view('w').rage).toEqual({ w: 'locked', b: 'ready' });

    const bribed = MadnessChess.at(
      '4k3/8/8/3n4/8/8/8/3RK3 w - - 0 1',
      { w: 9, b: 0 },
      {},
      { d5: 2 },
    );
    bribed.act('w', { a: 'bribe', sq: sq('d5'), coins: 5 });
    expect(bribed.view('b').rage.b).toBe('ready');
  });

  /** Black has just lost a queen and may rage. */
  function angry() {
    const game = started();
    play(game, 'e2e4 d7d5 e4d5 d8d5 b1c3 a7a6 c3d5');
    return game;
  }

  it('gives two moves in one turn, once per game', () => {
    const game = angry();
    expect(game.act('w', move('g1f3', { rage: true }))).toBeNull();
    expect(game.act('b', move('g8f6', { rage: true }))).toBeTruthy();
    expect(game.turn).toBe('b');
    expect(game.view('w').raging).toBe(true);
    // The second must be a move too, though donating is still free.
    expect(game.act('b', { a: 'break', sq: sq('e4') })).toBeNull();
    expect(game.act('b', { a: 'bribe', sq: sq('d5'), coins: 5 })).toBeNull();
    expect(game.act('b', { a: 'donate', sq: sq('f6'), coins: 5 })).toBeTruthy();
    expect(game.act('b', move('f6d5'))).toBeTruthy();
    expect(game.turn).toBe('w');
    expect(game.view('b').rage.b).toBe('used');
    expect(game.view('b').moved[sq('d5')]).toBe(2);
    play(game, 'g1f3');
    expect(game.act('b', move('b8c6', { rage: true }))).toBeNull();
  });

  it("can't start with a check, but may end with one", () => {
    // Black loses the knight on c3, then has a rook that could check on h1.
    const game = MadnessChess.at('4k2r/8/8/8/8/2n5/1P6/4K3 w - - 0 1', { w: 0, b: 0 });
    play(game, 'b2c3');
    expect(game.problem('b', move('h8h1', { rage: true }))).toMatch(/can't give check/);
    expect(game.act('b', move('h8h2', { rage: true }))).toBeTruthy();
    // The second move may.
    expect(game.act('b', move('h2h1'))).toBeTruthy();
    expect(game.view('w').check).toBe(true);
  });

  it('forgets a double step between its two moves', () => {
    const game = MadnessChess.at('4k3/8/q7/8/8/N7/1PP5/4K3 b - - 0 1', { w: 0, b: 0 });
    play(game, 'a6a3');
    expect(game.act('w', move('c2c4', { rage: true }))).toBeTruthy();
    // The pawn on b2 can't take the pawn that has just passed c3.
    expect(game.moves().length).toBeGreaterThan(0);
    expect(game.moves().every((m) => !m.ep)).toBe(true);
  });
});

describe('breaking squares', () => {
  const smash = (at: string): MadAct => ({ a: 'break', sq: sq(at) });

  it('costs 20 coins and the turn, up to 3 per player', () => {
    const game = started();
    for (const [mine, theirs] of [
      ['a3', 'h7h6'],
      ['b3', 'g7g6'],
      ['c4', 'f7f6'],
    ]) {
      expect(game.act('w', smash(mine!))).toBeTruthy();
      expect(game.turn).toBe('b');
      play(game, theirs!);
    }
    expect(game.view('w').storage).toBe(40);
    expect(game.view('w').breaks).toEqual({ w: 3, b: 0 });
    expect(game.act('w', smash('d4'))).toBeNull();
    expect(game.view('b').board[sq('a3')]).toBe(BROKEN);
  });

  it('only works on empty squares away from both kings, with coins to pay for it', () => {
    const game = MadnessChess.at('4k3/8/8/R7/3n4/8/8/4K3 w - - 0 1', { w: 20, b: 0 });
    for (const at of ['d4', 'd2', 'f1', 'e7', 'd8', 'e1']) {
      expect(game.act('w', smash(at)), at).toBeNull();
    }
    expect(game.act('w', smash('d5'))).toBeTruthy();
    expect(game.problem('b', smash('b3'))).toMatch(/costs 20/);
    play(game, 'e8e7');
    expect(game.act('w', smash('a4'))).toBeNull();
  });

  it('only works where one of your pieces could go', () => {
    const game = started();
    // Pawns reach straight ahead, not the squares they guard.
    const near = 'a3 b3 c3 d3 e3 f3 g3 h3 a4 b4 c4 d4 e4 f4 g4 h4'.split(' ').map(sq);
    expect(game.squares('break')).toEqual(near);
    expect(game.problem('w', smash('d5'))).toMatch(/can reach/);
    expect(game.act('w', smash('d5'))).toBeNull();
    play(game, 'd2d4 a7a6');
    expect(game.squares('break')).toContain(sq('d5'));
    // The bishop on c1 now sees h6; nothing reaches e5.
    expect(game.squares('break')).toContain(sq('h6'));
    expect(game.act('w', smash('e5'))).toBeNull();
    expect(game.act('w', smash('d5'))).toBeTruthy();
    // It is in the way of the pawn from now on.
    play(game, 'a6a5');
    expect(game.moves(sq('d4'))).toEqual([]);
  });

  it('stops pieces and pawns but not knights', () => {
    const game = MadnessChess.at('4k3/8/8/8/8/x7/P2x4/R1BNK2R w KQ - 0 1', { w: 0, b: 0 });
    const to = (at: string) => game.moves(sq(at)).map((m) => m.to);
    expect(to('a2')).toEqual([]);
    expect(to('a1')).toEqual([sq('b1')]);
    expect(to('c1')).toEqual([sq('b2')]);
    expect(to('d1')).toContain(sq('e3'));
    expect(to('d1')).not.toContain(sq('d2'));
    // A broken square in the way also stops castling and shields a king from a rook.
    const shield = MadnessChess.at('4r1k1/8/8/4x3/8/8/8/R2xK3 w Q - 0 1', { w: 0, b: 0 });
    expect(shield.view('w').check).toBe(false);
    expect(shield.moves().some((m) => m.castle)).toBe(false);
  });
});

describe('in check', () => {
  it('leaves only chess moves, and donating', () => {
    const game = MadnessChess.at(
      '4k3/8/8/8/4r3/8/P7/4K3 w - - 0 1',
      { w: 50, b: 0 },
      {},
      { e4: 9 },
    );
    expect(game.view('w').check).toBe(true);
    expect(game.act('w', { a: 'bribe', sq: sq('e4'), coins: 50 })).toBeNull();
    expect(game.act('w', { a: 'offer', sq: sq('e4'), coins: 50 })).toBeNull();
    expect(game.act('w', { a: 'break', sq: sq('e6') })).toBeNull();
    expect(game.act('w', move('a2a3'))).toBeNull();
    expect(game.act('w', { a: 'donate', sq: sq('a2'), coins: 5 })).toBeTruthy();
    expect(game.act('w', move('e1d1'))).toBeTruthy();
  });
});

describe('how a game ends', () => {
  it('is won by checkmate', () => {
    const game = started();
    play(game, 'f2f3 e7e5 g2g4 d8h4');
    const v = game.view('w');
    expect(v).toMatchObject({ phase: 'over', status: 'checkmate', winner: 'b', resigned: false });
    expect(game.act('w', move('e1f2'))).toBeNull();
  });

  it('is won when the other player resigns, also out of turn', () => {
    const game = started();
    game.act('b', { a: 'resign' });
    expect(game.view('w')).toMatchObject({ phase: 'over', winner: 'w', resigned: true });
  });

  it('is drawn by stalemate and with bare kings only', () => {
    const stale = MadnessChess.at('k7/8/1K6/8/8/8/8/2Q5 w - - 0 1', { w: 0, b: 0 });
    play(stale, 'c1c7');
    expect(stale.view('w')).toMatchObject({ status: 'stalemate', winner: null });
    // A lone knight is still a game here: broken squares can help it mate.
    const knight = MadnessChess.at('4k3/8/8/8/8/8/3p4/N3K3 w - - 0 1', { w: 0, b: 0 });
    play(knight, 'e1d2');
    expect(knight.phase).toBe('playing');
    const bare = MadnessChess.at('4k3/8/8/8/8/8/3p4/4K3 w - - 0 1', { w: 0, b: 0 });
    play(bare, 'e1d2');
    expect(bare.view('w')).toMatchObject({ status: 'insufficient', phase: 'over' });
  });

  it('is drawn when a position comes up three times', () => {
    const game = started();
    play(game, 'g1f3 g8f6 f3g1 f6g8 g1f3 g8f6 f3g1');
    expect(game.phase).toBe('playing');
    play(game, 'f6g8');
    expect(game.view('w').status).toBe('repetition');
  });
});

describe('what each player may know', () => {
  /** Two games that differ only in what black keeps secret must look the same to white. */
  it("never shows the other player's coins, storage, frustration or donations", () => {
    const secret = (black: number[]) => {
      const game = started(EVEN, black);
      play(game, 'e2e4 b8c6');
      play(game, 'd2d4 c6b8 a2a3 b8c6 a3a4');
      game.act('b', { a: 'donate', sq: sq('c6'), coins: 3 });
      play(game, 'c6b8');
      return game.view('w');
    };
    const poor = secret([5, 5, 5, 5, 0, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5]);
    const rich = secret([9, 60, 9, 60, 0, 9, 9, 9, 5, 5, 5, 5, 5, 5, 5, 5]);
    expect(poor).toEqual(rich);
    expect(poor.log.some((e) => e.t === 'donate')).toBe(false);
  });

  it('tells a player about their own pieces and donations', () => {
    const game = started();
    game.act('w', { a: 'donate', sq: sq('d1'), coins: 15 });
    expect(game.view('w').worth[sq('d1')]).toBe(25);
    expect(game.view('w').donated).toBe(true);
    expect(game.view('w').log).toHaveLength(1);
    expect(game.view('b').donated).toBe(false);
    expect(game.view('b').log).toHaveLength(0);
  });

  it('gives no reason for a refused bribe', () => {
    const tried = (moves: number) => {
      const game = MadnessChess.at(
        '4k3/8/8/3n4/8/8/8/3RK3 w - - 0 1',
        { w: 50, b: 0 },
        { d5: 45 },
        { d5: moves },
      );
      return game.act('w', { a: 'bribe', sq: sq('d5'), coins: 30 });
    };
    expect(tried(1)).toEqual(tried(12));
  });
});

describe('reading what a browser asks for', () => {
  it('takes the actions there are, and nothing extra', () => {
    const acts: MadAct[] = [
      { a: 'split', coins: EVEN },
      { a: 'move', from: 12, to: 28, promo: 0, rage: false },
      { a: 'move', from: 52, to: 60, promo: 4, rage: true },
      { a: 'bribe', sq: 3, coins: 40 },
      { a: 'offer', sq: 63, coins: 1 },
      { a: 'donate', sq: 0, coins: 7 },
      { a: 'break', sq: 36 },
      { a: 'answer', yes: false },
      { a: 'resign' },
    ];
    for (const act of acts) expect(readAct({ ...act, extra: 'x' })).toEqual(act);
    expect(readAct({ a: 'move', from: 12, to: 28 })).toEqual(acts[1]);
  });

  it('turns down everything else', () => {
    for (const junk of [
      null,
      7,
      'resign',
      [],
      {},
      { a: 'win' },
      { a: 'split' },
      { a: 'split', coins: EVEN.slice(1) },
      { a: 'split', coins: EVEN.map(String) },
      { a: 'move', to: 28 },
      { a: 'move', from: 12, to: 64 },
      { a: 'move', from: -1, to: 28 },
      { a: 'bribe', sq: 3 },
      { a: 'bribe', sq: 3.5, coins: 4 },
      { a: 'offer', sq: 3, coins: '9' },
      { a: 'donate', sq: 3, coins: NaN },
      { a: 'break', sq: '3' },
      { a: 'answer', yes: 1 },
    ])
      expect(readAct(junk), JSON.stringify(junk)).toBeNull();
  });
});

describe('random games', () => {
  /**
   * Plays a game of random actions, about half of them refused. The same seed always gives the
   * same game. `check` sees each action before it is played.
   */
  function randomGame(
    seed: number,
    check: (game: MadnessChess, by: Color, act: MadAct) => (e: MadEvent | null) => void,
  ) {
    const rnd = () => {
      seed = (seed * 48271) % 2147483647;
      return seed / 2147483647;
    };
    const pick = <T>(list: readonly T[]) => list[Math.floor(rnd() * list.length)]!;
    const game = started();
    for (let step = 0; step < 160 && game.phase === 'playing'; step++) {
      const by = game.actor;
      const at = Math.floor(rnd() * 64);
      const price = 1 + Math.floor(rnd() * 25);
      const tries: MadAct[] = [
        { a: 'bribe', sq: at, coins: price },
        { a: 'offer', sq: at, coins: price },
        { a: 'donate', sq: at, coins: price },
        { a: 'break', sq: at },
        { a: 'answer', yes: rnd() < 0.5 },
      ];
      const moves = game.moves(undefined, false);
      const rages = game.moves(undefined, true);
      const m = rages.length && rnd() < 0.5 ? pick(rages) : moves.length ? pick(moves) : null;
      if (m) {
        const act = { a: 'move' as const, from: m.from, to: m.to, promo: m.promo || QUEEN };
        tries.push(rages.includes(m) ? { ...act, rage: true } : act);
      }
      const act = pick(tries);
      const after = check(game, by, act);
      after(game.act(by, act));
    }
  }

  it('never lose or invent coins, and always leave a playable position', () => {
    for (let seed = 1; seed <= 40; seed++) {
      let coins = 500;
      const seen = new Set<MadEvent['t']>();
      randomGame(seed, (game, by, act) => {
        const purse = game.view(by).storage;
        const allowed = game.problem(by, act) === null;
        return (e) => {
          expect(e !== null).toBe(allowed);
          if (!e) return;
          seen.add(e.t);
          if (e.t === 'bribe') coins -= purse - game.view(by).storage;
          if (e.t === 'break') coins -= 20;
          expect(total(game)).toBe(coins);
          const { board, worth, moved } = game.view('w');
          // Both kings stay, and the player who has just acted is never left in check.
          expect(game.chess.kingSquare(1)).toBeGreaterThanOrEqual(0);
          expect(game.chess.kingSquare(-1)).toBeGreaterThanOrEqual(0);
          if (game.turn !== by) expect(game.chess.inCheck(by === 'w' ? 1 : -1)).toBe(false);
          board.forEach((p, i) => {
            if (p === 0 || p === BROKEN) expect([worth[i], moved[i]]).toEqual([null, 0]);
          });
          expect(game.view(other(by)).storage).toBeGreaterThanOrEqual(0);
        };
      });
      if (seed === 1) expect(seen.size).toBeGreaterThan(3);
    }
  });

  it('can be played from only what one player is told', () => {
    for (let seed = 1; seed <= 12; seed++)
      randomGame(seed, (game, by, act) => {
        // Sent as text, as the server does.
        const known = MadnessChess.known(JSON.parse(JSON.stringify(game.view(by))) as MadView);
        expect(known.view(by)).toEqual(game.view(by));
        expect(known.problem(by, act)).toBe(game.problem(by, act));
        if (act.a === 'bribe') return () => undefined;
        const expected = known.act(by, act);
        return (e) => {
          expect(expected).toEqual(e);
          const real = game.view(by);
          const { storage, gain, ...rest } = known.view(by);
          // Only what a captured piece was worth, and a repeated position, are news.
          if (e?.t !== 'move' || !e.move.captured) expect(real).toMatchObject({ storage, gain });
          if (real.status !== 'repetition') expect(real).toMatchObject(rest);
        };
      });
  });
});
