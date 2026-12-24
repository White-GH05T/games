import { describe, expect, it } from 'vitest';
import { emptySave, loadSave, writeSave } from './meta';
import { BALLS, LEVEL_INFO, LEVELS, Pinball, type Level, type PinballEvent } from './sim';
import { FLIPPER, HEIGHT, LEFT, PIVOTS, RIGHT } from './table';

const seeded = (seed: number) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;

/** Flips at balls near a flipper, but misses some. */
function robot(g: Pinball, random: () => number) {
  for (const side of [0, 1] as const) {
    const p = PIVOTS[side];
    const dir = side === 0 ? 1 : -1;
    const near = g.balls.some((b) => {
      const along = (b.x - p.x) * dir;
      return (
        b.where === 'play' &&
        b.vy > -50 &&
        along > 14 &&
        along < FLIPPER.length + 12 &&
        b.y > p.y - 22 + along * 0.3 &&
        b.y < p.y + 50
      );
    });
    if (near && !g.flippers[side].on && random() > 0.35) g.press(side, true);
    else if (!near && g.flippers[side].on) g.press(side, false);
  }
}

interface Played {
  game: Pinball;
  seconds: number;
  events: PinballEvent[];
  /** Balls seen outside the table. */
  outside: number;
}

function play(level: Level, seed: number, flips = true): Played {
  const random = seeded(seed);
  const game = new Pinball(level, random);
  const events: PinballEvent[] = [];
  let seconds = 0;
  let outside = 0;
  while (game.phase !== 'over' && seconds < 900) {
    if (game.phase === 'drained') game.nextBall();
    if (game.waiting && !game.pulling) game.plunge(true);
    else if (game.pulling && game.pull > 0.1 + random() * 0.9) game.plunge(false);
    if (flips) robot(game, random);
    game.step(1 / 60);
    seconds += 1 / 60;
    events.push(...game.events);
    game.events = [];
    for (const b of game.balls)
      if (!(b.x > LEFT && b.x < RIGHT && b.y > 0 && b.y < HEIGHT + 60)) outside++;
  }
  return { game, seconds, events, outside };
}

describe('the pinball table', () => {
  it.each(LEVELS)('keeps every ball on the table and every game ends (%s)', (level) => {
    for (let n = 0; n < 4; n++) {
      const { game, seconds, events, outside } = play(level, 1000 + n * 77);
      expect(outside).toBe(0);
      expect(seconds).toBeLessThan(900);
      expect(game.phase).toBe('over');
      expect(game.ball).toBe(BALLS + 1);
      expect(game.score).toBeGreaterThan(0);
      expect(events.filter((e) => e.t === 'drained')).toHaveLength(BALLS);
    }
  });

  it('never lets a ball bounce between the slingshots for ever', () => {
    // These games used to: both slingshots kicked with exactly the same force every time.
    for (const seed of [1077, 1231, 1539]) {
      // The longest run of kicks with nothing else in between.
      let run = 0;
      let longest = 0;
      for (const e of play('normal', seed).events) {
        run = e.t === 'sling' ? run + 1 : 0;
        longest = Math.max(longest, run);
      }
      expect(longest).toBeLessThan(25);
    }
  });

  it('gives a lost ball back only while the saver is on', () => {
    const saved = play('easy', 5, false).events.filter((e) => e.t === 'saved').length;
    expect(saved).toBeGreaterThan(0);
    expect(LEVEL_INFO.hell.saver).toBe(0);
    expect(play('hell', 5, false).events.some((e) => e.t === 'saved')).toBe(false);
  });

  it('pays more on harder levels', () => {
    const prizes = LEVELS.map((l) => LEVEL_INFO[l].prize);
    expect(prizes).toEqual([...prizes].sort((a, b) => a - b));
    expect(new Set(prizes).size).toBe(LEVELS.length);
  });

  it('launches harder the further the plunger is pulled', () => {
    const top = (pull: number) => {
      const g = new Pinball('normal', seeded(3));
      g.plunge(true);
      while (g.pull < pull) g.step(1 / 240);
      g.plunge(false);
      let highest = HEIGHT;
      for (let i = 0; i < 240; i++) {
        g.step(1 / 240);
        highest = Math.min(highest, g.balls[0]!.y);
      }
      return highest;
    };
    expect(top(0.9)).toBeLessThan(top(0.15));
  });

  it('carries on from the ball and score an online game had reached', () => {
    const g = new Pinball('normal', seeded(3), { score: 4200, ball: 3 });
    expect(g).toMatchObject({ score: 4200, ball: 3, phase: 'playing' });
    expect(g.waiting).toBe(true);
    expect(new Pinball('normal', seeded(3), { score: 4200, ball: BALLS + 1 }).phase).toBe('over');
  });
});

describe('saved pinball settings', () => {
  const memory = (text: string | null) => {
    let kept = text;
    return {
      getItem: () => kept,
      setItem: (_: string, v: string) => {
        kept = v;
      },
    };
  };

  it('remembers the setup and best scores', () => {
    const storage = memory(null);
    const save = emptySave();
    save.mode = 'local';
    save.level = 'hell';
    save.best.hell = 123_000;
    writeSave(save, storage);
    expect(loadSave(storage)).toEqual(save);
  });

  it('starts afresh when what is stored makes no sense', () => {
    expect(loadSave(memory('{oops'))).toEqual(emptySave());
    expect(loadSave(memory('{"mode":"x","level":"y","best":{"easy":-5,"hell":"no"}}'))).toEqual(
      emptySave(),
    );
  });
});
