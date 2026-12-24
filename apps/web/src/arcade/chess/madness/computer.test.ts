import { describe, expect, it } from 'vitest';
import { Chess, squareOf, type Color } from '@frontier/shared/chess';
import { MadnessChess, type MadAct, type MadEvent } from '@frontier/shared/madness-chess';
import { LEVELS, type Level } from '../ai';
import { think } from './computer';
import { believe, positionKey, startNotes, takeNotes, type Notes } from './notes';
import { randomSplit, SPLITS } from './splits';

const sq = squareOf;

/** A tiny repeatable random generator. */
const random = (seed: number) => () => {
  seed = (seed * 48271) % 2147483647;
  return seed / 2147483647;
};

/** Notes for a position that didn't start from the beginning: places are made up. */
function notesFor(game: MadnessChess, me: Color): Notes {
  const notes = startNotes(me);
  const view = game.view(me);
  notes.pieces = view.board.map((p, i) =>
    p === 0 ? null : { home: p > 0 ? 'w' : 'b', place: placeOf(p, i), worth: null, above: 0 },
  );
  takeNotes(notes, view);
  return notes;
}
/** Queens, rooks and so on get a place where such a piece starts. */
const placeOf = (piece: number, at: number) => [0, 8 + (at & 7), 1, 2, 0, 3, 4][Math.abs(piece)]!;

const decide = (game: MadnessChess, me: Color, level: Level = 'hell', seed = 5) =>
  think(game.view(me), notesFor(game, me), level, random(seed), 400);

/** Plays moves such as 'e2e4 e7e5' and keeps `me`'s notes. */
function play(game: MadnessChess, moves: string, notes?: Notes) {
  for (const m of moves.split(' ')) {
    const act: MadAct = { a: 'move', from: sq(m.slice(0, 2)), to: sq(m.slice(2, 4)) };
    expect(game.act(game.turn, act), m).toBeTruthy();
    if (notes) takeNotes(notes, game.view(notes.me));
  }
}

function started(white: readonly number[], black: readonly number[]) {
  const game = new MadnessChess();
  game.act('w', { a: 'split', coins: white });
  game.act('b', { a: 'split', coins: black });
  return game;
}

describe("the computer and the other player's secrets", () => {
  /** The same moves, but black has hidden different amounts and made a donation. */
  function whiteToMove(black: readonly number[]) {
    const game = started(SPLITS.balanced, black);
    const notes = startNotes('w');
    play(game, 'e2e4 b8c6 d2d4 c6e5 g1f3 e5c6 f1b5 c6b8 b5a4 b8c6 a2a3', notes);
    game.act('b', { a: 'donate', sq: sq('c6'), coins: 2 });
    takeNotes(notes, game.view('w'));
    play(game, 'a7a6', notes);
    return { game, notes, view: game.view('w') };
  }

  it('decides the same whatever they hide', () => {
    const poor = whiteToMove(SPLITS.saver);
    const rich = whiteToMove(SPLITS.loyal);
    expect(poor.game.view('b').storage).not.toBe(rich.game.view('b').storage);
    // All it is ever given is its view and its notes, and neither shows the difference.
    expect(poor.view).toEqual(rich.view);
    expect(poor.notes).toEqual(rich.notes);
    for (const level of ['easy', 'normal', 'difficult'] as const) {
      // No hurry, so a slow machine makes no difference either.
      const [a, b] = [poor, rich].map((g) => think(g.view, g.notes, level, random(7), 1e6));
      expect(a, level).toEqual(b);
    }
  }, 60_000);
});

describe('what the computer does', () => {
  it('bribes a queen that has moved a lot and is in reach', () => {
    const at = (moved: number) =>
      MadnessChess.at(
        '3r2k1/5ppp/8/3q4/8/8/5PPP/3Q1RK1 w - - 0 1',
        { w: 70, b: 0 },
        { d5: 20, d1: 90 },
        { d5: moved },
      );
    for (const seed of [1, 2, 3]) {
      const act = decide(at(9), 'w', 'hell', seed).at(-1)!;
      expect(act).toMatchObject({ a: 'bribe', sq: sq('d5') });
      expect(at(9).act('w', act)).toMatchObject({ t: 'bribe', ok: true });
      // After one move no piece is frustrated, and the computer knows that.
      expect(decide(at(1), 'w', 'hell', seed).some((a) => a.a === 'bribe')).toBe(false);
    }
  });

  it('prefers checkmate to money', () => {
    const game = MadnessChess.at(
      '6k1/5ppp/8/3q4/8/8/8/K2QR3 w - - 0 1',
      { w: 100, b: 0 },
      {},
      { d5: 9 },
    );
    const acts = decide(game, 'w');
    expect(acts).toHaveLength(1);
    game.act('w', acts[0]!);
    expect(game.winner).toBe('w');
  });

  it('repeats a position to save a lost game, never to spoil a won one', () => {
    /** What white plays when the position after `seen` has already come up twice. */
    const play = (fen: string, seen?: MadAct) => {
      const game = MadnessChess.at(fen, { w: 0, b: 0 });
      const notes = notesFor(game, 'w');
      if (seen?.a === 'move') {
        const there = new Chess(fen);
        there.play(seen.from, seen.to);
        notes.seen[positionKey(there.fen())] = 2;
      }
      return think(game.view('w'), notes, 'difficult', random(4), 1e6).at(-1)!;
    };
    const lost = '6k1/5ppp/8/8/8/8/r5PP/6K1 w - - 0 1';
    const again: MadAct = { a: 'move', from: sq('h2'), to: sq('h4') };
    expect(play(lost)).not.toMatchObject(again);
    expect(play(lost, again)).toMatchObject(again);
    const won = '6k1/r4ppp/8/8/8/8/Q5PP/6K1 w - - 0 1';
    const best = play(won);
    expect(play(won, best)).not.toEqual(best);
  });

  it('takes what is free', () => {
    const game = MadnessChess.at('6k1/5ppp/8/3r4/8/2N5/5PPP/6K1 w - - 0 1', { w: 0, b: 0 });
    for (const level of ['normal', 'difficult', 'hell'] as const)
      expect(decide(game, 'w', level).at(-1), level).toMatchObject({
        from: sq('c3'),
        to: sq('d5'),
      });
  });

  it('calms down a piece the other player could bribe', () => {
    // The rook has moved 6 times for 10 coins, and the black rook looks at it.
    const game = MadnessChess.at(
      '3r2k1/5ppp/8/8/8/2P5/3R1PPP/3R2K1 w - - 0 1',
      { w: 60, b: 90 },
      { d2: 10, d1: 90 },
      { d2: 6 },
    );
    const acts = decide(game, 'w', 'difficult');
    for (const act of acts) expect(game.act('w', act)).toBeTruthy();
    // Whatever it did, nothing of its own is left open to a bribe.
    const open = game.squares('bribe').filter((s) => game.view('w').frustrated[s]);
    expect(open).toEqual([]);
  });

  it('sells for a good price but keeps its queen from a cheap one', () => {
    const offered = (at: string, coins: number) => {
      const game = started(SPLITS.saver, SPLITS.saver);
      play(game, 'e2e4 e7e5');
      game.act('w', { a: 'offer', sq: sq(at), coins });
      return decide(game, 'b', 'difficult')[0];
    };
    expect(offered('d8', 30)).toEqual({ a: 'answer', yes: false });
    expect(offered('a7', 110)).toEqual({ a: 'answer', yes: true });
  });

  it('plays whole games by the rules and uses every action', () => {
    const seen = new Set<MadEvent['t'] | 'rage' | 'sold'>();
    const rng = random(11);
    for (let n = 0; n < 6; n++) {
      const game = started(randomSplit(rng), randomSplit(rng));
      const seats = { w: startNotes('w'), b: startNotes('b') };
      const levels: Record<Color, Level> = { w: LEVELS[n % 4]!, b: LEVELS[(n + 1) % 3]! };
      for (let step = 0; step < 150 && game.phase === 'playing'; step++) {
        const by = game.actor;
        const acts = think(game.view(by), seats[by], levels[by], rng, 12);
        expect(game.problem(by, acts[0]!), JSON.stringify(acts[0])).toBeNull();
        for (const act of acts) {
          // Its last piece may have been left without a second move.
          const e = game.act(by, act);
          if (!e) break;
          seen.add(e.t === 'move' && e.rage ? 'rage' : e.t === 'buy' && e.ok ? 'sold' : e.t);
          for (const c of ['w', 'b'] as const)
            takeNotes(seats[c], game.view(c), c === by && act.a === 'bribe' ? act.coins : 0);
        }
      }
    }
    for (const kind of ['move', 'donate', 'offer', 'bribe', 'break', 'rage'] as const)
      expect(seen, kind).toContain(kind);
  }, 60_000);
});

describe("guessing the other player's coins", () => {
  /** Black's knight goes back and forth; the computer plays white. */
  function restless() {
    const game = started(SPLITS.balanced, SPLITS.balanced);
    const notes = startNotes('w');
    play(game, 'd2d4 b8c6 e2e4 c6b8 a2a3 b8c6 a3a4 c6b8 h2h3 b8c6 d4d5 h7h6', notes);
    return { game, notes };
  }

  it('grows surer as a piece moves and as the bribe grows', () => {
    const { game, notes } = restless();
    const belief = believe(game.view('w'), notes, 'learning', random(3));
    // Never moved, 5 moves.
    expect(belief.chance(sq('g8'), 100)).toBe(0);
    expect(belief.chance(sq('c6'), 5)).toBeLessThan(belief.chance(sq('c6'), 14));
    expect(belief.chance(sq('c6'), 24)).toBeGreaterThan(0.7);
    // Its own pieces, empty squares and kings are nothing to bribe.
    for (const at of ['d5', 'e5', 'e8']) expect(belief.chance(sq(at), 100)).toBe(0);
  });

  it('learns from a refused bribe', () => {
    const { game, notes } = restless();
    const typical = () => believe(game.view('w'), notes, 'typical', random(3));
    const before = typical();
    expect(game.act('w', { a: 'bribe', sq: sq('c6'), coins: 10 })).toMatchObject({ ok: false });
    takeNotes(notes, game.view('w'), 10);
    const belief = believe(game.view('w'), notes, 'learning', random(3));
    expect(notes).toMatchObject({ worked: 0, failed: 1 });
    expect(belief.chance(sq('c6'), 10)).toBe(0);
    expect(typical().chance(sq('c6'), 10)).toBe(0);
    // Every worth up to 10 is ruled out.
    const left = before.chance(sq('c6'), 20) - before.chance(sq('c6'), 10);
    expect(typical().chance(sq('c6'), 20)).toBeCloseTo(left);
    expect(belief.chance(sq('c6'), 20)).toBeGreaterThan(0.3);
    expect(belief.worth(sq('c6'))).toBeGreaterThan(10);
    // Someone who keeps protecting their pieces is not worth the coins.
    const wiser = believe(game.view('w'), { ...notes, failed: 4 }, 'learning', random(3));
    expect(wiser.chance(sq('c6'), 20)).toBeLessThan(0.7 * belief.chance(sq('c6'), 20));
  });

  it('learns from the worth of what it captures', () => {
    const after = (black: readonly number[]) => {
      const game = started(SPLITS.balanced, black);
      const notes = startNotes('w');
      play(game, 'e2e4 d7d5 e4d5 g8f6 b1c3 f6d5 c3d5', notes);
      expect(notes.found.map((f) => f.worth)).toEqual([black[11], black[6]]);
      const view = game.view('w');
      const guess = (skill: 'typical' | 'learning') =>
        believe(view, notes, skill, random(5)).worth(sq('d8'));
      return { typical: guess('typical'), learning: guess('learning') };
    };
    const cheap = after(SPLITS.saver);
    const loyal = after(SPLITS.loyal);
    expect(cheap.typical).toBe(loyal.typical);
    expect(cheap.learning).toBeLessThan(cheap.typical);
    expect(loyal.learning).toBeGreaterThan(loyal.typical);
  });

  it('keeps track of pieces that change sides and of money that shows', () => {
    const game = started(SPLITS.balanced, SPLITS.saver);
    const notes = startNotes('w');
    play(game, 'e2e4 e7e5', notes);
    game.act('w', { a: 'offer', sq: sq('b8'), coins: 40 });
    game.act('b', { a: 'answer', yes: true });
    takeNotes(notes, game.view('w'));
    expect(notes.pieces[sq('b8')]).toMatchObject({ home: 'b', worth: 8 });
    expect(notes.theirs).toBe(40);
    game.act('b', { a: 'break', sq: sq('d6') });
    takeNotes(notes, game.view('w'));
    expect(notes.theirs).toBe(20);
    const total = believe(game.view('w'), notes, 'learning', random(2)).storage;
    expect(total).toBeGreaterThan(80);
  });
});
