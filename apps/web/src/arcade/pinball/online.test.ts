import type { RoomEntry, Seat } from '@frontier/shared/rooms';
import { describe, expect, it, vi } from 'vitest';
import { OnlinePinball, readView, writeView, type PinballTable, type TableView } from './online';
import { BALLS, type Progress } from './sim';

/** A table without the pinball: it only remembers what it was told. */
class FakeTable implements PinballTable {
  onBall: ((mine: Progress) => void) | null = null;
  onView: ((view: TableView) => void) | null = null;
  mine: Progress | null = null;
  theirs: Progress | null = null;
  view: TableView | null = null;
  startOnline = vi.fn((mine: Progress, theirs: Progress) => {
    this.mine = mine;
    this.theirs = theirs;
  });
  friendBall = vi.fn((theirs: Progress) => {
    this.theirs = theirs;
  });
  friendView = vi.fn((view: TableView) => {
    this.view = view;
  });
  endOnline = vi.fn();
}

/** Two players and the room's log between them. */
function room() {
  let log: RoomEntry[] = [];
  const tables = [new FakeTable(), new FakeTable()] as const;
  const votes = [vi.fn(), vi.fn()] as const;
  const plays: OnlinePinball[] = [];
  const queue: RoomEntry[] = [];
  const send = (seat: Seat, d: unknown, reset?: boolean) => {
    if (reset) log = [];
    const entry = { n: log.length + 1, seat, d: JSON.parse(JSON.stringify(d)) } as RoomEntry;
    log.push(entry);
    queue.push(entry);
    // Like the real room: one entry reaches everybody before the next one is handed out.
    if (queue.length > 1) return;
    while (queue[0]) {
      for (const p of [...plays]) p.entry(queue[0]);
      queue.shift();
    }
  };
  const join = (seat: Seat, table: FakeTable) => {
    const play = new OnlinePinball(
      table,
      (d, reset) => send(seat, d, reset),
      (d) => plays[seat === 0 ? 1 : 0]?.live(JSON.parse(JSON.stringify(d))),
      votes[seat]!,
    );
    play.begin(seat);
    for (const e of log) play.entry(e);
    plays[seat] = play;
    return play;
  };
  join(0, tables[0]);
  join(1, tables[1]);
  for (const p of plays) p.ready();
  return { tables, votes, plays, send, join, log: () => log };
}

describe('online pinball', () => {
  it('starts both players on their first ball', () => {
    const { tables, log } = room();
    for (const t of tables) {
      expect(t.startOnline).toHaveBeenCalledTimes(1);
      expect(t.mine).toEqual({ score: 0, ball: 1 });
      expect(t.theirs).toEqual({ score: 0, ball: 1 });
    }
    expect(log()).toHaveLength(1);
  });

  it('tells the friend about each ball lost, and leaves your own table alone', () => {
    const { tables } = room();
    tables[0].onBall!({ score: 5000, ball: 2 });
    expect(tables[1].theirs).toEqual({ score: 5000, ball: 2 });
    expect(tables[0].startOnline).toHaveBeenCalledTimes(1);
    expect(tables[0].friendBall).not.toHaveBeenCalled();
  });

  it('brings a reloaded page back to the ball it was on', () => {
    const { tables, join, plays } = room();
    tables[0].onBall!({ score: 5000, ball: 2 });
    tables[1].onBall!({ score: 700, ball: 2 });
    tables[1].onBall!({ score: 900, ball: 3 });
    const fresh = new FakeTable();
    join(1, fresh);
    for (const p of plays) p.ready();
    expect(fresh.mine).toEqual({ score: 900, ball: 3 });
    expect(fresh.theirs).toEqual({ score: 5000, ball: 2 });
    // The friend's game was not disturbed.
    expect(tables[0].startOnline).toHaveBeenCalledTimes(1);
  });

  it('shows the friend this table live', () => {
    const { tables } = room();
    const view: TableView = {
      score: 1200,
      ball: 2,
      balls: [{ x: 100, y: 640 }],
      flippers: [true, false],
    };
    tables[0].onView!(view);
    expect(tables[1].view).toEqual(view);
    expect(readView(writeView(view))).toEqual(view);
  });

  it('plays again once both have asked', () => {
    const { tables, plays, votes } = room();
    for (const t of tables) t.onBall!({ score: 10, ball: BALLS + 1 });
    plays[0]!.again();
    plays[0]!.again();
    expect(votes[1]).toHaveBeenLastCalledWith(false, true);
    expect(tables[0].startOnline).toHaveBeenCalledTimes(1);
    plays[1]!.again();
    for (const t of tables) {
      expect(t.startOnline).toHaveBeenCalledTimes(2);
      expect(t.theirs).toEqual({ score: 0, ball: 1 });
    }
    expect(votes[1]).toHaveBeenLastCalledWith(false, false);
  });

  it('ends with the room', () => {
    const { tables, plays } = room();
    plays[1]!.end();
    expect(tables[1].endOnline).toHaveBeenCalled();
    tables[0].onView!({ score: 1, ball: 1, balls: [], flippers: [false, false] });
    expect(tables[1].view).toBeNull();
  });

  it('ignores what no table would send', () => {
    const { tables, send } = room();
    for (const d of [
      null,
      'ball',
      { a: 'ball', s: -1, n: 2 },
      { a: 'ball', s: 1.5, n: 2 },
      { a: 'ball', s: 1e12, n: 2 },
      { a: 'ball', s: 10, n: 1 },
      { a: 'ball', s: 10, n: 9 },
      { a: 'win' },
    ])
      send(1, d);
    // Only the host deals.
    send(1, { a: 'start' });
    expect(tables[0].friendBall).not.toHaveBeenCalled();
    expect(tables[0].startOnline).toHaveBeenCalledTimes(1);
    for (const d of [
      null,
      { s: 'x', n: 1, b: [], f: 0 },
      { s: 1, n: 1, b: 'x', f: 0 },
      { s: 1, n: 1, b: Array(50).fill(1), f: 0 },
    ])
      expect(readView(d)).toBeNull();
    expect(readView({ s: 1, n: 99, b: [-5, 10, 'a', 3, 20, 30], f: 3 })).toEqual({
      score: 1,
      ball: BALLS + 1,
      balls: [{ x: 20, y: 30 }],
      flippers: [true, true],
    });
  });
});
