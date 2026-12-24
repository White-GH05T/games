import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Chess, QUEEN, sideOf, squareOf } from '@frontier/shared/chess';
import type { Level } from '../ai';
import type { Question, Reply } from './computer.worker';
import { MadnessChessGame, type MadChessHud } from './MadnessChessGame';
import { SPLITS } from './splits';

// The game without its picture: nothing here looks at the 3D board.
vi.mock('../stage', () => ({
  ChessStage: class {
    view = new Proxy({}, { get: () => () => undefined });
    dispose() {}
  },
}));

const sq = squareOf;

function open(level: Level, side: 'w' | 'b') {
  let hud!: MadChessHud;
  const messages: string[] = [];
  const game = new MadnessChessGame({} as HTMLCanvasElement, (h) => {
    hud = h;
    messages.push(h.message);
  });
  game.configure({ madOpponent: 'cpu', level, side });
  game.start();
  return {
    game,
    messages,
    get hud() {
      return hud;
    },
  };
}

/** Lets the computer finish everything it wants to do. */
function wait(t: { readonly hud: MadChessHud }) {
  for (let i = 0; i < 12 && t.hud.thinking; i++) vi.runOnlyPendingTimers();
  expect(t.hud.thinking).toBe(false);
}

beforeEach(() => {
  // Thinking is measured on the real clock; only the pauses are skipped.
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  vi.stubGlobal('window', globalThis);
  vi.stubGlobal('Worker', undefined);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('Madness Chess against the computer', () => {
  it('needs no passing around: split, then play', () => {
    const t = open('easy', 'w');
    expect(t.hud).toMatchObject({ step: 'split', who: 'w', me: 'w' });
    t.game.split(SPLITS.balanced);
    expect(t.hud).toMatchObject({ step: 'playing', thinking: false });
    expect(t.hud.secrets!.storage).toBe(70);
    t.game.tap(sq('e2'));
    t.game.tap(sq('e4'));
    expect(t.hud.thinking).toBe(true);
    // Taps while the computer thinks do nothing.
    t.game.tap(sq('d2'));
    expect(t.hud.selected).toBe(-1);
    t.game.tap(sq('d4'));
    t.game.use('break');
    expect(t.hud.selected).toBe(-1);
    expect(t.hud.tool).toBeNull();
    wait(t);
    expect(t.hud.view.log.length).toBeGreaterThan(1);
    expect(t.hud.view.board[sq('d2')]).toBe(1);
    t.game.dispose();
  });

  it('lets the computer open when the player takes black', () => {
    const t = open('normal', 'b');
    t.game.split(SPLITS.saver);
    expect(t.hud.thinking).toBe(true);
    wait(t);
    expect(t.hud.me).toBe('b');
    expect(t.hud.view.actor).toBe('b');
    t.game.dispose();
  });

  it('drops an answer that no longer counts', () => {
    const t = open('easy', 'w');
    t.game.split(SPLITS.balanced);
    t.game.tap(sq('e2'));
    t.game.tap(sq('e4'));
    t.game.resign();
    expect(t.hud).toMatchObject({ step: 'over', thinking: false, earned: 0 });
    expect(t.hud.save.madRecord.easy.lost).toBe(1);
    const { length } = t.hud.view.log;
    vi.runAllTimers();
    expect(t.hud.view.log).toHaveLength(length);
    t.game.start();
    expect(t.hud).toMatchObject({ step: 'split', message: '' });
    vi.runAllTimers();
    expect(t.hud.step).toBe('split');
    t.game.dispose();
  });

  it('keeps a piece picked up after a double tap', () => {
    const t = open('easy', 'w');
    t.game.split(SPLITS.balanced);
    t.game.tap(sq('e2'));
    t.game.tap(sq('e2'), true);
    expect(t.hud.selected).toBe(sq('e2'));
    // A slower second tap puts it down.
    t.game.tap(sq('e2'));
    expect(t.hud.selected).toBe(-1);
    // Only the picked-up piece is protected: anywhere else a quick second tap counts.
    t.game.tap(sq('d2'), true);
    expect(t.hud.selected).toBe(sq('d2'));
    t.game.dispose();
  });

  it('takes only the answer it waits for from its worker, and thinks here if that breaks', () => {
    const asked: Question[] = [];
    let desk!: { onmessage(e: { data: Reply }): void; onerror(): void };
    vi.stubGlobal(
      'Worker',
      class {
        constructor() {
          desk = this as never;
        }
        postMessage(q: Question) {
          asked.push(q);
        }
        terminate() {}
      },
    );
    const t = open('easy', 'w');
    const begin = () => {
      t.game.start();
      t.game.split(SPLITS.balanced);
      t.game.tap(sq('e2'));
      t.game.tap(sq('e4'));
      vi.runOnlyPendingTimers();
    };
    const reply = (q: Question, from: string, to: string) =>
      desk.onmessage({ data: { id: q.id, acts: [{ a: 'move', from: sq(from), to: sq(to) }] } });
    begin();
    t.game.resign();
    begin();
    expect(asked).toHaveLength(2);
    // The computer is told no more than a player in its seat sees.
    expect(asked[1]!.view.me).toBe('b');
    expect(asked[1]!.view.worth[sq('e4')]).toBeNull();
    reply(asked[0]!, 'a7', 'a6');
    expect(t.hud).toMatchObject({ thinking: true });
    expect(t.hud.view.log).toHaveLength(1);
    reply(asked[1]!, 'e7', 'e5');
    expect(t.hud).toMatchObject({ thinking: false });
    expect(t.hud.view.log).toHaveLength(2);
    t.game.tap(sq('d2'));
    t.game.tap(sq('d4'));
    vi.runOnlyPendingTimers();
    expect(asked).toHaveLength(3);
    desk.onerror();
    wait(t);
    expect(asked).toHaveLength(3);
    expect(t.hud.view.log.length).toBeGreaterThan(3);
    t.game.dispose();
  });

  it('plays whole games without getting stuck or giving secrets away', () => {
    let seed = 5;
    const rng = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
    const any = <T>(list: readonly T[]) => list[Math.floor(rng() * list.length)]!;
    for (let n = 0; n < 6; n++) {
      const t = open(n % 2 ? 'normal' : 'easy', n % 3 ? 'w' : 'b');
      t.game.split(SPLITS.balanced);
      for (let turn = 0; turn < 70 && t.hud.step === 'playing'; turn++) {
        wait(t);
        if (t.hud.step !== 'playing') break;
        const { hud } = t;
        // Whatever the computer did, the next word is the player's.
        expect(hud.view.actor).toBe(hud.me);
        // Nothing of the computer's coins ever reaches the page.
        hud.view.board.forEach((p, at) => {
          const theirs = p !== 0 && sideOf(p) === (hud.me === 'w' ? -1 : 1);
          if (theirs) expect(hud.secrets!.worth[at]).toBeNull();
        });
        expect(hud.view.log.some((e) => e.t === 'donate' && e.by !== hud.me)).toBe(false);
        if (hud.view.offer) {
          t.game.answer(rng() < 0.5);
          continue;
        }
        // Now and then the player tries something else first.
        const tool = any(['bribe', 'offer', 'donate', 'break'] as const);
        if (rng() < 0.4 && !hud.blocked[tool]) {
          t.game.use(tool);
          t.game.tap(any([...Array(64).keys()]));
          if (t.hud.target >= 0) t.game.confirm(5);
          if (t.hud.tool) t.game.cancel();
          if (t.hud.view.actor !== t.hud.me || t.hud.step !== 'playing') continue;
        }
        if (rng() < 0.3 && !t.hud.blocked.rage) t.game.rage();
        const moves = new Chess(t.hud.view.fen).moves();
        // The first move of a rage can't give check, so it may take a few tries.
        for (let i = 0; i < 9 && t.hud.view.actor === t.hud.me; i++) {
          const m = any(moves);
          if (t.hud.selected >= 0) t.game.tap(t.hud.selected);
          t.game.tap(m.from);
          t.game.tap(m.to);
          if (t.hud.promoting) t.game.promote(QUEEN);
          if (t.hud.view.log.length > hud.view.log.length + 1 || t.hud.view.raging) break;
        }
      }
      expect(t.messages.join('\n')).not.toMatch(/undefined|null|NaN/);
      t.game.dispose();
    }
  }, 60_000);
});
