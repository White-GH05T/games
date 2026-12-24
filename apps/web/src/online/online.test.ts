import {
  MAX_MESSAGE_LENGTH,
  type ClientMessage,
  type RoomEntry,
  type RoomGame,
} from '@frontier/shared/rooms';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readMessage, RoomCore, type Connection, type OpenRoom } from '../../../rooms/src/room';
import { OnlineCarrom, type Aiming, type CarromTable } from '../arcade/carrom/online';
import { initialDiscs, MAX_SHOT_SPEED, type Disc, type Side } from '../arcade/carrom/physics';
import {
  offCounts,
  applyTable,
  outcome,
  readShot,
  readTable,
  type OnlineShot,
  type TableState,
} from '../arcade/carrom/table';
import {
  OnlineMadness,
  type Controls,
  type MadAiming,
  type MadRoom,
  type MadStep,
  type MadTable,
} from '../arcade/carrom/madness/online';
import { Madness, type MadMove, type MadState } from '../arcade/carrom/madness/sim';
import { OnlineChess, type ChessTable } from '../arcade/chess/online';
import { Chess, squareOf, type Color } from '@frontier/shared/chess';
import { AVATARS, avatarOf, loadProfile } from './profile';
import { RoomClient, type RoomClientEvents, type RoomEnd, type Socket } from './RoomClient';
import type { RoomPlay } from './roomStore';

/**
 * The real room rules behind pretend sockets: messages arrive a moment later and in order, and
 * the network can be cut at any point.
 */
class FakeServer {
  readonly core: RoomCore;
  private owner: string | null = null;
  private readonly links: Link[] = [];
  /** While false, nobody can connect. */
  reachable = true;

  constructor(room: OpenRoom | null = null) {
    let ids = 0;
    this.core = new RoomCore(
      room,
      () => `room-${++ids}`,
      () => this.links.filter((l) => l.open),
    );
  }

  connect = (): Socket => {
    const link = new Link(this);
    this.links.push(link);
    return link.socket;
  };

  receive(link: Link, text: string) {
    if (text === 'ping') return link.deliver('pong');
    const m = readMessage(text);
    if (!m) return;
    if (m.t === 'hello') {
      this.core.hello(link, m.secret, this.owner, m);
      if (m.role === 'host') this.owner ??= m.secret;
    } else if (m.t === 'act') this.core.act(link, m);
    else if (m.t === 'say') this.core.say(link, m, Date.now());
    else if (m.t === 'live') this.core.live(link, m.d);
    else this.core.leave(link);
  }

  /** The network drops: nothing in flight arrives. */
  cut(secret: string) {
    for (const l of this.links) if (l.open && l.secret === secret) l.cut();
  }

  dropped(link: Link) {
    this.core.gone(link);
  }
}

class Link implements Connection {
  seat: Connection['seat'] = null;
  open = false;
  secret = '';
  readonly socket: Socket;

  constructor(private readonly server: FakeServer) {
    const socket: Socket = {
      readyState: 0,
      onopen: null,
      onmessage: null,
      onclose: null,
      send: (text) => {
        const m = JSON.parse(text === 'ping' ? '{}' : text) as Partial<ClientMessage>;
        if (m.t === 'hello') this.secret = m.secret ?? '';
        setTimeout(() => {
          if (this.open) server.receive(this, text);
        }, 20);
      },
      close: () => {
        // What was already sent still arrives, as with a real socket.
        socket.readyState = 3;
        setTimeout(() => this.cut(), 25);
      },
    };
    this.socket = socket;
    setTimeout(() => {
      if (socket.readyState !== 0) return;
      if (!server.reachable) {
        socket.readyState = 3;
        socket.onclose?.();
        return;
      }
      this.open = true;
      socket.readyState = 1;
      socket.onopen?.();
    }, 20);
  }

  deliver(text: string) {
    setTimeout(() => this.socket.onmessage?.({ data: text }), 20);
  }
  send(m: unknown) {
    if (this.open) this.deliver(JSON.stringify(m));
  }
  close() {
    this.open = false;
    setTimeout(() => {
      this.socket.readyState = 3;
      this.socket.onclose?.();
    }, 25);
  }
  cut() {
    if (!this.open) return;
    this.open = false;
    this.server.dropped(this);
    if (this.socket.readyState === 1) {
      this.socket.readyState = 3;
      this.socket.onclose?.();
    }
  }
}

const secretOf = (who: string) => who.padEnd(32, '.');

interface Player {
  client: RoomClient;
  entries: { d: unknown; replay: boolean }[];
  up: boolean[];
  /** There is somebody else in the room. */
  together: boolean;
  ended: RoomEnd | null;
  live: unknown[];
  /** The chat as shown; lines still on their way end in "…". */
  chat: string[];
}

function sit(
  server: FakeServer,
  role: 'host' | 'join',
  play?: (client: () => RoomClient) => RoomPlay,
  game: RoomGame = 'chess',
  /** Tells several friends apart. */
  who: string = role,
): Player {
  const p = { entries: [], up: [], ended: null, live: [], chat: [] } as unknown as Player;
  const game0 = play?.(() => p.client);
  const events: RoomClientEvents = {
    seated: (seat, _game, fresh) => {
      if (fresh) game0?.begin(seat);
    },
    entry: (e: RoomEntry, replay) => {
      p.entries.push({ d: e.d, replay });
      game0?.entry(e, replay);
    },
    room: (players, here) => {
      game0?.people?.(players, here);
      const together = players.filter((s) => s !== null).length > 1;
      if (together) game0?.ready();
      else if (p.together) game0?.end();
      p.together = together;
    },
    live: (d) => {
      p.live.push(d);
      game0?.live?.(d);
    },
    chat: (lines, sending) =>
      (p.chat = [...lines.map((l) => `${l.seat}: ${l.text}`), ...sending.map((s) => `${s}…`)]),
    link: (up) => p.up.push(up),
    end: (why) => (p.ended = why),
  };
  p.client = new RoomClient({
    url: 'ws://test/room/ARUN-7K4Q',
    role,
    ...(role === 'host' ? { game } : {}),
    secret: secretOf(who),
    player: { name: who, avatar: '🦁' },
    events,
    connect: server.connect,
  });
  return p;
}

const wait = (ms = 300) => vi.advanceTimersByTimeAsync(ms);
const said = (p: Player) => p.entries.map((e) => e.d);

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

describe('staying in a room', () => {
  it('both players see the same actions in the same order', async () => {
    const server = new FakeServer();
    const host = sit(server, 'host');
    await wait();
    const friend = sit(server, 'join');
    await wait();
    host.client.act('a');
    friend.client.act('b');
    host.client.act('c');
    friend.client.live('aim');
    await wait();
    expect(said(host).sort()).toEqual(['a', 'b', 'c']);
    expect(said(friend)).toEqual(said(host));
    expect(host.live).toEqual(['aim']);
    expect(friend.live).toEqual([]);
  });

  it('catches up after the network drops, and loses nothing it did meanwhile', async () => {
    const server = new FakeServer();
    const host = sit(server, 'host');
    await wait();
    const friend = sit(server, 'join');
    await wait();
    host.client.act('one');
    await wait();
    server.reachable = false;
    server.cut(secretOf('join'));
    host.client.act('two');
    friend.client.act('offline move');
    await wait(3000);
    expect(friend.up.at(-1)).toBe(false);
    server.reachable = true;
    await wait(10_000);
    expect(friend.up.at(-1)).toBe(true);
    expect(said(friend)).toEqual(['one', 'two', 'offline move']);
    expect(said(host)).toEqual(said(friend));
    expect(friend.entries.map((e) => e.replay)).toEqual([false, true, false]);
  });

  it('never repeats an action whose confirmation was lost', async () => {
    const server = new FakeServer();
    const host = sit(server, 'host');
    await wait();
    const friend = sit(server, 'join');
    await wait();
    friend.client.act('once');
    await wait(30); // Reached the server; the answer is still on its way.
    expect(server.core.room?.log).toHaveLength(1);
    server.cut(secretOf('join'));
    await wait(10_000);
    expect(said(host)).toEqual(['once']);
    expect(said(friend)).toEqual(['once']);
  });

  it('notices a connection that has silently died', async () => {
    const server = new FakeServer();
    const host = sit(server, 'host');
    await wait();
    // The socket stays "open" but nothing gets through any more.
    const deaf = vi.spyOn(server, 'receive').mockImplementation(() => undefined);
    await wait(70_000);
    expect(host.up).toContain(false);
    deaf.mockRestore();
    await wait(30_000);
    expect(host.up.at(-1)).toBe(true);
  });

  it('stops trying once the room is over', async () => {
    const server = new FakeServer();
    const host = sit(server, 'host');
    await wait();
    const friend = sit(server, 'join');
    await wait();
    host.client.leave();
    await wait(30_000);
    expect(friend.ended).toBe('left');
    expect(server.core.room).toBeNull();
    const late = sit(server, 'join');
    await wait();
    expect(late.ended).toBe('closed');
  });
});

describe('chat', () => {
  async function pair() {
    const server = new FakeServer();
    const host = sit(server, 'host');
    await wait();
    const friend = sit(server, 'join');
    await wait();
    return { server, host, friend };
  }

  it('reaches both players in the same order, alongside the game', async () => {
    const { host, friend } = await pair();
    host.client.say('Hi!');
    host.client.act('e4');
    host.client.say('Your turn');
    expect(host.chat).toEqual(['Hi!…', 'Your turn…']);
    await wait();
    friend.client.say('Good move!');
    await wait();
    expect(host.chat).toEqual(['0: Hi!', '0: Your turn', '1: Good move!']);
    expect(friend.chat).toEqual(host.chat);
    expect(said(friend)).toEqual(['e4']);
  });

  it('survives lost connections and arrives once', async () => {
    const { server, host, friend } = await pair();
    host.client.say('Still there?');
    await wait(30); // Reached the server; the answer is still on its way.
    server.reachable = false;
    server.cut(secretOf('host'));
    server.cut(secretOf('join'));
    host.client.say('Hello?');
    await wait(3000);
    expect(host.chat).toContain('Hello?…');
    server.reachable = true;
    await wait(10_000);
    expect(host.chat).toEqual(['0: Still there?', '0: Hello?']);
    expect(friend.chat).toEqual(host.chat);
  });

  it('comes back on a reloaded page', async () => {
    const { server, host, friend } = await pair();
    host.client.say('Good luck');
    await wait();
    friend.client.stop();
    await wait();
    const again = sit(server, 'join');
    await wait();
    expect(again.chat).toEqual(['0: Good luck']);
  });

  it('starts empty for the next friend, unsent messages included', async () => {
    const { server, host, friend } = await pair();
    friend.client.say('Bye');
    await wait();
    server.cut(secretOf('host'));
    host.client.say('Only for you');
    friend.client.leave();
    await wait(5000);
    expect(host.chat).toEqual([]);
    const next = sit(server, 'join');
    await wait();
    server.cut(secretOf('host')); // Reconnecting resends whatever is unsent.
    await wait(5000);
    expect(next.chat).toEqual([]);
  });
});

/** A chess board without the 3D view. */
class Board implements ChessTable {
  onMove: ChessTable['onMove'] = null;
  chess = new Chess();
  human: Color | null = null;
  over: string | null = null;
  startOnline(human: Color) {
    this.chess = new Chess();
    this.human = human;
    this.over = null;
  }
  private make(from: number, to: number, promo: number) {
    const m = this.chess.moves(from).find((x) => x.to === to && (!x.promo || x.promo === promo));
    if (m) this.chess.make(m, true);
    return m !== undefined;
  }
  remoteMove(side: Color, from: number, to: number, promo: number) {
    return !this.over && this.chess.turn === side && this.make(from, to, promo);
  }
  remoteResign(side: Color) {
    this.over ??= `${side} resigned`;
  }
  sync() {}
  endOnline() {
    if (!this.over) this.human = null;
  }
  /** Someone at this device moves a piece. */
  move(text: string) {
    const [from, to] = [squareOf(text.slice(0, 2)), squareOf(text.slice(2))];
    expect(this.chess.turn).toBe(this.human);
    expect(this.make(from, to, 0)).toBe(true);
    this.onMove?.(from, to, 0);
  }
}

function chessPlayer(server: FakeServer, role: 'host' | 'join') {
  const board = new Board();
  const votes = { mine: false, theirs: false };
  let play!: OnlineChess;
  const player = sit(server, role, (client) => {
    play = new OnlineChess(
      board,
      (d, reset) => client().act(d, reset),
      (mine, theirs) => Object.assign(votes, { mine, theirs }),
    );
    return play;
  });
  return { board, votes, play, player };
}

describe('online chess', () => {
  async function game() {
    const server = new FakeServer();
    const host = chessPlayer(server, 'host');
    await wait();
    const friend = chessPlayer(server, 'join');
    await wait();
    return { server, host, friend };
  }

  it('deals a game and keeps both boards the same', async () => {
    const { host, friend } = await game();
    expect([host.board.human, friend.board.human]).toEqual(['w', 'b']);
    for (const [who, move] of [
      [host, 'e2e4'],
      [friend, 'e7e5'],
      [host, 'g1f3'],
    ] as const) {
      who.board.move(move);
      await wait();
    }
    expect(host.board.chess.fen()).toBe(friend.board.chess.fen());
    expect(host.board.chess.history).toHaveLength(3);
  });

  it('ignores moves out of turn and moves that break the rules', async () => {
    const { host, friend } = await game();
    const before = host.board.chess.fen();
    friend.player.client.act({ a: 'move', m: [squareOf('e7'), squareOf('e5'), 0] });
    host.player.client.act({ a: 'move', m: [squareOf('e2'), squareOf('e6'), 0] });
    host.player.client.act({ a: 'move', m: ['x', null, 0] });
    friend.player.client.act({ a: 'start', w: 1 });
    friend.player.client.act('nonsense');
    await wait();
    expect(host.board.chess.fen()).toBe(before);
    expect(friend.board.chess.fen()).toBe(before);
  });

  it('a move made while offline still counts, and a reloaded page gets the game back', async () => {
    const { server, host, friend } = await game();
    host.board.move('e2e4');
    await wait();
    server.cut(secretOf('join'));
    friend.board.move('c7c5');
    await wait(5000);
    expect(host.board.chess.fen()).toBe(friend.board.chess.fen());
    // The friend's page reloads: everything it knew is gone.
    friend.player.client.stop();
    const again = chessPlayer(server, 'join');
    await wait();
    expect(again.board.human).toBe('b');
    expect(again.board.chess.fen()).toBe(host.board.chess.fen());
    host.board.move('g1f3');
    await wait();
    again.board.move('d7d6');
    await wait();
    expect(again.board.chess.fen()).toBe(host.board.chess.fen());
  });

  it('resigning ends the game for both, and a rematch swaps colours', async () => {
    const { host, friend } = await game();
    host.board.move('e2e4');
    await wait();
    friend.play.resign();
    await wait();
    expect([host.board.over, friend.board.over]).toEqual(['b resigned', 'b resigned']);
    host.play.again();
    await wait();
    expect(friend.votes).toEqual({ mine: false, theirs: true });
    expect(host.board.over).toBe('b resigned');
    friend.play.again();
    await wait();
    expect([host.board.human, friend.board.human]).toEqual(['b', 'w']);
    expect(host.board.chess.history).toHaveLength(0);
    expect(host.votes).toEqual({ mine: false, theirs: false });
    friend.board.move('d2d4');
    await wait();
    expect(host.board.chess.fen()).toBe(friend.board.chess.fen());
  });

  it('the host reloading does not deal the game again', async () => {
    const { server, host, friend } = await game();
    host.board.move('e2e4');
    await wait();
    host.player.client.stop();
    const back = chessPlayer(server, 'host');
    await wait(1000);
    expect(back.board.chess.history).toHaveLength(1);
    expect(friend.board.chess.fen()).toBe(back.board.chess.fen());
  });
});

/** A carrom table without the drawing. Shots end at once. */
class Table implements CarromTable {
  onShot: CarromTable['onShot'] = null;
  onAiming: CarromTable['onAiming'] = null;
  discs: Disc[] = initialDiscs();
  mine: Side | null = null;
  state: Omit<TableState, 'coins'> = { queen: { status: 'board' }, turn: 'white', winner: null };
  aiming: Aiming | null = null;
  played = 0;
  startOnline(mine: Side, state?: TableState) {
    this.mine = mine;
    this.discs = initialDiscs();
    this.state = { queen: { status: 'board' }, turn: 'white', winner: null };
    if (state) this.settle(state);
  }
  private settle({ coins, ...state }: TableState) {
    applyTable(this.discs, { coins, ...state });
    this.state = state;
    this.aiming = null;
  }
  remoteShot(shot: OnlineShot) {
    this.played++;
    this.settle(shot.after);
  }
  remoteAiming(aiming: Aiming) {
    this.aiming = aiming;
  }
  endOnline() {
    if (!this.state.winner) this.mine = null;
  }
  /** Someone at this device shoots. */
  shoot(x: number, angle: number, power = 0.8) {
    const { turn: shooter, queen } = this.state;
    expect(shooter).toBe(this.mine);
    const speed = power * MAX_SHOT_SPEED;
    const after = outcome(this.discs, { shooter, queen, x, angle, speed });
    this.settle(after);
    this.onShot?.({ x, angle, speed, after });
  }
  get all() {
    return readTable(this.discs, this.state);
  }
}

function carromPlayer(server: FakeServer, role: 'host' | 'join') {
  const table = new Table();
  const votes = { mine: false, theirs: false };
  let play!: OnlineCarrom;
  const player = sit(
    server,
    role,
    (client) => {
      play = new OnlineCarrom(
        table,
        (d, reset) => client().act(d, reset),
        (d) => client().live(d),
        (mine, theirs) => Object.assign(votes, { mine, theirs }),
      );
      return play;
    },
    'carrom',
  );
  return { table, votes, play, player };
}

describe('online carrom', () => {
  async function game() {
    const server = new FakeServer();
    const host = carromPlayer(server, 'host');
    await wait();
    const friend = carromPlayer(server, 'join');
    await wait();
    return { server, host, friend };
  }
  type P = Awaited<ReturnType<typeof game>>['host'];
  /** Whoever's turn it is shoots towards the middle. */
  const shot = (players: P[], x = 370, spread = 0.05) => {
    const shooter = players.find((p) => p.table.mine === p.table.state.turn)!;
    const down = shooter.table.mine === 'black';
    shooter.table.shoot(x, (down ? 1 : -1) * (Math.PI / 2 + spread));
    return shooter;
  };

  it('both tables stay identical over many shots', async () => {
    const { host, friend } = await game();
    expect([host.table.mine, friend.table.mine]).toEqual(['white', 'black']);
    for (let i = 0; i < 12; i++) {
      shot([host, friend], 330 + i * 7, 0.04 * i - 0.2);
      await wait();
      expect(friend.table.all).toEqual(host.table.all);
    }
    expect(host.table.played + friend.table.played).toBe(12);
    expect(offCounts(host.table.discs)).toEqual(offCounts(friend.table.discs));
  });

  it('shows where the other player is aiming, but never on your own turn', async () => {
    const { host, friend } = await game();
    host.table.onAiming?.({ x: 300, aim: { angle: -1.5, power: 0.5 } });
    friend.table.onAiming?.({ x: 200, aim: null });
    await wait();
    expect(friend.table.aiming).toEqual({ x: 300, aim: { angle: -1.5, power: 0.5 } });
    expect(host.table.aiming).toBeNull();
    host.player.client.live({ x: 9999, aim: null });
    host.player.client.live('nonsense');
    await wait();
    expect(friend.table.aiming?.x).toBe(300);
  });

  it('a reloaded page carries on from the table as it stands', async () => {
    const { server, host, friend } = await game();
    shot([host, friend]);
    await wait();
    shot([host, friend], 300);
    await wait();
    // The room keeps just the latest table, however long the game.
    expect(server.core.room?.log).toHaveLength(1);
    friend.player.client.stop();
    const again = carromPlayer(server, 'join');
    await wait();
    expect(again.table.mine).toBe('black');
    expect(again.table.all).toEqual(host.table.all);
    host.player.client.stop();
    const back = carromPlayer(server, 'host');
    await wait();
    expect(back.table.mine).toBe('white');
    expect(back.table.all).toEqual(again.table.all);
    shot([back, again], 420);
    await wait();
    expect(back.table.all).toEqual(again.table.all);
  });

  it('ignores shots out of turn and shots that make no sense', async () => {
    const { host, friend } = await game();
    const before = host.table.all;
    const after = { ...before, turn: 'black' };
    const good = { a: 'shot', w: 0, x: 370, angle: 1.5, speed: 900, after };
    for (const bad of [
      good, // It is white's turn, not theirs.
      { ...good, x: 1e9 },
      { ...good, after: { ...after, coins: [] } },
      { ...good, after: { ...after, queen: 'mine' } },
      { a: 'start', w: 1 },
    ])
      friend.player.client.act(bad);
    await wait();
    expect(host.table.all).toEqual(before);
    expect(host.table.played).toBe(0);
    expect(readShot(good)).not.toBeNull();
    expect(readShot({ ...good, speed: MAX_SHOT_SPEED * 2 })).toBeNull();
    const coins = before.coins.map(() => [NaN, 0, 0]);
    expect(readShot({ ...good, after: { ...after, coins } })).toBeNull();
  });

  it('a rematch lets the other player break', async () => {
    const { host, friend } = await game();
    host.play.again();
    friend.play.again();
    await wait();
    expect([host.table.mine, friend.table.mine]).toEqual(['black', 'white']);
    expect(shot([host, friend])).toBe(friend);
    await wait();
    expect(host.table.all).toEqual(friend.table.all);
  });

  it('the next friend gets a new game after the first one leaves', async () => {
    const { server, host, friend } = await game();
    shot([host, friend]);
    await wait();
    friend.player.client.leave();
    await wait();
    expect(server.core.room?.players[1]).toBeNull();
    host.play.end(); // What the room store does when the seat empties.
    const next = carromPlayer(server, 'join');
    await wait();
    expect(next.table.mine).toBe('black');
    expect(next.table.discs).toEqual(initialDiscs());
    expect(host.table.all).toEqual(next.table.all);
  });
});

/** A Madness table without the drawing. Moves end at once. */
class MadnessTable implements MadTable {
  onStep: MadTable['onStep'] = null;
  onAiming: MadTable['onAiming'] = null;
  game: Madness | null = null;
  mine = -1;
  aiming: MadAiming | null = null;
  jumps = 0;
  private controls: Controls | null = null;

  openOnline(state: MadState, mine: number, control: Controls) {
    const players = state.players.map((p) => ({ ...p }));
    this.game = new Madness(players, state.level, state.seed, state);
    this.mine = mine;
    this.controls = control;
  }
  remoteStep({ move, after }: MadStep) {
    // Playing the same move here ends the same way.
    if (after.phase !== 'over') expect(this.game!.outcome(move).after).toEqual(after);
    this.game!.load(after);
  }
  jump(state: MadState) {
    this.jumps++;
    this.game!.load(state);
  }
  remoteAiming(aiming: MadAiming) {
    this.aiming = aiming;
  }
  rename(names: (string | null)[]) {
    names.forEach((name, i) => {
      if (name !== null) this.game!.players[i]!.name = name;
    });
  }
  /** Who makes the next move, as this device sees it. */
  control(waited = 0) {
    return this.controls!(this.game!.turn, waited);
  }
  /** Someone at this device makes a move; a shot goes anywhere. */
  move() {
    const g = this.game!;
    const move: MadMove =
      g.phase === 'choose'
        ? { t: 'pick', i: 0 }
        : g.phase === 'corner'
          ? { t: 'cover', pocket: g.board.pockets.findIndex((_, i) => !g.covered.includes(i)) }
          : { t: 'shot', s: g.lineAt, angle: Math.random() * 6.28, speed: 900 };
    const step = { move, ...g.outcome(move) };
    this.onStep!(step);
    g.load(step.after);
  }
  get state() {
    return this.game!.save();
  }
}

function madPlayer(server: FakeServer, who: string) {
  const table = new MadnessTable();
  const seen = { room: null as MadRoom | null };
  let play!: OnlineMadness;
  const player = sit(
    server,
    who === 'host' ? 'host' : 'join',
    (client) => {
      play = new OnlineMadness(
        table,
        (d, reset, turn) => client().act(d, reset, turn),
        (d) => client().live(d),
        (room) => (seen.room = room),
      );
      return play;
    },
    'madness',
    who,
  );
  return { who, table, seen, play, player };
}

describe('online madness', () => {
  type P = ReturnType<typeof madPlayer>;
  async function lobby(friends: string[]) {
    const server = new FakeServer();
    const all: P[] = [];
    for (const who of ['host', ...friends]) {
      all.push(madPlayer(server, who));
      await wait();
    }
    return { server, all, host: all[0]! };
  }
  async function game(friends: string[], computers = 0) {
    const room = await lobby(friends);
    room.host.play.start('hell', computers);
    await wait();
    return room;
  }
  /** Exactly one device makes the next move. */
  const next = (all: P[]) => {
    const able = all.filter((p) => p.table.control() !== 'away');
    expect(able).toHaveLength(1);
    return able[0]!;
  };
  const same = (all: P[]) => {
    for (const p of all) expect(p.table.state).toEqual(all[0]!.table.state);
  };

  it('six devices and two computers stay identical over many moves', async () => {
    const { server, all } = await game(['a', 'b', 'c', 'd', 'e'], 2);
    expect(all.map((p) => p.table.mine)).toEqual([0, 1, 2, 3, 4, 5]);
    expect(all[0]!.table.state.players).toHaveLength(8);
    const movers = new Set<string>();
    for (let i = 0; i < 40; i++) {
      const mover = next(all);
      movers.add(mover.who);
      mover.table.move();
      await wait();
      same(all);
      expect(JSON.stringify(server.core.room!.log).length).toBeLessThan(MAX_MESSAGE_LENGTH / 2);
    }
    expect(movers.size).toBe(6);
    expect(all.every((p) => p.table.jumps === 0)).toBe(true);
  });

  it('nobody can have the same colour', async () => {
    const { server, all, host } = await lobby(['a', 'b']);
    const before = host.seen.room!.colors;
    all[1]!.play.paint(9);
    await wait();
    all[2]!.play.paint(before[0]!);
    await wait();
    for (const p of all) {
      const { colors } = p.seen.room!;
      expect(colors.slice(0, 3)).toEqual([before[2], 9, before[0]]);
      expect(new Set(colors).size).toBe(8);
    }
    // Someone who comes later sees the same.
    const late = madPlayer(server, 'c');
    await wait();
    expect(late.seen.room!.colors).toEqual(host.seen.room!.colors);
  });

  it('a reloaded page gets its own place back', async () => {
    const { server, all } = await game(['a', 'b']);
    for (let i = 0; i < 5; i++) {
      next(all).table.move();
      await wait();
    }
    server.cut(secretOf('a'));
    all[1]!.player.client.stop();
    const back = madPlayer(server, 'a');
    await wait(1000);
    expect(back.table.mine).toBe(1);
    all[1] = back;
    same(all);
    for (let i = 0; i < 5; i++) {
      next(all).table.move();
      await wait();
      same(all);
    }
  });

  it('the computer plays for someone who has gone, until they are back', async () => {
    const { server, all, host } = await game(['a', 'b']);
    while (host.table.state.turn !== 1) {
      next(all).table.move();
      await wait();
    }
    const [, a, b] = all as [P, P, P];
    server.reachable = false;
    server.cut(secretOf('a'));
    await wait(5000);
    expect([host, b].map((p) => p.table.control())).toEqual(['away', 'away']);
    await wait(10_000);
    expect([host, b].map((p) => p.table.control())).toEqual(['bot', 'away']);
    // Both move at the same time: the one that reaches the room first counts, for everyone.
    a.table.move();
    host.table.move();
    await wait();
    server.reachable = true;
    await wait(12_000);
    expect(host.table.jumps + a.table.jumps).toBeGreaterThan(0);
    same(all);
    expect(host.table.control(0) === 'bot').toBe(false);
    for (let i = 0; i < 6; i++) {
      next(all).table.move();
      await wait();
      same(all);
    }
  });

  it('plays on when a player or a device falls asleep', async () => {
    const { all } = await game(['a', 'b'], 1);
    const turn = all[0]!.table.state.turn;
    const others = all.filter((p) => p.table.mine !== turn);
    const patience = turn < 3 ? 60 : 0;
    expect(others.map((p) => p.table.control(patience))[0]).toBe('bot');
    expect(others.map((p) => p.table.control(patience))[1]).toBe('away');
    expect(others.map((p) => p.table.control(patience + 10))[1]).toBe('bot');
  });

  it('goes on without someone who leaves, and a new friend takes their place', async () => {
    const { server, all } = await game(['a', 'b']);
    const [host, a, b] = all as [P, P, P];
    a.player.client.leave();
    await wait();
    const rest = [host, b];
    for (let i = 0; i < 6; i++) {
      next(rest).table.move();
      await wait();
      same(rest);
    }
    const c = madPlayer(server, 'c');
    await wait();
    expect(c.table.mine).toBe(1);
    const now = [host, b, c];
    for (const p of now) expect(p.table.game!.players[1]!.name).toBe('c');
    for (let i = 0; i < 6; i++) {
      next(now).table.move();
      await wait();
      same(now);
    }
    // The table is full, so the next one watches, and plays in the game after.
    const d = madPlayer(server, 'd');
    await wait();
    expect(d.table.mine).toBe(-1);
    expect(d.table.control()).toBe('away');
    expect(d.table.state).toEqual(host.table.state);
    host.play.start('easy', 0);
    await wait();
    expect(d.table.mine).toBe(3);
    expect(host.table.state.players.map((p) => p.name)).toEqual(['host', 'c', 'b', 'd']);
  });

  it('ends when nobody else is left, but keeps a result on screen', async () => {
    const { host, all } = await game(['a']);
    all[1]!.player.client.leave();
    await wait();
    expect(host.seen.room!.running).toBe(false);

    const second = await game(['a']);
    const over = { ...second.host.table.state, phase: 'over' as const, winner: 0 };
    second.host.table.onStep!({ move: { t: 'pick', i: 0 }, after: over, events: [] });
    await wait();
    expect(second.all[1]!.table.state).toEqual(over);
    second.all[1]!.player.client.leave();
    await wait();
    expect(second.host.seen.room!.running).toBe(true);
    second.host.play.close();
    expect(second.host.seen.room!.running).toBe(false);
  });

  it('two players starting at once play the same game', async () => {
    const { all } = await lobby(['a', 'b']);
    all[0]!.play.start('easy', 1);
    all[1]!.play.start('hell', 3);
    await wait();
    same(all);
    next(all).table.move();
    await wait();
    same(all);
  });

  it('shows where the shooter aims', async () => {
    const { all } = await game(['a', 'b']);
    const shooter = next(all);
    shooter.table.onAiming!({ s: 20, aim: { angle: 1, power: 0.4 } });
    await wait();
    for (const p of all)
      expect(p.table.aiming).toEqual(
        p === shooter ? null : { s: 20, aim: { angle: 1, power: 0.4 } },
      );
  });

  it('ignores moves that make no sense', async () => {
    const { all, host } = await game(['a']);
    const { state } = host.table;
    const { client } = all[1]!.player;
    const good = { a: 'step', no: 5, seats: [0, 1], colors: [0, 1, 2, 3, 4, 5, 6, 7] };
    const move = { t: 'pick', i: 0 };
    client.act(null);
    client.act({ a: 'paint', c: 99 });
    client.act({ ...good, move, after: { ...state, discs: [] }, events: [] });
    client.act({ ...good, move, after: { ...state, turn: 7 }, events: [] });
    client.act({ ...good, move, after: { ...state, phase: 'choose', offer: ['bomb'] } });
    client.act({ ...good, move: { t: 'fly' }, after: state });
    client.act({ ...good, seats: [0], move, after: state });
    client.live({ no: 0, s: 9999 });
    client.live('nonsense');
    await wait();
    expect(host.table.state).toEqual(state);
    expect(host.table.jumps).toBe(0);
    expect(host.table.aiming).toBeNull();
  });
});

describe('profiles', () => {
  const saved = (d: unknown) => ({ getItem: () => JSON.stringify(d), setItem: () => undefined });
  const good = { name: 'Arun', avatar: '🦁', code: 'ARUN-7K4Q', secret: 's'.repeat(48) };

  it('reads back what was saved', () => {
    expect(loadProfile(saved(good))).toEqual(good);
    expect(loadProfile(saved(null))).toBeNull();
  });

  it('asks again rather than use a damaged profile', () => {
    expect(loadProfile(saved({ ...good, code: 'nope' }))).toBeNull();
    expect(loadProfile(saved({ ...good, secret: 'x' }))).toBeNull();
    expect(loadProfile(saved({ ...good, name: '' }))).toBeNull();
    expect(loadProfile({ getItem: () => '{oops', setItem: () => undefined })).toBeNull();
  });

  it('only ever shows our own pictures', () => {
    expect(avatarOf({ avatar: '🦁' })).toBe('🦁');
    expect(avatarOf({ avatar: 'free coins!' })).toBe('🙂');
    expect(avatarOf(null)).toBe('🙂');
    expect(new Set(AVATARS).size).toBe(AVATARS.length);
    for (const a of AVATARS) expect(a.length).toBeLessThanOrEqual(16);
  });
});
