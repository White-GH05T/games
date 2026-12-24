import type { ClientMessage, RoomGame, Seat, ServerMessage } from '@frontier/shared/rooms';
import { describe, expect, it } from 'vitest';
import { MAX_CHAT, MAX_LOG, readMessage, RoomCore, type Connection } from './room';

type Hello = Extract<ClientMessage, { t: 'hello' }>;

class FakeConnection implements Connection {
  seat: Seat | null = null;
  open = true;
  inbox: ServerMessage[] = [];
  send(m: ServerMessage) {
    // Copy it, as a real socket would.
    this.inbox.push(structuredClone(m));
  }
  close() {
    this.open = false;
  }
  last<T extends ServerMessage['t']>(t: T) {
    return this.inbox.filter((m) => m.t === t).at(-1) as
      Extract<ServerMessage, { t: T }> | undefined;
  }
  acts() {
    return this.inbox.flatMap((m) => (m.t === 'act' ? [m.d] : []));
  }
}

function setup() {
  const all: FakeConnection[] = [];
  let ids = 0;
  let owner: string | null = null;
  const core = new RoomCore(
    null,
    () => `room-${++ids}`,
    () => all.filter((c) => c.open),
  );
  const connect = (who: string, role: 'host' | 'join', extra: Partial<Hello> = {}) => {
    const c = new FakeConnection();
    all.push(c);
    core.hello(c, who, owner, {
      t: 'hello',
      role,
      secret: 'unused',
      player: { name: who, avatar: '🙂' },
      ...(role === 'host' ? { game: 'chess' as RoomGame } : {}),
      ...extra,
    });
    if (role === 'host' && c.seat === 0) owner ??= who;
    return c;
  };
  const drop = (c: FakeConnection) => {
    c.open = false;
    core.gone(c);
  };
  const act = (c: FakeConnection, k: number, d: unknown, reset?: boolean) =>
    core.act(c, { t: 'act', k, d, ...(reset ? { reset } : {}) });
  const say = (c: FakeConnection, k: number, text: string, now = 1000) =>
    core.say(c, { t: 'say', k, text }, now);
  return { core, connect, drop, act, say };
}

describe('taking a seat', () => {
  it('seats the host and a friend, and tells each about the other', () => {
    const { core, connect } = setup();
    const host = connect('arun', 'host');
    expect(host.last('welcome')).toMatchObject({ seat: 0, game: 'chess', here: [true, false] });
    expect(core.lookup()).toMatchObject({ open: true, game: 'chess', full: false });
    const friend = connect('bala', 'join');
    expect(friend.last('welcome')).toMatchObject({ seat: 1, here: [true, true] });
    expect(host.last('room')?.players[1]).toEqual({ name: 'bala', avatar: '🙂' });
    expect(core.lookup()).toMatchObject({ full: true });
  });

  it('turns away a friend when nobody has opened the room', () => {
    const { connect, core } = setup();
    const c = connect('bala', 'join');
    expect(c.last('error')?.code).toBe('closed');
    expect(c.open).toBe(false);
    expect(core.lookup()).toEqual({ open: false });
  });

  it('turns away a third player, and the host joining their own code', () => {
    const { connect } = setup();
    connect('arun', 'host');
    connect('bala', 'join');
    expect(connect('chitra', 'join').last('error')?.code).toBe('full');
    expect(connect('arun', 'join').last('error')?.code).toBe('self');
  });

  it('only lets a code be opened by the device it belongs to', () => {
    const { connect, core } = setup();
    const host = connect('arun', 'host');
    core.leave(host);
    expect(connect('someone', 'host').last('error')?.code).toBe('taken');
    expect(connect('arun', 'host').seat).toBe(0);
  });

  it('refuses nameless players and unknown games', () => {
    const { connect } = setup();
    expect(connect('a', 'host', { player: { name: ' ', avatar: '🙂' } }).last('error')?.code).toBe(
      'bad-request',
    );
    expect(connect('a', 'host', { game: 'poker' as RoomGame }).last('error')?.code).toBe(
      'bad-request',
    );
  });
});

describe('playing', () => {
  it('gives both players the same numbered actions', () => {
    const { connect, act } = setup();
    const host = connect('arun', 'host');
    act(host, 1, 'too early');
    const friend = connect('bala', 'join');
    act(host, 1, 'e4');
    act(friend, 1, 'e5');
    act(host, 2, 'Nf3');
    expect(host.acts()).toEqual(['e4', 'e5', 'Nf3']);
    expect(friend.acts()).toEqual(['e4', 'e5', 'Nf3']);
    expect(friend.last('act')).toMatchObject({ n: 2, seat: 0, k: 2 });
  });

  it('records a resent action once', () => {
    const { connect, act } = setup();
    const host = connect('arun', 'host');
    const friend = connect('bala', 'join');
    act(host, 1, 'e4');
    act(host, 1, 'e4');
    expect(friend.acts()).toEqual(['e4']);
  });

  it('passes live messages only to the other player and keeps none', () => {
    const { connect, core } = setup();
    const host = connect('arun', 'host');
    const friend = connect('bala', 'join');
    core.live(host, { x: 1 });
    expect(friend.last('live')?.d).toEqual({ x: 1 });
    expect(host.last('live')).toBeUndefined();
    expect(core.room?.log).toEqual([]);
  });

  it('stops recording a game that never ends, until it is reset', () => {
    const { connect, act, core } = setup();
    const host = connect('arun', 'host');
    connect('bala', 'join');
    for (let k = 1; k <= MAX_LOG + 5; k++) act(host, k, k);
    expect(core.room?.log).toHaveLength(MAX_LOG);
    act(host, MAX_LOG + 6, 'again', true);
    expect(core.room?.log.map((e) => e.d)).toEqual(['again']);
  });
});

describe('coming back', () => {
  it('sends only what was missed', () => {
    const { connect, drop, act } = setup();
    const host = connect('arun', 'host');
    const friend = connect('bala', 'join');
    act(host, 1, 'e4');
    const room = friend.last('welcome')!.room;
    drop(friend);
    expect(host.last('room')?.here).toEqual([true, false]);
    act(host, 2, 'while away');
    const back = connect('bala', 'join', { room, have: 1 });
    expect(back.last('welcome')).toMatchObject({ seat: 1, next: 2, k: 0 });
    expect(back.last('welcome')?.log.map((e) => e.d)).toEqual(['while away']);
    expect(host.last('room')?.here).toEqual([true, true]);
  });

  it('replays the whole game to a page that was reloaded', () => {
    const { connect, drop, act } = setup();
    const host = connect('arun', 'host');
    const friend = connect('bala', 'join');
    act(host, 1, 'old game');
    act(host, 2, 'start', true);
    act(friend, 1, 'e5');
    drop(host);
    const back = connect('arun', 'host');
    expect(back.last('welcome')?.log.map((e) => e.d)).toEqual(['start', 'e5']);
    expect(back.last('welcome')?.k).toBe(2);
  });

  it('a second tab takes over from the first', () => {
    const { connect } = setup();
    const first = connect('arun', 'host');
    const second = connect('arun', 'host');
    expect(first.last('over')?.why).toBe('replaced');
    expect(first.open).toBe(false);
    expect(second.last('welcome')?.here).toEqual([true, false]);
  });
});

describe('leaving', () => {
  it('a friend leaving frees the seat for someone else', () => {
    const { connect, core, act } = setup();
    const host = connect('arun', 'host');
    const friend = connect('bala', 'join');
    act(host, 1, 'e4');
    core.leave(friend);
    expect(host.last('room')?.players[1]).toBeNull();
    const next = connect('chitra', 'join');
    expect(next.last('welcome')).toMatchObject({ seat: 1, log: [], k: 0 });
  });

  it('the host leaving closes the room for both', () => {
    const { connect, core } = setup();
    const host = connect('arun', 'host');
    const friend = connect('bala', 'join');
    core.leave(host);
    expect(friend.last('over')?.why).toBe('left');
    expect(core.lookup()).toEqual({ open: false });
    expect(connect('bala', 'join').last('error')?.code).toBe('closed');
  });

  it('opening another game closes the one before', () => {
    const { connect, core } = setup();
    connect('arun', 'host');
    const friend = connect('bala', 'join');
    connect('arun', 'host', { game: 'carrom' });
    expect(friend.last('over')?.why).toBe('left');
    expect(core.lookup()).toMatchObject({ open: true, game: 'carrom', full: false });
  });
});

describe('chat', () => {
  it('shows both players the same tidy lines', () => {
    const { connect, say } = setup();
    const host = connect('arun', 'host');
    const friend = connect('bala', 'join');
    say(host, 1, ' Good\nluck! ');
    say(friend, 1, 'You too');
    expect(host.last('say')).toEqual({
      t: 'say',
      k: 1,
      at: 1001,
      seat: 1,
      name: 'bala',
      text: 'You too',
    });
    const lines = (c: FakeConnection) => c.inbox.flatMap((m) => (m.t === 'say' ? [m.text] : []));
    expect(lines(host)).toEqual(['Good luck!', 'You too']);
    expect(lines(friend)).toEqual(lines(host));
  });

  it('records a resent line once, and never an empty one', () => {
    const { connect, say, core } = setup();
    const host = connect('arun', 'host');
    connect('bala', 'join');
    say(host, 1, 'Hi');
    say(host, 1, 'Hi');
    say(host, 2, '  ');
    expect(core.room?.chat.map((l) => l.text)).toEqual(['Hi']);
  });

  it('is kept through a rematch and for a player who comes back, up to a limit', () => {
    const { connect, say, act, drop } = setup();
    const host = connect('arun', 'host');
    const friend = connect('bala', 'join');
    drop(friend);
    for (let k = 1; k <= MAX_CHAT + 5; k++) say(host, k, `line ${k}`);
    act(host, MAX_CHAT + 6, 'start', true);
    const chat = connect('bala', 'join').last('welcome')!.chat;
    expect(chat).toHaveLength(MAX_CHAT);
    expect(chat.at(-1)?.text).toBe(`line ${MAX_CHAT + 5}`);
    expect(new Set(chat.map((l) => l.at)).size).toBe(MAX_CHAT);
  });

  it('is never shown to the next friend, and needs a friend to talk to', () => {
    const { connect, say, core } = setup();
    const host = connect('arun', 'host');
    const friend = connect('bala', 'join');
    say(friend, 1, 'Secret');
    core.leave(friend);
    say(host, 1, 'Anyone?');
    expect(connect('chitra', 'join').last('welcome')?.chat).toEqual([]);
  });
});

describe('rooms for more than two', () => {
  const FRIENDS = ['b', 'c', 'd', 'e', 'f', 'g', 'h'];
  function eight() {
    const r = setup();
    const host = r.connect('a', 'host', { game: 'madness' });
    return { ...r, host, friends: FRIENDS.map((who) => r.connect(who, 'join')) };
  }
  const step = (c: FakeConnection, core: RoomCore, k: number, turn: number, d: unknown) =>
    core.act(c, { t: 'act', k, d, reset: true, turn });

  it('seats eight, and nobody else', () => {
    const { core, connect, host, friends } = eight();
    expect(friends.map((f) => f.seat)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(core.lookup()).toMatchObject({ game: 'madness', full: true });
    expect(connect('i', 'join').last('error')?.code).toBe('full');
    expect(host.last('room')?.players.map((p) => p?.name)).toEqual(['a', ...FRIENDS]);
    expect(host.last('room')?.here).toEqual(Array(8).fill(true));
  });

  it('goes on when one leaves; the seat goes to the next friend', () => {
    const { core, connect, act, host, friends } = eight();
    act(host, 1, 'start');
    core.leave(friends[2]!);
    expect(host.last('room')?.players[3]).toBeNull();
    expect(core.room?.log).toHaveLength(1);
    const next = connect('i', 'join');
    expect(next.seat).toBe(3);
    expect(next.last('welcome')?.log.map((e) => e.d)).toEqual(['start']);
  });

  it('forgets the game once the owner is alone', () => {
    const { core, connect, host, friends } = eight();
    step(host, core, 1, 7, 'move');
    for (const f of friends) core.leave(f);
    expect(core.room?.log).toEqual([]);
    connect('b', 'join');
    step(host, core, 2, 0, 'new game');
    expect(core.room?.log.map((e) => e.d)).toEqual(['new game']);
  });

  it('keeps only the first of two moves with the same number', () => {
    const { core, host, friends } = eight();
    const [b, c] = friends as [FakeConnection, FakeConnection];
    step(b, core, 1, 0, 'b plays');
    step(c, core, 1, 0, 'c plays too');
    expect(core.room?.log.map((e) => e.d)).toEqual(['b plays']);
    expect(c.last('skip')).toEqual({ t: 'skip', k: 1 });
    expect(b.last('skip')).toBeUndefined();
    expect(host.acts()).toEqual(['b plays']);
    step(c, core, 2, 1, 'c plays');
    expect(host.acts()).toEqual(['b plays', 'c plays']);
  });

  it('names every chat line, and shows newcomers only what follows', () => {
    const { core, connect, say, host, friends } = eight();
    say(friends[4]!, 1, 'hello all');
    expect(host.last('say')).toMatchObject({ seat: 5, name: 'f', text: 'hello all' });
    core.leave(friends[4]!);
    const next = connect('i', 'join');
    expect(next.last('welcome')?.chat).toEqual([]);
    say(host, 1, 'welcome');
    // The same after a reload; the others still have it all.
    expect(
      connect('i', 'join')
        .last('welcome')
        ?.chat.map((l) => l.text),
    ).toEqual(['welcome']);
    expect(connect('b', 'join').last('welcome')?.chat).toHaveLength(2);
  });
});

describe('reading messages', () => {
  it('accepts the messages the web app sends', () => {
    const hello = { t: 'hello', role: 'join', secret: 'x'.repeat(32), player: {} };
    expect(readMessage(JSON.stringify(hello))).toEqual(hello);
    expect(readMessage('{"t":"act","k":1,"d":2}')).toEqual({ t: 'act', k: 1, d: 2 });
    expect(readMessage('{"t":"say","k":1,"text":"Hi"}')).toEqual({ t: 'say', k: 1, text: 'Hi' });
    expect(readMessage('{"t":"leave"}')).toEqual({ t: 'leave' });
  });

  it('ignores anything else', () => {
    for (const text of [
      '',
      'null',
      '[]',
      '7',
      '{"t":"nope"}',
      '{"t":"act"}',
      '{"t":"hello"}',
      '{"t":"say","k":1}',
    ])
      expect(readMessage(text)).toBeNull();
  });
});
