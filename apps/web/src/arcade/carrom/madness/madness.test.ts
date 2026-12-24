import { describe, expect, it } from 'vitest';
import { STRIKER_R } from '../physics';
import { COLORS } from './art';
import { cornersOf, depthOf, LINE_OFFSET, makeBoard, MAX_PLAYERS, onLine, POCKET_R } from './board';
import { pickCorner, pickPower, Planner } from './planner';
import { MAD_LEVEL_INFO, POWERS, POWER_IDS, type MadLevel, type TaskKind } from './powers';
import { emptyMadSave, loadMadSave, paintSeat, writeMadSave } from './setup';
import { CROWN, LONGEST_SHOT, Madness, STRIKER, type Effect, type MadDisc } from './sim';

const COUNTS = [2, 3, 4, 5, 6, 7, 8];

function rng(seed: number) {
  let s = seed;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}

const players = (n: number) =>
  Array.from({ length: n }, (_, i) => ({ name: `P${i}`, color: i, computer: true }));

describe('madness boards', () => {
  it.each(COUNTS)('%i players each get a side, and there is a pocket in every corner', (n) => {
    const board = makeBoard(n);
    expect(board.seats).toHaveLength(n);
    expect(board.pockets).toHaveLength(n === 2 ? 4 : n);
    // The first player sits at the bottom, with their right on the right.
    expect(board.seats[0]!.out.y).toBeCloseTo(1);
    expect(board.seats[0]!.right.x).toBeCloseTo(1);
    // Pockets touch both cushions of their corner.
    for (const p of board.pockets) expect(depthOf(board, p)).toBeLessThan(POCKET_R);
    for (const seat of board.seats) {
      expect(seat.half).toBeGreaterThan(80);
      for (const s of [-seat.half, 0, seat.half]) {
        const at = onLine(seat, s);
        expect(depthOf(board, at)).toBeGreaterThan(LINE_OFFSET - 1);
        for (const p of board.pockets)
          expect(Math.hypot(p.x - at.x, p.y - at.y)).toBeGreaterThan(POCKET_R + STRIKER_R);
      }
    }
  });

  it('two players get a rectangle, everyone else a regular shape', () => {
    const size = (n: number) => {
      const c = cornersOf(makeBoard(n).walls);
      return c.map((p, i) => {
        const q = c[(i + 1) % c.length]!;
        return Math.round(Math.hypot(p.x - q.x, p.y - q.y));
      });
    };
    expect(new Set(size(2)).size).toBe(2);
    for (const n of COUNTS.slice(1)) expect(new Set(size(n)).size).toBe(1);
  });
});

/** Plays a whole game between computers, checking the table after every shot. */
function playOut(n: number, level: MadLevel, seed: number) {
  const random = rng(seed + 5);
  const game = new Madness(players(n), level, seed);
  let shots = 0;
  let longest = 0;
  const powers = new Set<string>();
  while (game.phase !== 'over' && shots < 600) {
    if (game.phase === 'choose') game.choose(pickPower(game, random));
    else if (game.phase === 'corner') expect(game.cover(pickCorner(game, random))).toBe(true);
    else {
      expect(game.tasks.filter((t) => t.kind === 'corner').length).toBeLessThanOrEqual(1);
      expect(game.tasks.every((t) => !game.discs[t.coin]!.off)).toBe(true);
      const planner = new Planner(game, random);
      planner.think(Infinity);
      const { shot } = planner;
      if (!game.shoot(shot)) expect(game.shoot({ ...shot, s: game.lineAt })).toBe(true);
      let time = 0;
      while (!game.still) {
        game.step();
        time += 1 / 240;
        expect(time).toBeLessThan(LONGEST_SHOT + 1);
      }
      longest = Math.max(longest, time);
      for (const d of game.discs)
        if (!d.off) expect(depthOf(game.board, d)).toBeGreaterThan(d.r - 1);
      game.finish();
      shots++;
    }
    for (const e of game.events) if (e.t === 'power') powers.add(e.power);
    game.events = [];
  }
  return { game, shots, longest, powers };
}

describe('madness games between computers', () => {
  it.each(COUNTS)(
    '%i players: nothing leaves the board and somebody wins',
    (n) => {
      const { game, powers } = playOut(n, 'hell', n * 100 + 7);
      expect(game.phase).toBe('over');
      expect(game.left(game.winner!)).toBe(0);
      expect(powers.size).toBeGreaterThan(0);
    },
    30_000,
  );
});

/** A table with only the coins a test puts there; player 0 is to shoot. */
function table(n: number, level: MadLevel = 'easy') {
  const game = new Madness(players(n), level, 42);
  game.turn = 0;
  game.tasks = [];
  for (const d of game.discs) if (d.owner !== STRIKER) d.off = true;
  const coins = (owner: number) => game.discs.filter((d) => d.owner === owner);
  const put = (d: MadDisc, x: number, y: number) => Object.assign(d, { x, y, off: false });
  // Everybody keeps a coin near the centre, so that nobody has won.
  for (let i = 0; i < n; i++) put(coins(i)[0]!, i * 34 - n * 17, -40);
  const effect = (power: Effect['power'], e: Partial<Effect> = {}) =>
    game.effects.push({ power, seat: null, left: 9, ...e });
  /** Rolls coins into corners while the striker taps along its own line. */
  const pot = (list: [MadDisc, number][], { foul = false, banked = false } = {}) => {
    game.place(0);
    expect(game.shoot({ s: 0, angle: 0, speed: 60 })).toBe(true);
    const roll = (d: MadDisc, pocket: number) => {
      const p = game.board.pockets[pocket]!;
      const far = Math.hypot(p.x, p.y);
      put(d, (p.x / far) * (far - 60), (p.y / far) * (far - 60));
      d.vx = (p.x / far) * 500;
      d.vy = (p.y / far) * 500;
    };
    for (const [d, pocket] of list) roll(d, pocket);
    if (foul) roll(game.striker, 1);
    game.world.banked = banked;
    while (!game.still) game.step();
    game.finish();
  };
  return { game, coins, put, effect, pot };
}

describe('madness rules', () => {
  it('keeps the turn for an own coin and passes it on after a miss', () => {
    const { game, coins, pot } = table(3);
    pot([[coins(0)[1]!, 0]]);
    expect(game.turn).toBe(0);
    expect(game.left(0)).toBe(1);
    pot([]);
    expect(game.turn).toBe(1);
  });

  it('brings other players’ coins back to the board', () => {
    const { game, coins, pot } = table(3);
    const theirs = coins(1)[1]!;
    pot([[theirs, 0]]);
    expect(theirs.off).toBe(false);
    expect(depthOf(game.board, theirs)).toBeGreaterThan(LINE_OFFSET);
    expect(game.turn).toBe(1);
  });

  it('makes the shooter pay for pocketing the striker', () => {
    const { game, coins, pot } = table(4);
    const before = game.left(0);
    pot([[coins(0)[1]!, 0]], { foul: true });
    // The coin from this shot and one from before come back.
    expect(game.left(0)).toBe(before + 2);
    expect(game.turn).toBe(1);
  });

  it('lets an extra life forgive a foul, once', () => {
    const { game, coins, pot } = table(4);
    game.lives[0] = 1;
    pot([[coins(0)[1]!, 0]], { foul: true });
    expect(coins(0)[1]!.off).toBe(true);
    expect(game.turn).toBe(0);
    // It was needed only for the foul, and it is used up when the turn would have ended.
    pot([], { foul: true });
    expect([game.turn, game.lives[0]]).toEqual([0, 0]);
    pot([]);
    expect(game.turn).toBe(1);
  });

  it('sends coins from a covered corner back to the centre', () => {
    const { game, coins, effect, pot } = table(5);
    effect('lid', { pocket: 2 });
    const coin = coins(0)[1]!;
    pot([[coin, 2]]);
    expect(coin.off).toBe(false);
    expect(Math.hypot(coin.x, coin.y)).toBeLessThan(200);
    expect(game.turn).toBe(1);
  });

  it('ends the game when somebody clears their colour', () => {
    const { game, coins, pot } = table(3);
    pot([[coins(0)[0]!, 0]]);
    expect([game.phase, game.winner]).toEqual(['over', 0]);
  });

  it('gives the rarest powers for the crown, and another shot', () => {
    const { game, coins, pot } = table(3);
    pot([[coins(CROWN)[0]!, 0]]);
    expect(game.phase).toBe('choose');
    expect(new Set(game.offer).size).toBe(3);
    expect(game.offer.every((p) => POWERS[p].rarity !== 'common')).toBe(true);
    game.offer = ['life', 'giant', 'aim'];
    game.choose(0);
    expect([game.phase, game.turn, game.lives[0]]).toEqual(['aim', 0, 1]);
  });

  const task = (kind: TaskKind, pocket: number | null = null) => {
    const t = table(4);
    const coin = t.coins(0)[1]!;
    t.game.tasks = [{ kind, coin: coin.id, pocket, left: 9 }];
    return { ...t, coin };
  };

  it('gives a power for a finished task', () => {
    const { game, coin, pot } = task('pot');
    pot([[coin, 0]]);
    expect(game.phase).toBe('choose');
    expect(game.tasks).toHaveLength(0);
  });

  it('checks that the striker came off a wall', () => {
    for (const banked of [false, true]) {
      const { game, coin, pot } = task('bank');
      pot([[coin, 0]], { banked });
      expect(game.phase).toBe(banked ? 'choose' : 'aim');
    }
  });

  it('checks the flagged corner', () => {
    for (const pocket of [2, 3]) {
      const { game, coin, pot } = task('corner', 3);
      pot([[coin, pocket]]);
      expect(game.phase).toBe(pocket === 3 ? 'choose' : 'aim');
    }
  });

  it('checks for a second coin in the same shot', () => {
    for (const both of [false, true]) {
      const { game, coins, coin, pot } = task('combo');
      pot(
        both
          ? [
              [coin, 0],
              [coins(0)[2]!, 3],
            ]
          : [[coin, 0]],
      );
      expect(game.phase).toBe(both ? 'choose' : 'aim');
    }
  });
});

describe('madness powers', () => {
  const choose = (n: number, power: Effect['power']) => {
    const t = table(n);
    t.game.phase = 'choose';
    t.game.offer = [power];
    t.game.choose(0);
    return t;
  };

  it('puts three stones clear of the coins and the lines', () => {
    const { game } = choose(6, 'stones');
    const [stones] = game.effects;
    expect(stones!.spots).toHaveLength(3);
    for (const p of stones!.spots!) expect(depthOf(game.board, p)).toBeGreaterThan(LINE_OFFSET);
    expect(game.turn).toBe(1);
  });

  it('asks for a corner before covering it', () => {
    const { game } = choose(4, 'lid');
    expect(game.phase).toBe('corner');
    expect(game.cover(9)).toBe(false);
    expect(game.cover(2)).toBe(true);
    expect(game.covered).toEqual([2]);
  });

  it('lets the striker pass through ghost coins, but not other coins', () => {
    const { game, coins, put, effect } = table(4);
    const ghost = put(coins(1)[1]!, 0, 60) as MadDisc;
    effect('ghost', { coins: [ghost.id] });
    game.world = { ...game.world, ghosts: [ghost.id] };
    game.shoot({ s: 0, angle: -Math.PI / 2, speed: 900 });
    for (let i = 0; i < 240 && game.striker.y > 0; i++) game.step();
    expect(game.striker.y).toBeLessThanOrEqual(0);
    expect([ghost.x, ghost.y]).toEqual([0, 60]);
  });

  it('works only for the player it is meant for, and wears off', () => {
    const { game, pot } = choose(3, 'mirror');
    expect(game.turn).toBe(1);
    expect(game.feels('mirror')).toBeDefined();
    pot([]);
    expect(game.turn).toBe(2);
    expect(game.effects).toHaveLength(0);
  });

  it('never gives away the winning coin', () => {
    const { game, coins, pot } = table(3);
    for (let i = 0; i < 40; i++) {
      pot([[coins(CROWN)[0]!, 0]]);
      expect(game.offer).not.toContain('lucky');
      game.offer = ['life'];
      game.choose(0);
      game.lives[0] = 0;
    }
  });

  it('brings every shot to an end, even with ice, wind and a magnet behind a stone', () => {
    const { game, coins, put, effect } = table(4);
    const p = game.board.pockets[0]!;
    const far = Math.hypot(p.x, p.y);
    const at = (d: number) => ({ x: (p.x / far) * (far - d), y: (p.y / far) * (far - d) });
    effect('stones', { spots: [at(52)] });
    effect('magnet', { seat: 0 });
    effect('ice', { seat: 0 });
    effect('wind', { seat: 0, angle: 0.8 });
    game.shoot({ s: 0, angle: 0, speed: 60 });
    const coin = coins(0)[1]!;
    put(coin, at(110).x, at(110).y);
    coin.vx = p.x;
    coin.vy = p.y;
    let time = 0;
    while (!game.still && time < 60) {
      game.step();
      time += 1 / 240;
    }
    expect(time).toBeLessThan(LONGEST_SHOT + 1);
  });

  it('describes every power', () => {
    for (const id of POWER_IDS) expect(POWERS[id].text.length).toBeLessThan(75);
  });
});

describe('madness saves', () => {
  it('goes on with a stored game exactly where it was', () => {
    const game = new Madness(players(3), 'hell', 9);
    const again = () => {
      const s = JSON.parse(JSON.stringify(game.save())) as ReturnType<Madness['save']>;
      return new Madness(s.players, s.level, s.seed, s);
    };
    const copies = [again(), again()];
    expect(copies[0]!.save()).toEqual(game.save());
    for (const g of copies) {
      g.shoot({ s: g.lineAt, angle: Math.atan2(-g.striker.y, -g.striker.x), speed: 2600 });
      while (!g.still) g.step();
      g.finish();
    }
    expect(copies[0]!.save()).toEqual(copies[1]!.save());
    expect(copies[0]!.save()).not.toEqual(game.save());
  });

  it('remembers an open choice of powers', () => {
    const { game, coins, pot } = table(3);
    pot([[coins(CROWN)[0]!, 0]]);
    const s = JSON.parse(JSON.stringify(game.save())) as ReturnType<Madness['save']>;
    const copy = new Madness(s.players, s.level, s.seed, s);
    expect(copy.offer).toEqual(game.offer);
    copy.offer = ['life'];
    copy.choose(0);
    // The crown also gives another shot.
    expect([copy.phase, copy.turn]).toEqual(['aim', 0]);
  });

  it('keeps the setup, and starts afresh when it can’t be read', () => {
    let stored: string | null = null;
    const storage = {
      getItem: () => stored,
      setItem: (_: string, v: string) => {
        stored = v;
      },
    };
    const save = { ...emptyMadSave(), count: 8, level: 'hell' as const, trophies: 12 };
    writeMadSave(save, storage);
    expect(loadMadSave(storage)).toEqual(save);
    stored = '{"count":99,"level":"?","seats":[{"color":0},{"color":0}]}';
    expect(loadMadSave(storage)).toEqual({ ...emptyMadSave(), count: MAX_PLAYERS });
    stored = 'nonsense';
    expect(loadMadSave(storage)).toEqual(emptyMadSave());
  });

  it('never gives two players the same colour', () => {
    let { seats } = emptyMadSave();
    for (let i = 0; i < 40; i++) {
      seats = paintSeat(seats, i % MAX_PLAYERS, (i * 7) % COLORS.length);
      expect(new Set(seats.map((s) => s.color)).size).toBe(MAX_PLAYERS);
    }
    expect(seats[39 % MAX_PLAYERS]!.color).toBe((39 * 7) % COLORS.length);
  });

  it('pays more for harder levels', () => {
    const { easy, normal, difficult, hell } = MAD_LEVEL_INFO;
    expect(easy.prize).toBeLessThan(normal.prize);
    expect(normal.prize).toBeLessThan(difficult.prize);
    expect(difficult.prize).toBeLessThan(hell.prize);
  });
});
