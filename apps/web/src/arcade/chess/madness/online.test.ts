import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Chess, QUEEN, sideOf, squareName, squareOf, type Color } from '@frontier/shared/chess';
import { toolSquares, type MadView, type Tool } from '@frontier/shared/madness-chess';
import { MadnessReferee } from '../../../../../rooms/src/madness';
import { FakeServer, secretOf, sit } from '../../../online/testing';
import { MadnessChessGame, type MadChessHud } from './MadnessChessGame';
import { OnlineMadnessChess } from './online';
import { SPLITS } from './splits';

/** What the 3D board was told to show. */
let shown: string[] = [];
vi.mock('../stage', () => ({
  ChessStage: class {
    view = new Proxy(
      {},
      {
        get: (_, name: string) => () => {
          if (/^(animateMove|breakSquare|turnPiece|setPosition)$/.test(name)) shown.push(name);
        },
      },
    );
    dispose() {}
  },
}));

const sq = squareOf;
/** 10 coins on every piece, 100 in storage. */
const EVEN: number[] = Array.from({ length: 16 }, (_, i) => (i === 4 ? 0 : 10));

function player(server: FakeServer, role: 'host' | 'join') {
  let hud!: MadChessHud;
  const votes = { mine: false, theirs: false };
  const board = new MadnessChessGame({} as HTMLCanvasElement, (h) => (hud = h));
  board.configure({ madOpponent: 'online' });
  board.friend = () => (role === 'host' ? 'Bala' : 'Arun');
  let play!: OnlineMadnessChess;
  const seat = sit(
    server,
    role,
    (client) =>
      (play = new OnlineMadnessChess(
        board,
        (d) => client().act(d),
        (mine, theirs) => Object.assign(votes, { mine, theirs }),
      )),
    'madness-chess',
  );
  return {
    board,
    play,
    votes,
    client: seat.client,
    get hud() {
      return hud;
    },
    move(from: string, to: string) {
      board.tap(sq(from));
      board.tap(sq(to));
    },
    pay(tool: Tool, at: string, coins = 0) {
      board.use(tool);
      board.tap(sq(at));
      board.confirm(coins);
    },
    /** All this player can see, put together again. */
    get sees(): MadView {
      return { ...hud.view, ...hud.secrets! };
    },
  };
}

const wait = (ms = 100) => vi.advanceTimersByTimeAsync(ms);

beforeEach(() => {
  vi.useFakeTimers();
  const page = { addEventListener() {}, removeEventListener() {} };
  vi.stubGlobal('window', { ...page, setTimeout, clearTimeout });
  vi.stubGlobal('document', { ...page, hidden: false });
  vi.stubGlobal('Worker', undefined);
  shown = [];
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

async function seated() {
  const server = new FakeServer();
  const host = player(server, 'host');
  await wait();
  const friend = player(server, 'join');
  await wait();
  /** Both screens agree with what the server would tell each of them. */
  const check = () => {
    const referee = new MadnessReferee(server.core.room!.madness!);
    expect(host.sees).toEqual(referee.state(0).view);
    expect(friend.sees).toEqual(referee.state(1).view);
  };
  return { server, host, friend, check };
}

async function playing(mine = EVEN, theirs = EVEN) {
  const t = await seated();
  t.host.board.split(mine);
  t.friend.board.split(theirs);
  await wait();
  return t;
}

describe('Madness Chess online', () => {
  it('has both players split at the same time and starts when both are ready', async () => {
    const { host, friend, check } = await seated();
    expect(host.hud).toMatchObject({ step: 'split', who: 'w', me: 'w' });
    expect(friend.hud).toMatchObject({ step: 'split', who: 'b', me: 'b' });
    friend.board.split(SPLITS.saver);
    expect(friend.hud.step).toBe('waiting');
    await wait();
    expect(host.hud).toMatchObject({ step: 'split', view: { ready: { b: true } } });
    host.board.split(SPLITS.balanced);
    // The friend was ready, so this can start at once.
    expect(host.hud.step).toBe('playing');
    await wait();
    expect(friend.hud.step).toBe('playing');
    expect(host.hud.view.actor).toBe('w');
    check();
  });

  it('shows a move at once and only once, and on the other device when it arrives', async () => {
    const { host, friend, check } = await playing();
    shown = [];
    host.move('e2', 'e4');
    expect(host.hud.view.board[sq('e4')]).toBe(1);
    expect(shown).toEqual(['animateMove']);
    expect(friend.hud.view.board[sq('e4')]).toBe(0);
    // It is not this player's turn any more.
    host.move('d2', 'd4');
    expect(host.hud.selected).toBe(-1);
    await wait();
    expect(shown).toEqual(['animateMove', 'animateMove']);
    check();
    // Nor does the friend's device let them move the wrong pieces.
    friend.move('d2', 'd4');
    friend.move('e7', 'e6');
    await wait();
    expect(shown).toHaveLength(4);
    expect(host.hud.view.log).toHaveLength(2);
    check();
  });

  it('learns what a captured piece was worth from the server', async () => {
    const coins = [...EVEN];
    coins[11] = 37; // The pawn on the d-file.
    const { host, friend, check } = await playing(EVEN, coins);
    host.move('e2', 'e4');
    await wait();
    friend.move('d7', 'd5');
    await wait();
    host.move('e4', 'd5');
    // Not a wrong number in the meantime.
    expect(host.hud.secrets).toMatchObject({ storage: 100, gain: null });
    await wait();
    expect(host.hud.secrets).toMatchObject({ storage: 137, gain: { coins: 37 } });
    check();
  });

  it('waits for the server to say how a bribe went, and tells both by name', async () => {
    const { host, friend, check } = await playing(EVEN, SPLITS.saver);
    for (const [a, b] of [
      ['b1c3', 'b8c6'],
      ['c3b1', 'c6b8'],
      ['b1c3', 'b8c6'],
      ['d2d4', 'c6d4'],
    ] as const) {
      host.move(a.slice(0, 2), a.slice(2));
      await wait();
      friend.move(b.slice(0, 2), b.slice(2));
      await wait();
    }
    shown = [];
    const { storage } = host.hud.secrets!;
    host.pay('bribe', 'd4', 60);
    expect(host.hud.message).toBe('Offering the bribe…');
    // Nothing else can be done until the answer is here.
    host.move('e2', 'e4');
    host.board.use('donate');
    expect(host.hud).toMatchObject({ selected: -1, tool: null });
    expect(host.hud.view.board[sq('d4')]).toBe(-2);
    await wait();
    expect(host.hud.message).toContain('took the bribe and joins you!');
    expect(host.hud.message).toContain('Bala can rage now!');
    expect(friend.hud.message).toContain('joins Arun! You can rage now!');
    expect(shown).toEqual(['turnPiece', 'turnPiece']);
    expect(host.hud.view.board[sq('d4')]).toBe(2);
    expect(host.hud.secrets!.storage).toBe(storage - 60);
    check();
  });

  it('passes an offer to the friend and the answer back', async () => {
    const { host, friend, check } = await playing();
    host.pay('offer', 'b8', 30);
    await wait();
    expect(friend.hud.view).toMatchObject({ actor: 'b', offer: { sq: sq('b8'), coins: 30 } });
    // The offer is out: White has to wait.
    host.move('e2', 'e4');
    friend.board.answer(false);
    expect(friend.hud.message).toBe('You said no. Arun still has a turn.');
    await wait();
    expect(host.hud.message).toBe('Bala said no. You still have a turn.');
    host.move('e2', 'e4');
    await wait();
    friend.pay('offer', 'g1', 20);
    await wait();
    host.board.answer(true);
    await wait();
    expect(friend.hud.message).toBe('You bought the white knight on g1 for 20 coins.');
    expect(friend.hud.secrets!.worth[sq('g1')]).toBe(10);
    expect(host.hud.secrets!.storage).toBe(120);
    check();
  });

  it('keeps a donation to the player who made it', async () => {
    const { host, friend, check } = await playing();
    const before = friend.hud;
    host.pay('donate', 'd1', 15);
    // The next thing can be started before the server has confirmed it.
    host.board.tap(sq('e2'));
    await wait();
    expect(host.hud.selected).toBe(sq('e2'));
    expect(host.hud.secrets!.worth[sq('d1')]).toBe(25);
    expect(friend.hud).toBe(before);
    check();
  });

  it('plays the second move of a rage online', async () => {
    const { host, friend, check } = await playing();
    for (const [a, b] of [
      ['e2e4', 'b8c6'],
      ['d2d4', 'c6d4'],
      ['d1d4', 'a7a6'],
    ] as const) {
      host.move(a.slice(0, 2), a.slice(2));
      await wait();
      friend.move(b.slice(0, 2), b.slice(2));
      await wait();
    }
    host.move('a2', 'a3');
    await wait();
    friend.board.rage();
    friend.move('a6', 'a5');
    expect(friend.hud.message).toBe('Rage! One more move.');
    await wait();
    expect(host.hud.message).toBe('Bala rages!');
    expect(host.hud.view).toMatchObject({ raging: true, turn: 'b' });
    friend.move('a5', 'a4');
    await wait();
    expect(host.hud.view).toMatchObject({ raging: false, turn: 'w' });
    check();
  });

  it('sends what was done while the connection was down, without a step back', async () => {
    const { server, host, friend, check } = await playing();
    server.reachable = false;
    server.cut(secretOf('host'));
    host.move('e2', 'e4');
    await wait(3000);
    expect(friend.hud.view.log).toHaveLength(0);
    shown = [];
    server.reachable = true;
    await wait(10_000);
    // One move on the friend's board; nothing moved again on White's.
    expect(shown).toEqual(['animateMove']);
    expect(friend.hud.view.turn).toBe('b');
    check();

    // Several things happen while the friend is away: their board jumps to how it is now.
    friend.move('e7', 'e5');
    await wait();
    server.cut(secretOf('join'));
    host.pay('donate', 'd1', 5);
    host.pay('break', 'h5');
    await wait(5);
    shown = [];
    await wait(2000);
    expect(friend.hud.view.log.at(-1)).toMatchObject({ t: 'break' });
    check();
  });

  it('puts everything back after the page was reloaded', async () => {
    const { server, host, friend } = await playing();
    host.move('e2', 'e4');
    await wait();
    friend.pay('break', 'e5');
    await wait();
    host.pay('offer', 'b8', 25);
    await wait();
    friend.board.answer(true);
    await wait();
    friend.move('d7', 'd5');
    await wait();
    const seen = friend.sees;
    friend.client.stop();
    shown = [];
    const back = player(server, 'join');
    await wait();
    expect(back.hud.step).toBe('playing');
    expect(back.sees).toEqual(seen);
    expect(back.sees.turned[sq('b8')]).toBe(true);
    expect(shown.at(-1)).toBe('setPosition');
    host.move('e4', 'd5');
    await wait();
    back.move('d8', 'd5');
    await wait();
    expect(host.hud.view.board[sq('d5')]).toBe(-QUEEN);
    expect(host.sees.log).toHaveLength(seen.log.length + 2);
  });

  it('ends for both, and plays again with colours swapped', async () => {
    const { host, friend, check } = await playing();
    friend.board.resign();
    expect(friend.hud).toMatchObject({ step: 'over', view: { winner: 'w', resigned: true } });
    await wait();
    expect(host.hud).toMatchObject({ step: 'over', earned: 0, view: { winner: 'w' } });
    const { crowns } = host.hud.save;
    expect(crowns).toBe(0);
    host.play.again();
    host.play.again();
    await wait();
    expect(host.votes).toEqual({ mine: true, theirs: false });
    expect(friend.votes).toEqual({ mine: false, theirs: true });
    friend.play.again();
    await wait();
    expect(host.votes).toEqual({ mine: false, theirs: false });
    expect(host.hud).toMatchObject({ step: 'split', me: 'b', message: '' });
    expect(friend.hud).toMatchObject({ step: 'split', me: 'w' });
    host.board.split(EVEN);
    friend.board.split(EVEN);
    await wait();
    friend.move('e2', 'e4');
    await wait();
    expect(host.hud.view.actor).toBe('b');
    check();
  });

  it('goes back to the lobby when the friend leaves, but keeps a result on screen', async () => {
    const { host, friend } = await playing();
    friend.client.leave();
    await wait();
    expect(host.hud.step).toBe('setup');

    const again = await playing();
    again.friend.board.resign();
    await wait();
    again.friend.client.leave();
    await wait();
    expect(again.host.hud.step).toBe('over');
  });

  it('keeps both screens right through whole games with bad connections', async () => {
    let seed = 7;
    const rng = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
    const any = <T>(list: readonly T[]) => list[Math.floor(rng() * list.length)]!;
    const done = new Set<string>();
    for (let n = 0; n < 4; n++) {
      const { server, host, friend, check } = await playing(SPLITS.balanced, SPLITS.saver);
      const all: Record<Color, typeof host> = { w: host, b: friend };
      for (let step = 0; step < 90 && host.hud.step === 'playing'; step++) {
        const { view } = host.hud;
        const p = all[view.actor];
        if (rng() < 0.1) server.cut(secretOf(rng() < 0.5 ? 'host' : 'join'));
        if (view.offer) p.board.answer(rng() < 0.4);
        else {
          const chess = new Chess(view.fen);
          const moves = chess.moves();
          const tool = any(['bribe', 'offer', 'donate', 'break'] as const);
          const squares = toolSquares(chess, tool);
          if (rng() < 0.45 && squares.length)
            p.pay(tool, squareName(any(squares)), 1 + Math.floor(rng() * 40));
          if (p.hud.view.actor === view.actor && p.hud.step === 'playing') {
            if (rng() < 0.3) p.board.rage();
            const m = any(moves);
            p.board.tap(m.from);
            p.board.tap(m.to);
            if (p.hud.promoting) p.board.promote(QUEEN);
            p.board.cancel();
            if (p.hud.armed) p.board.rage();
          }
        }
        await wait(rng() < 0.2 ? 30 : 1200);
        await wait(1200);
        check();
      }
      for (const e of host.hud.view.log) done.add(e.t);
      expect(sideOf(host.hud.view.board[new Chess(host.hud.view.fen).kingSquare(1)]!)).toBe(1);
      host.client.stop();
      friend.client.stop();
    }
    expect([...done].sort()).toEqual(['break', 'bribe', 'buy', 'donate', 'move']);
  });
});
