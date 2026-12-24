import { MAX_SHOT_SPEED } from '../physics';
import { onLine, type Point } from './board';
import { MAD_LEVEL_INFO, type PowerId } from './powers';
import { advance, atRest, CROWN, STRIKER, type Madness, type MadDisc, type MadShot } from './sim';

/** The computer looks at the board in steps this long: rougher than play, twice as quick. */
const DT = 1 / 120;

/** Shortest distance from `p` to the line between `a` and `b`. */
function lineDistance(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const t = Math.max(
    0,
    Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1)),
  );
  return Math.hypot(p.x - (a.x + dx * t), p.y - (a.y + dy * t));
}

/**
 * Works out a computer player's shot by trying promising ones in its head. It thinks a little
 * at a time, so the page never stops responding, even with eight players' coins on the board.
 */
export class Planner {
  private readonly tries: MadShot[] = [];
  private best: MadShot | null = null;
  private bestScore = -Infinity;
  private readonly skill: number;

  constructor(
    private readonly game: Madness,
    private readonly random: () => number,
  ) {
    this.skill = MAD_LEVEL_INFO[game.level].skill;
    this.collect();
  }

  /** Thinks for about `ms` milliseconds. True once it has made up its mind. */
  think(ms: number, now: () => number = () => performance.now()): boolean {
    const until = now() + ms;
    while (this.tries.length > 0) {
      const shot = this.tries.shift()!;
      const score = this.score(shot) + this.random() * 0.5;
      if (score > this.bestScore) {
        this.bestScore = score;
        this.best = shot;
      }
      if (now() >= until) break;
    }
    return this.tries.length === 0;
  }

  /** The chosen shot, with the player's clumsiness. */
  get shot(): MadShot {
    const { best, game } = this;
    const shot = best ?? this.wild(0);
    let error = 1 - this.skill;
    if (game.feels('mirror')) error += 0.9;
    if (game.feels('dark')) error += 0.6;
    return {
      s: shot.s,
      angle: shot.angle + (this.random() - 0.5) * 0.24 * error,
      speed: shot.speed * (1 + (this.random() - 0.5) * 0.4 * error),
    };
  }

  private places(): number[] {
    const { half } = this.game.board.seats[this.game.turn]!;
    const count = 9;
    return Array.from({ length: count }, (_, i) => (i / (count - 1)) * half * 2 - half).filter(
      (s) => !this.game.blockedAt(s),
    );
  }

  /** Lines the striker up behind each coin so that it heads for a pocket. */
  private collect() {
    const { game } = this;
    const line = game.board.seats[game.turn]!;
    const { r } = game.striker;
    const { world } = game;
    const live = game.discs.filter((d) => !d.off && d.owner !== STRIKER);
    const targets = live.filter(
      (d) => (d.owner === game.turn || d.owner === CROWN) && !world.ghosts.includes(d.id),
    );
    const open = world.pockets.filter((_, i) => !game.covered.includes(i));
    const clear = (a: Point, b: Point, wide: number, not: MadDisc) =>
      live.every((d) => d === not || lineDistance(d, a, b) >= d.r + wide - 1) &&
      world.stones.every((s) => lineDistance(s, a, b) >= 21 + wide - 1);
    const found: { shot: MadShot; value: number }[] = [];
    for (const s of this.places()) {
      const from = onLine(line, s);
      for (const t of targets)
        for (const p of open) {
          const far = Math.hypot(p.x - t.x, p.y - t.y);
          const dir = { x: (p.x - t.x) / far, y: (p.y - t.y) / far };
          const ghost = { x: t.x - dir.x * (t.r + r), y: t.y - dir.y * (t.r + r) };
          const ax = ghost.x - from.x;
          const ay = ghost.y - from.y;
          const reach = Math.hypot(ax, ay);
          if (reach < 1) continue;
          const cut = (ax * dir.x + ay * dir.y) / reach;
          if (cut < 0.3 || !clear(from, ghost, r, t) || !clear(t, p, t.r, t)) continue;
          const marked = game.tasks.some((k) => k.coin === t.id) || t.owner === CROWN;
          const value = cut * 2 - (reach + far) / 1200 + (marked ? 0.35 : 0);
          found.push({ shot: { s, angle: Math.atan2(ay, ax), speed: 0 }, value });
        }
    }
    found.sort((a, b) => b.value - a.value);
    // Weaker players see fewer of the good shots.
    for (const { shot } of found.slice(0, Math.round(4 + this.skill * 12)))
      for (const f of [0.38, 0.6, 0.85]) this.tries.push({ ...shot, speed: f * MAX_SHOT_SPEED });
    for (let i = 0; i < 8; i++) this.tries.push(this.wild(i));
  }

  /** A shot at the pack, for when nothing lines up. */
  private wild(i: number): MadShot {
    const { game } = this;
    const places = this.places();
    const s = places[Math.floor(this.random() * places.length)] ?? game.lineAt;
    const from = onLine(game.board.seats[game.turn]!, s);
    const own = game.discs.filter((d) => d.owner === game.turn && !d.off);
    const at = own[i % Math.max(1, own.length)] ?? { x: 0, y: 0 };
    return {
      s,
      angle: Math.atan2(at.y - from.y, at.x - from.x) + (this.random() - 0.5) * 0.08,
      speed: (0.55 + this.random() * 0.45) * MAX_SHOT_SPEED,
    };
  }

  /** Plays a shot on a copy of the board. Wind, ice and the magnet still come as a surprise. */
  private score(shot: MadShot): number {
    const { game } = this;
    const discs = game.discs.map((d) => ({ ...d }));
    const striker = discs.at(-1)!;
    Object.assign(striker, onLine(game.board.seats[game.turn]!, shot.s), {
      vx: Math.cos(shot.angle) * shot.speed,
      vy: Math.sin(shot.angle) * shot.speed,
    });
    const world = { ...game.world, wind: null, grip: 1, magnet: null };
    Object.assign(world, { wall: false, hit: false, banked: false, time: 0 });
    const { covered } = game;
    let own = 0;
    let score = 0;
    for (let t = 0; t < 7 && !atRest(discs); t += DT)
      for (const { disc, pocket } of advance(discs, world, DT)) {
        if (disc.owner === STRIKER) score -= 30;
        else if (covered.includes(pocket)) score -= 1;
        else if (disc.owner === game.turn) {
          own++;
          score += 10;
        } else if (disc.owner === CROWN) score += 14;
        else score -= 0.5;
        const task = game.tasks.find((k) => k.coin === disc.id);
        if (task && (task.kind !== 'corner' || task.pocket === pocket)) score += 5;
      }
    if (own >= game.left(game.turn)) score += 50;
    return score;
  }
}

/** How much the computer likes each power. */
const WORTH: Partial<Record<PowerId, number>> = {
  lucky: 10,
  life: 7,
  magnet: 7,
  comeback: 6,
  giant: 4,
  mirror: 4,
  lid: 3,
};

/** The power a computer player takes. Better players choose better. */
export function pickPower(game: Madness, random: () => number): number {
  const { skill } = MAD_LEVEL_INFO[game.level];
  const worth = game.offer.map((p) => (WORTH[p] ?? 2) * skill + random() * 4);
  return worth.indexOf(Math.max(...worth));
}

/** The corner a computer player covers. */
export function pickCorner(game: Madness, random: () => number): number {
  const open = game.board.pockets.map((_, i) => i).filter((i) => !game.covered.includes(i));
  return open[Math.floor(random() * open.length)]!;
}
