import { squareOf } from '@frontier/shared/chess';
import { MadnessChess, type MadAct, type MadTable } from '@frontier/shared/madness-chess';
import type { ClientMessage, RoomGame, Seat, ServerMessage } from '@frontier/shared/rooms';
import { describe, expect, it } from 'vitest';
import { RoomCore, type Connection, type OpenRoom } from './room';

class FakeConnection implements Connection {
  seat: Seat | null = null;
  open = true;
  inbox: ServerMessage[] = [];
  /** The player's own count of what they have asked for. */
  k = 0;
  send(m: ServerMessage) {
    this.inbox.push(JSON.parse(JSON.stringify(m)) as ServerMessage);
  }
  close() {
    this.open = false;
  }
  /** Every version of the game this player was told. */
  get told(): MadTable[] {
    return this.inbox.flatMap((m) => {
      if (m.t === 'state') return [m.d as MadTable];
      return m.t === 'welcome' && m.state !== undefined ? [m.state as MadTable] : [];
    });
  }
  get now(): MadTable {
    return this.told.at(-1)!;
  }
}

const sq = squareOf;
/** 10 coins on every piece, 100 in storage. */
const EVEN: number[] = Array.from({ length: 16 }, (_, i) => (i === 4 ? 0 : 10));
const move = (text: string, rage = false): MadAct => ({
  a: 'move',
  from: sq(text.slice(0, 2)),
  to: sq(text.slice(2, 4)),
  rage,
});

function open(room: OpenRoom | null = null) {
  const all: FakeConnection[] = [];
  let ids = 0;
  const core = new RoomCore(
    room,
    () => `id-${++ids}`,
    () => all.filter((c) => c.open),
  );
  const connect = (who: string, game: RoomGame = 'madness-chess') => {
    const c = new FakeConnection();
    all.push(c);
    const role = who === 'arun' ? 'host' : 'join';
    const hello: Extract<ClientMessage, { t: 'hello' }> = {
      t: 'hello',
      role,
      secret: 'unused',
      player: { name: who, avatar: '🙂' },
      ...(role === 'host' ? { game } : {}),
    };
    core.hello(c, who, 'arun', hello);
    const welcome = c.inbox.find((m) => m.t === 'welcome');
    c.k = welcome?.t === 'welcome' ? welcome.k : 0;
    return c;
  };
  const ask = (c: FakeConnection, d: unknown) => core.act(c, { t: 'act', k: ++c.k, d });
  return { core, connect, ask };
}

function seated() {
  const t = open();
  const host = t.connect('arun');
  const friend = t.connect('bala');
  return { ...t, host, friend };
}

function playing(mine: number[] = EVEN, theirs: number[] = EVEN) {
  const t = seated();
  t.ask(t.host, { a: 'split', coins: mine });
  t.ask(t.friend, { a: 'split', coins: theirs });
  return t;
}

describe('starting a game of Madness Chess', () => {
  it('begins when the friend sits down, with the owner of the room as White', () => {
    const { connect } = open();
    const host = connect('arun');
    expect(host.told).toHaveLength(0);
    const friend = connect('bala');
    expect(host.now.view).toMatchObject({ me: 'w', phase: 'split' });
    expect(friend.now.view).toMatchObject({ me: 'b', phase: 'split' });
    expect(friend.now.id).toBe(host.now.id);
  });

  it('lets both split at the same time, in any order, and starts once both are ready', () => {
    for (const first of ['host', 'friend'] as const) {
      const t = seated();
      const second = first === 'host' ? 'friend' : 'host';
      t.ask(t[first], { a: 'split', coins: EVEN });
      expect(t[first].now.view).toMatchObject({ phase: 'split', storage: 100 });
      expect(t[second].now.view).toMatchObject({ phase: 'split', storage: 0 });
      const { me } = t[first].now.view;
      expect(t[second].now.view.ready[me]).toBe(true);
      t.ask(t[second], { a: 'split', coins: EVEN });
      for (const c of [t.host, t.friend]) expect(c.now.view.phase).toBe('playing');
    }
  });

  it('leaves the other games to the players', () => {
    const { connect, ask, core } = open();
    const host = connect('arun', 'chess');
    const friend = connect('bala');
    ask(host, { a: 'start', w: 0 });
    expect(friend.told).toHaveLength(0);
    expect(friend.inbox.at(-1)).toMatchObject({ t: 'act', d: { a: 'start', w: 0 } });
    expect(core.room?.madness).toBeUndefined();
  });
});

describe('what the server tells', () => {
  /**
   * Plays the same game with different secrets on Black's side and returns every message White
   * got, word for word.
   */
  const heard = (coins: number[], donations: number[]) => {
    const t = playing(EVEN, coins);
    const [d1, d2] = donations;
    t.ask(t.host, move('e2e4'));
    if (d1) t.ask(t.friend, { a: 'donate', sq: sq('d8'), coins: d1 });
    t.ask(t.friend, move('b8c6'));
    t.ask(t.host, { a: 'offer', sq: sq('c6'), coins: 30 });
    t.ask(t.friend, { a: 'answer', yes: false });
    t.ask(t.host, move('d2d4'));
    if (d2) t.ask(t.friend, { a: 'donate', sq: sq('c6'), coins: d2 });
    // Bribes that fail for different reasons.
    t.ask(t.friend, { a: 'bribe', sq: sq('d4'), coins: 10 + (d2 ?? 0) });
    t.ask(t.host, move('g1f3'));
    t.ask(t.friend, { a: 'break', sq: sq('e5') });
    t.ask(t.host, { a: 'bribe', sq: sq('c6'), coins: 1 });
    // Nothing here reaches c6, so that was turned down.
    t.ask(t.host, move('d4d5'));
    t.ask(t.friend, move('a7a6'));
    return t.host.inbox;
  };

  it("never tells anything that depends on the other player's secrets, not even by when", () => {
    const poor = [5, 5, 5, 5, 0, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5];
    const rich = [9, 20, 9, 60, 0, 9, 9, 9, 5, 5, 5, 5, 5, 5, 5, 5];
    expect(heard(poor, [40, 3])).toEqual(heard(rich, []));
    expect(heard(poor, [40, 3]).length).toBeGreaterThan(14);
  });

  it('tells a captured piece’s worth to the capturer only', () => {
    const coins = [...EVEN];
    coins[11] = 37; // The pawn on the d-file.
    const t = playing(EVEN, coins);
    t.ask(t.host, move('e2e4'));
    t.ask(t.friend, move('d7d5'));
    expect(JSON.stringify(t.host.inbox)).not.toContain('37');
    t.ask(t.host, move('e4d5'));
    expect(t.host.now.view).toMatchObject({ storage: 137, gain: { coins: 37 } });
    expect(t.friend.now.view).toMatchObject({ storage: 73, gain: null });
  });

  it('tells the worth of a piece that changes sides to its new owner', () => {
    const coins = [...EVEN];
    coins[1] = 23; // The knight on b8.
    const t = playing(EVEN, coins);
    t.ask(t.host, { a: 'offer', sq: sq('b8'), coins: 41 });
    expect(t.friend.now.view.offer).toMatchObject({ by: 'w', coins: 41 });
    expect(t.host.now.view.worth[sq('b8')]).toBeNull();
    t.ask(t.friend, { a: 'answer', yes: true });
    expect(t.host.now.view.worth[sq('b8')]).toBe(23);
    expect(t.friend.now.view.worth[sq('b8')]).toBeNull();
    expect(t.friend.now.view.storage).toBe(250 - 163 + 41);
  });
});

describe('refereeing', () => {
  it('answers a refused action without changing anything or telling the other player', () => {
    const t = playing();
    const before = t.friend.told.length;
    const { view } = t.host.now;
    for (const d of [
      move('e2e5'),
      move('e7e5'),
      { a: 'move', to: sq('e4') },
      { a: 'split', coins: EVEN },
      { a: 'answer', yes: true },
      { a: 'bribe', sq: sq('d7'), coins: 10 },
      { a: 'donate', sq: sq('d1'), coins: 101 },
      { a: 'again' },
      'nonsense',
      null,
    ]) {
      const heard = t.host.told.length;
      t.ask(t.host, d);
      expect(t.host.told).toHaveLength(heard + 1);
      expect(t.host.inbox.at(-1)).toMatchObject({ t: 'state', k: t.host.k });
      expect(t.host.now.view).toEqual(view);
    }
    // Nor may Black move for White, or before White has.
    t.ask(t.friend, move('e2e4'));
    t.ask(t.friend, move('e7e5'));
    expect(t.host.now.view).toEqual(view);
    expect(t.friend.told).toHaveLength(before + 2);
  });

  it('does a resent action once', () => {
    const t = playing();
    t.core.act(t.host, { t: 'act', k: 2, d: { a: 'donate', sq: sq('d1'), coins: 5 } });
    t.core.act(t.host, { t: 'act', k: 2, d: { a: 'donate', sq: sq('d1'), coins: 5 } });
    expect(t.host.now.view.storage).toBe(95);
    expect(t.host.now.view.worth[sq('d1')]).toBe(15);
  });

  it('gives a player who comes back everything, even after the server has slept', () => {
    // White takes a knight's coins and a pawn goes missing; Black breaks a square and rages.
    const t = playing();
    const both: [FakeConnection, unknown][] = [
      [t.host, move('e2e4')],
      [t.friend, { a: 'break', sq: sq('e5') }],
      [t.host, { a: 'offer', sq: sq('b8'), coins: 20 }],
      [t.friend, { a: 'answer', yes: true }],
      [t.friend, move('d7d5')],
      [t.host, { a: 'donate', sq: sq('b8'), coins: 6 }],
      [t.host, move('e4d5')],
      [t.friend, move('d8d5')],
      [t.host, move('b1c3')],
      [t.friend, move('a7a6')],
      [t.host, move('c3d5')],
      [t.friend, move('a6a5', true)],
    ];
    for (const [who, d] of both) t.ask(who, d);
    const { view } = t.friend.now;
    expect(view).toMatchObject({ raging: true, turn: 'b', rage: { b: 'used' }, breaks: { b: 1 } });
    expect(view.turned[sq('b8')]).toBe(true);
    expect(view.moved[sq('d5')]).toBe(2);

    const woken = open(structuredClone(t.core.room));
    const host = woken.connect('arun');
    const friend = woken.connect('bala');
    expect(friend.now).toEqual(t.friend.now);
    expect(host.now).toEqual(t.host.now);
    expect(friend.k).toBe(t.friend.k);
    // And the game goes on from there.
    woken.ask(friend, move('a5a4'));
    expect(host.now.view).toMatchObject({ turn: 'w', raging: false });
    expect(host.now.id).toBe(t.host.now.id);
  });

  it('keeps an open offer for a player who comes back', () => {
    const t = playing();
    t.ask(t.host, { a: 'offer', sq: sq('d8'), coins: 12 });
    t.friend.open = false;
    t.core.gone(t.friend);
    const back = t.connect('bala');
    expect(back.now.view).toMatchObject({ actor: 'b', offer: { by: 'w', coins: 12 } });
    t.ask(back, { a: 'answer', yes: false });
    expect(t.host.now.view).toMatchObject({ actor: 'w', offer: null, offered: true });
  });
});

describe('after the game', () => {
  it('plays a rematch with colours swapped once both have asked', () => {
    const t = playing();
    const { id } = t.host.now;
    t.ask(t.host, { a: 'again' }); // Too early: nobody has won yet.
    t.ask(t.host, { a: 'resign' });
    expect(t.friend.now).toMatchObject({
      view: { phase: 'over', winner: 'b', resigned: true },
      again: { mine: false, theirs: false },
    });
    t.ask(t.host, { a: 'again' });
    t.ask(t.host, { a: 'again' });
    expect(t.host.now).toMatchObject({ id, again: { mine: true, theirs: false } });
    expect(t.friend.now).toMatchObject({ id, again: { mine: false, theirs: true } });
    t.ask(t.friend, { a: 'again' });
    expect(t.host.now.id).not.toBe(id);
    expect(t.host.now).toMatchObject({
      view: { me: 'b', phase: 'split', log: [] },
      again: { mine: false, theirs: false },
    });
    expect(t.friend.now.view.me).toBe('w');
  });

  it('forgets the game when the friend leaves; the next friend gets a new one', () => {
    const t = playing();
    t.ask(t.host, move('e2e4'));
    const { id } = t.host.now;
    const heard = t.host.told.length;
    t.core.leave(t.friend);
    expect(t.core.room?.madness).toBeUndefined();
    t.ask(t.host, move('d2d4'));
    expect(t.host.told).toHaveLength(heard);
    const next = t.connect('chitra');
    expect(next.now.id).not.toBe(id);
    expect(next.now.view).toMatchObject({ me: 'b', phase: 'split', storage: 0 });
    expect(t.host.now.view).toMatchObject({ me: 'w', phase: 'split', storage: 0 });
  });
});

it('replays a long game quickly enough to wake up between moves', () => {
  const t = playing();
  // Random quiet moves, so that it goes on for long.
  const game = new MadnessChess();
  game.act('w', { a: 'split', coins: EVEN });
  game.act('b', { a: 'split', coins: EVEN });
  let seed = 11;
  const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  while (game.phase === 'playing' && t.core.room!.madness!.acts.length < 200) {
    const quiet = game.moves().filter((m) => !m.captured && Math.abs(m.piece) !== 6);
    const list = quiet.length ? quiet : game.moves();
    const m = list[Math.floor(random() * list.length)]!;
    const c = game.turn === 'w' ? t.host : t.friend;
    const act: MadAct = { a: 'move', from: m.from, to: m.to, promo: m.promo };
    game.act(game.turn, act);
    t.ask(c, act);
  }
  const started = performance.now();
  const woken = open(structuredClone(t.core.room));
  expect(woken.connect('bala').now.view).toEqual(t.friend.now.view);
  expect(performance.now() - started).toBeLessThan(1000);
});
