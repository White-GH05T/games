import {
  ARCH,
  BALL_R,
  BUMPER_R,
  BUMPERS,
  CHARGES,
  DRAIN_Y,
  DROPS,
  EYE,
  FLIPPER,
  GATE,
  LANE_WALLS,
  LANE_X,
  LANES,
  LEFT,
  PIVOTS,
  PLUNGER,
  RAIL_R,
  RAILS,
  RIGHT,
  RIGHT_ORBIT,
  SLINGS,
  SPINNER,
  type Point,
} from './table';

export type Level = 'easy' | 'normal' | 'difficult' | 'hell';
export const LEVELS: readonly Level[] = ['easy', 'normal', 'difficult', 'hell'];

export const LEVEL_INFO: Record<
  Level,
  {
    label: string;
    blurb: string;
    color: string;
    /** Pull down the table, in units per second squared. */
    gravity: number;
    /** How long a lost ball is given back after each launch. */
    saver: number;
    /** Every score is multiplied by this. */
    prize: number;
  }
> = {
  easy: {
    label: 'Easy',
    blurb: 'A gentle slope, and lost balls come back for 25 seconds.',
    color: '#5ee07a',
    gravity: 760,
    saver: 25,
    prize: 1,
  },
  normal: {
    label: 'Normal',
    blurb: 'A real table: 12 seconds of ball saver.',
    color: '#5cc8ff',
    gravity: 950,
    saver: 12,
    prize: 2,
  },
  difficult: {
    label: 'Difficult',
    blurb: 'Steep and fast, with 6 seconds of ball saver.',
    color: '#ffb02e',
    gravity: 1180,
    saver: 6,
    prize: 3,
  },
  hell: {
    label: 'Hell',
    blurb: 'The steepest table there is. No ball comes back.',
    color: '#ff4d4d',
    gravity: 1450,
    saver: 0,
    prize: 5,
  },
};

/** What each part of the table is worth, before the level's multiplier. */
export const POINTS = {
  sling: 100,
  spin: 200,
  bumper: 1000,
  lane: 1000,
  sky: 10_000,
  charge: 1500,
  charged: 10_000,
  drop: 2000,
  storm: 15_000,
  orbit: 4000,
  eye: 7500,
  jackpot: 50_000,
  /** Per lane, target and orbit, times the bonus multiplier, when the ball is lost. */
  bonus: 1000,
};

export const BALLS = 3;
export const MAX_MULTIPLIER = 6;
export const MAX_CHARGE = 3;

export interface Ball {
  id: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  /** `lane`: resting on the plunger. `eye`: held by the eye of the storm. */
  where: 'lane' | 'play' | 'eye';
  /** Seconds until the eye or the automatic plunger lets it go. */
  hold: number;
  /** Seconds during which the eye leaves it alone. */
  free: number;
  /** Lane it is passing through, so one pass counts once. */
  lane: number;
  /** Where it was when it last moved properly, and for how long it hasn't. */
  still: { x: number; y: number; t: number };
}

/** Things worth showing or announcing. */
export type PinballEvent =
  | { t: 'launch' }
  | { t: 'bumper' | 'sling' | 'charge' | 'drop' | 'lane'; i: number }
  | { t: 'spin' }
  /** Points with a name: these are announced. */
  | {
      t: 'award';
      name: 'sky' | 'charged' | 'storm' | 'orbit' | 'eye' | 'jackpot' | 'multiball';
      points: number;
    }
  | { t: 'saved' }
  /** The ball is lost. Nothing moves until `nextBall`. */
  | { t: 'drained'; bonus: number };

export interface Flipper {
  /** Current angle: `FLIPPER.rest` when down, `-FLIPPER.up` when raised. */
  angle: number;
  /** Change of that angle per second. */
  speed: number;
  on: boolean;
}

/** Everything that has to survive when a game is picked up again. */
export interface Progress {
  score: number;
  /** The ball being played, from 1; `BALLS + 1` once all are lost. */
  ball: number;
}

const STEP = 1 / 1000;
const MAX_SPEED = 2600;
/** Impacts slower than this don't bounce, so a ball can come to rest. */
const SOFT = 45;
const FRICTION = 0.03;

/**
 * One player's table: the ball's physics and the rules of the game, with nothing about how it
 * is drawn or controlled.
 */
export class Pinball {
  readonly level: Level;
  balls: Ball[] = [];
  readonly flippers: [Flipper, Flipper] = [resting(), resting()];
  score = 0;
  ball = 1;
  phase: 'playing' | 'drained' | 'over' = 'playing';
  /** 0 to 1: how far the plunger is pulled back. */
  pull = 0;
  pulling = false;
  lanes = [false, false, false];
  drops = DROPS.map(() => true);
  charges = CHARGES.map(() => false);
  /** Bumpers are worth this many times more. */
  charge = 1;
  multiplier = 1;
  /** Lanes, targets and orbits made with this ball. */
  made = 0;
  /** STORM is complete: the eye starts multiball. */
  eyeLit = false;
  multiball = false;
  /** Seconds of ball saver left. */
  saver = 0;
  /** Half turns of the spinner so far, for drawing it. */
  spin = 0;
  events: PinballEvent[] = [];

  private readonly gravity: number;
  private readonly prize: number;
  private spinSpeed = 0;
  /** The saver starts once the ball has reached the playfield. */
  private saverReady = 0;
  private ids = 0;
  private ejectLeft = true;
  /** Seconds until a kicker can fire again. */
  private readonly rest = { sling: [0, 0], bumper: [0, 0, 0], charge: [0, 0, 0], drops: 0 };
  private left = 0;

  constructor(
    level: Level = 'normal',
    private readonly random: () => number = Math.random,
    from?: Progress,
  ) {
    this.level = level;
    this.gravity = LEVEL_INFO[level].gravity;
    this.prize = LEVEL_INFO[level].prize;
    if (from) {
      this.score = from.score;
      this.ball = from.ball;
    }
    if (this.ball > BALLS) this.phase = 'over';
    else this.serve();
  }

  /** A ball is on the plunger, waiting for the player. */
  get waiting(): boolean {
    return this.phase === 'playing' && this.balls.some((b) => b.where === 'lane' && b.hold <= 0);
  }

  get bonus(): number {
    return this.made * POINTS.bonus * this.multiplier * this.prize;
  }

  press(side: 0 | 1, on: boolean) {
    const f = this.flippers[side];
    if (on && !f.on && this.phase === 'playing') {
      // Raising a flipper moves the lit lanes along, so a good player can steer them.
      const [a, b, c] = this.lanes as [boolean, boolean, boolean];
      this.lanes = side === 0 ? [b, c, a] : [c, a, b];
    }
    f.on = on;
  }

  /** Pulls the plunger back, or lets it go. */
  plunge(on: boolean) {
    if (on) {
      this.pulling = this.waiting;
      return;
    }
    if (!this.pulling) return;
    this.pulling = false;
    const ball = this.balls.find((b) => b.where === 'lane' && b.hold <= 0);
    // A tap is a soft launch; all the way back sends the ball right round the arch.
    if (ball) this.launch(ball, this.pull);
    this.pull = 0;
  }

  /** After `drained`: puts the next ball on the plunger. */
  nextBall() {
    if (this.phase !== 'drained') return;
    this.phase = 'playing';
    this.serve();
  }

  step(dt: number) {
    if (this.phase !== 'playing') {
      // The flippers still answer, so the table never feels frozen.
      for (const f of this.flippers) turn(f, dt);
      return;
    }
    this.left += dt;
    while (this.left >= STEP && this.isPlaying()) {
      this.left -= STEP;
      this.tick(STEP);
    }
  }

  private isPlaying() {
    return this.phase === 'playing';
  }

  private serve() {
    this.made = 0;
    this.multiplier = 1;
    this.lanes = [false, false, false];
    this.multiball = false;
    this.saver = 0;
    this.saverReady = LEVEL_INFO[this.level].saver;
    this.pull = 0;
    this.pulling = false;
    this.balls = [this.newBall(0)];
  }

  private newBall(hold: number): Ball {
    const { x, y } = PLUNGER;
    return {
      id: this.ids++,
      x,
      y,
      vx: 0,
      vy: 0,
      where: 'lane',
      hold,
      free: 0,
      lane: -1,
      still: { x, y, t: 0 },
    };
  }

  private launch(ball: Ball, power: number) {
    ball.where = 'play';
    // Steeper tables need a stronger spring to reach the same places.
    ball.vy = -(1160 + 860 * power) * Math.sqrt(this.gravity / LEVEL_INFO.normal.gravity);
    ball.vx = 0;
    ball.still = { x: ball.x, y: ball.y, t: 0 };
    this.events.push({ t: 'launch' });
  }

  private tick(dt: number) {
    if (this.pulling) this.pull = Math.min(1, this.pull + dt / 1.1);
    for (const f of this.flippers) turn(f, dt);
    this.cool(dt);
    if (this.spinSpeed > 0.4) {
      const before = Math.floor(this.spin);
      this.spin += this.spinSpeed * dt;
      this.spinSpeed *= Math.exp(-1.7 * dt);
      for (let n = Math.floor(this.spin) - before; n > 0; n--) {
        this.add(POINTS.spin);
        this.events.push({ t: 'spin' });
      }
    } else this.spinSpeed = 0;

    for (const b of this.balls) {
      if (b.hold > 0) {
        b.hold -= dt;
        if (b.hold > 0) continue;
        if (b.where === 'eye') this.release(b);
        else if (b.where === 'lane') this.launch(b, 0.55 + this.random() * 0.35);
      }
      if (b.where === 'play') this.move(b, dt);
    }
    if (this.balls.length > 1) this.knock();
    this.collectDrained();
    if (this.saver > 0 && this.balls.some((b) => b.where === 'play')) this.saver -= dt;
  }

  private cool(dt: number) {
    const r = this.rest;
    for (const list of [r.sling, r.bumper, r.charge])
      for (let i = 0; i < list.length; i++) if (list[i]! > 0) list[i]! -= dt;
    if (r.drops > 0) {
      r.drops -= dt;
      if (r.drops <= 0) this.drops = DROPS.map(() => true);
    }
  }

  private move(b: Ball, dt: number) {
    if (b.free > 0) b.free -= dt;
    b.vy += this.gravity * dt;
    const speed = Math.hypot(b.vx, b.vy);
    if (speed > MAX_SPEED) {
      b.vx *= MAX_SPEED / speed;
      b.vy *= MAX_SPEED / speed;
    }
    const y0 = b.y;
    b.x += b.vx * dt;
    b.y += b.vy * dt;

    this.walls(b);
    this.kickers(b);
    this.targets(b);
    for (const side of [0, 1] as const) this.flip(b, side);
    this.sensors(b, y0);

    // A weak launch rolls back onto the plunger.
    if (b.x > LANE_X && b.y >= PLUNGER.y && b.vy >= 0) {
      b.x = PLUNGER.x;
      b.y = PLUNGER.y;
      b.vx = 0;
      b.vy = 0;
      b.where = 'lane';
      // During multiball, or when it was given back, the table launches it again by itself.
      b.hold = this.balls.length > 1 ? 0.5 : 0;
      return;
    }
    this.unstick(b, dt);
  }

  private walls(b: Ball) {
    if (b.y < ARCH.y) {
      const dx = b.x - ARCH.x;
      const dy = b.y - ARCH.y;
      const d = Math.hypot(dx, dy);
      if (d > ARCH.r - BALL_R) bounce(b, -dx / d, -dy / d, d - (ARCH.r - BALL_R), 0.4);
    }
    // The outer walls again as limits, so nothing can ever leave the table.
    if (b.x < LEFT + BALL_R) bounce(b, 1, 0, LEFT + BALL_R - b.x, 0.4);
    if (b.x > RIGHT - BALL_R) bounce(b, -1, 0, b.x - (RIGHT - BALL_R), 0.4);

    for (const s of SEGMENTS) {
      if (b.y < s.top || b.y > s.bottom) continue;
      const hit = touch(b, s.a, s.b, RAIL_R);
      if (hit) bounce(b, hit.nx, hit.ny, hit.depth, 0.42);
    }
    // The gate only stops what comes from above.
    const { a, b: end } = GATE;
    if (b.x > a.x - BALL_R && b.y < a.y + BALL_R) {
      const hit = touch(b, a, end, 0);
      if (hit && hit.ny < 0 && b.vx * hit.nx + b.vy * hit.ny < 0)
        bounce(b, hit.nx, hit.ny, hit.depth, 0.3);
    }
  }

  private kickers(b: Ball) {
    BUMPERS.forEach((p, i) => {
      const dx = b.x - p.x;
      const dy = b.y - p.y;
      const d = Math.hypot(dx, dy) || 1;
      const depth = BUMPER_R + BALL_R - d;
      if (depth <= 0) return;
      bounce(b, dx / d, dy / d, depth, 0.5);
      if (this.rest.bumper[i]! > 0) return;
      this.rest.bumper[i] = 0.08;
      kick(b, dx / d, dy / d, 560 + this.random() * 160);
      this.add(POINTS.bumper * this.charge);
      this.events.push({ t: 'bumper', i });
    });
    SLINGS.forEach((s, i) => {
      for (const [from, to, face] of [
        [s.a, s.b, true],
        [s.b, s.c, false],
        [s.c, s.a, false],
      ] as const) {
        const hit = touch(b, from, to, RAIL_R);
        if (!hit) continue;
        const speed = bounce(b, hit.nx, hit.ny, hit.depth, 0.5);
        // The middle of the long side kicks; its ends are plain posts.
        if (!face || speed < 70 || hit.along < 0.08 || hit.along > 0.92) continue;
        if (this.rest.sling[i]! > 0) continue;
        this.rest.sling[i] = 0.12;
        // Never quite the same twice, or a ball could bounce between the two for ever.
        kick(b, hit.nx, hit.ny, 380 + this.random() * 200);
        b.vy -= (this.random() - 0.35) * 160;
        this.add(POINTS.sling);
        this.events.push({ t: 'sling', i });
      }
    });
  }

  private targets(b: Ball) {
    DROPS.forEach((d, i) => {
      if (!this.drops[i]) return;
      const hit = touch(b, d.a, d.b, RAIL_R);
      if (!hit) return;
      const speed = bounce(b, hit.nx, hit.ny, hit.depth, 0.35);
      if (speed < SOFT) return;
      this.drops[i] = false;
      this.made++;
      this.add(POINTS.drop);
      this.events.push({ t: 'drop', i });
      if (this.drops.some(Boolean)) return;
      this.rest.drops = 1.2;
      if (!this.multiball) this.eyeLit = true;
      this.award('storm', POINTS.storm);
    });
    CHARGES.forEach((c, i) => {
      const hit = touch(b, c.a, c.b, RAIL_R);
      if (!hit) return;
      const speed = bounce(b, hit.nx, hit.ny, hit.depth, 0.55);
      if (speed < SOFT || this.rest.charge[i]! > 0) return;
      this.rest.charge[i] = 0.15;
      this.add(POINTS.charge);
      this.events.push({ t: 'charge', i });
      if (this.charges[i]) return;
      this.charges[i] = true;
      this.made++;
      if (!this.charges.every(Boolean)) return;
      this.charges = CHARGES.map(() => false);
      this.charge = Math.min(MAX_CHARGE, this.charge + 1);
      this.award('charged', POINTS.charged);
    });
  }

  private flip(b: Ball, side: 0 | 1) {
    const f = this.flippers[side];
    const pivot = PIVOTS[side];
    if (Math.abs(b.x - pivot.x) > 110 || Math.abs(b.y - pivot.y) > 110) return;
    const dir = side === 0 ? 1 : -1;
    const tip = {
      x: pivot.x + Math.cos(f.angle) * FLIPPER.length * dir,
      y: pivot.y + Math.sin(f.angle) * FLIPPER.length,
    };
    const hit = touch(b, pivot, tip, FLIPPER.base, FLIPPER.tip);
    if (!hit) return;
    // Speed of the rubber where it meets the ball.
    const w = f.speed * dir;
    const px = b.x - hit.nx * (BALL_R - hit.depth) - pivot.x;
    const py = b.y - hit.ny * (BALL_R - hit.depth) - pivot.y;
    bounce(b, hit.nx, hit.ny, hit.depth, f.speed < 0 ? 0.3 : 0.4, -w * py, w * px);
  }

  private sensors(b: Ball, y0: number) {
    // The saver starts once the ball is out of the plunger lane.
    if (this.saverReady > 0 && b.x < LANE_X - BALL_R) {
      this.saver = this.saverReady;
      this.saverReady = 0;
    }

    const lane = LANES.findIndex((l) => Math.abs(b.x - l.x) < 22 && Math.abs(b.y - l.y) < 9);
    if (lane !== b.lane) {
      b.lane = lane;
      if (lane >= 0) this.lane(lane);
    }

    for (const line of [SPINNER, RIGHT_ORBIT]) {
      if (Math.abs(b.x - line.x) > line.half || (y0 - line.y) * (b.y - line.y) > 0) continue;
      if (b.y === line.y) continue;
      if (line === SPINNER) this.spinSpeed = Math.max(this.spinSpeed, Math.abs(b.vy) / 48);
      if (b.vy < 0) {
        this.made++;
        if (this.multiball) this.award('jackpot', POINTS.jackpot);
        else this.award('orbit', POINTS.orbit);
      }
    }

    const d = Math.hypot(b.x - EYE.x, b.y - EYE.y);
    if (d < EYE.r * 0.75 && b.free <= 0 && Math.hypot(b.vx, b.vy) < 1500) this.capture(b);
  }

  private lane(i: number) {
    this.add(POINTS.lane);
    this.events.push({ t: 'lane', i });
    if (this.lanes[i]) return;
    this.lanes[i] = true;
    this.made++;
    if (!this.lanes.every(Boolean)) return;
    this.lanes = [false, false, false];
    this.multiplier = Math.min(MAX_MULTIPLIER, this.multiplier + 1);
    this.award('sky', POINTS.sky);
  }

  private capture(b: Ball) {
    b.where = 'eye';
    b.x = EYE.x;
    b.y = EYE.y;
    b.vx = 0;
    b.vy = 0;
    b.hold = 1.1;
    if (this.multiball) this.award('jackpot', POINTS.jackpot);
    else if (this.eyeLit) {
      this.eyeLit = false;
      this.multiball = true;
      this.saver = Math.max(this.saver, 10);
      this.balls.push(this.newBall(0.7));
      this.award('multiball', POINTS.eye);
    } else this.award('eye', POINTS.eye);
  }

  private release(b: Ball) {
    b.where = 'play';
    b.free = 0.6;
    // Towards one flipper, then the other.
    b.vx = (this.ejectLeft ? -1 : 1) * (105 + this.random() * 30);
    b.vy = 240;
    this.ejectLeft = !this.ejectLeft;
    b.still = { x: b.x, y: b.y, t: 0 };
  }

  /** Balls bounce off each other during multiball. */
  private knock() {
    for (let i = 0; i < this.balls.length; i++)
      for (let j = i + 1; j < this.balls.length; j++) {
        const p = this.balls[i]!;
        const q = this.balls[j]!;
        if (p.where !== 'play' || q.where !== 'play') continue;
        const dx = q.x - p.x;
        const dy = q.y - p.y;
        const d = Math.hypot(dx, dy) || 1;
        if (d >= BALL_R * 2) continue;
        const nx = dx / d;
        const ny = dy / d;
        const push = (BALL_R * 2 - d) / 2;
        p.x -= nx * push;
        p.y -= ny * push;
        q.x += nx * push;
        q.y += ny * push;
        const closing = (p.vx - q.vx) * nx + (p.vy - q.vy) * ny;
        if (closing <= 0) continue;
        const swap = closing * 0.92;
        p.vx -= swap * nx;
        p.vy -= swap * ny;
        q.vx += swap * nx;
        q.vy += swap * ny;
      }
  }

  private collectDrained() {
    const lost = this.balls.filter((b) => b.y > DRAIN_Y && b.x < LANE_X);
    if (lost.length === 0) return;
    this.balls = this.balls.filter((b) => !lost.includes(b));
    if (this.saver > 0) {
      for (let i = 0; i < lost.length; i++) this.balls.push(this.newBall(0.7 + i * 0.7));
      this.events.push({ t: 'saved' });
      return;
    }
    if (this.balls.length <= 1) this.multiball = false;
    if (this.balls.length > 0) return;
    const bonus = this.bonus;
    this.score += bonus;
    this.ball++;
    this.phase = this.ball > BALLS ? 'over' : 'drained';
    this.pulling = false;
    this.pull = 0;
    this.events.push({ t: 'drained', bonus });
  }

  /** A ball that has come to rest somewhere it shouldn't gets a tap. */
  private unstick(b: Ball, dt: number) {
    const s = b.still;
    if (Math.hypot(b.x - s.x, b.y - s.y) > 8) {
      b.still = { x: b.x, y: b.y, t: 0 };
      return;
    }
    // Holding the ball on a raised flipper is good play.
    if (b.y > 780 && this.flippers.some((f) => f.on)) return;
    s.t += dt;
    if (s.t < 2) return;
    s.t = 0;
    b.vx += (this.random() - 0.5) * 500;
    b.vy -= 200 + this.random() * 250;
  }

  private add(points: number) {
    this.score += points * this.prize;
  }

  private award(name: Extract<PinballEvent, { t: 'award' }>['name'], points: number) {
    this.add(points);
    this.events.push({ t: 'award', name, points: points * this.prize });
  }
}

function resting(): Flipper {
  return { angle: FLIPPER.rest, speed: 0, on: false };
}

function turn(f: Flipper, dt: number) {
  const goal = f.on ? -FLIPPER.up : FLIPPER.rest;
  const by = (f.on ? -FLIPPER.rise : FLIPPER.fall) * dt;
  if (Math.abs(goal - f.angle) <= Math.abs(by)) {
    f.angle = goal;
    f.speed = 0;
  } else {
    f.angle += by;
    f.speed = by / dt;
  }
}

interface Segment {
  a: Point;
  b: Point;
  top: number;
  bottom: number;
}

/** Every plain wall as single segments, with the range of heights at which each matters. */
const SEGMENTS: Segment[] = [
  ...RAILS.flatMap((rail) => rail.slice(1).map((b, i) => ({ a: rail[i]!, b }))),
  ...LANE_WALLS.map((w) => ({ a: { x: w.x, y: w.y0 }, b: { x: w.x, y: w.y1 } })),
].map(({ a, b }) => ({
  a,
  b,
  top: Math.min(a.y, b.y) - BALL_R - RAIL_R,
  bottom: Math.max(a.y, b.y) + BALL_R + RAIL_R,
}));

interface Touch {
  nx: number;
  ny: number;
  depth: number;
  /** 0 at `a`, 1 at `b`. */
  along: number;
}

/** Whether the ball overlaps a line from `a` to `b` that is `ra` thick at one end, `rb` at the other. */
function touch(ball: Point, a: Point, b: Point, ra: number, rb = ra): Touch | null {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const t = ((ball.x - a.x) * dx + (ball.y - a.y) * dy) / (dx * dx + dy * dy);
  const along = t < 0 ? 0 : t > 1 ? 1 : t;
  const nx = ball.x - (a.x + dx * along);
  const ny = ball.y - (a.y + dy * along);
  const reach = BALL_R + ra + (rb - ra) * along;
  const d2 = nx * nx + ny * ny;
  if (d2 >= reach * reach) return null;
  const d = Math.sqrt(d2) || 1e-6;
  return { nx: nx / d, ny: ny / d, depth: reach - d, along };
}

/** Pushes the ball out along a normal and reflects it. Returns how hard it hit. */
function bounce(
  b: Ball,
  nx: number,
  ny: number,
  depth: number,
  restitution: number,
  surfaceX = 0,
  surfaceY = 0,
): number {
  b.x += nx * depth;
  b.y += ny * depth;
  const rx = b.vx - surfaceX;
  const ry = b.vy - surfaceY;
  const vn = rx * nx + ry * ny;
  if (vn >= 0) return 0;
  const change = -vn * (1 + (vn < -SOFT ? restitution : 0));
  b.vx += nx * change;
  b.vy += ny * change;
  // Rubbing along the surface slows it a little.
  const tx = -ny;
  const ty = nx;
  const vt = rx * tx + ry * ty;
  const drag = Math.min(Math.abs(vt), change * FRICTION) * Math.sign(vt);
  b.vx -= tx * drag;
  b.vy -= ty * drag;
  return -vn;
}

/** Makes sure the ball leaves along a normal at `speed` or more. */
function kick(b: Ball, nx: number, ny: number, speed: number) {
  const vn = b.vx * nx + b.vy * ny;
  if (vn >= speed) return;
  b.vx += nx * (speed - vn);
  b.vy += ny * (speed - vn);
}
