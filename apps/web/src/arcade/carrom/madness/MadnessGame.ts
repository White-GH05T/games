import { MAX_SHOT_SPEED, STEP } from '../physics';
import {
  colorOf,
  DiscArt,
  drawFlag,
  drawHole,
  drawLid,
  drawStone,
  drawTask,
  paintBoard,
  type BoardArt,
} from './art';
import { FRAME, outline, POCKET_R, type Point, type SeatLine } from './board';
import { Planner, pickCorner, pickPower } from './planner';
import { POWERS, type PowerId, type TaskKind } from './powers';
import {
  STRIKER,
  type Madness,
  type Effect,
  type MadDisc,
  type MadPhase,
  type MadPlayer,
  type MadShot,
  type MadState,
} from './sim';

const MAX_PULL = 230;
const FALL_TIME = 0.8;
const FLY_TIME = 0.65;
const TURN_TIME = 0.85;
/** How much quicker computers play when hurried. */
const HURRY = 2.6;

export interface MadHud {
  phase: MadPhase;
  players: (MadPlayer & { left: number; lives: number })[];
  turn: number;
  /** Somebody at this device has to do something. */
  mine: boolean;
  /** The shooter can move the striker and shoot. */
  canShoot: boolean;
  message: string;
  messageId: number;
  /** The latest power, to be announced. */
  news: { id: number; power: PowerId; by: string | null; on: string | null } | null;
  offer: PowerId[];
  tasks: { kind: TaskKind; color: number }[];
  effects: { power: PowerId; left: number; shots: boolean }[];
  winner: number | null;
  /** The striker's place on the line, and how far it can go. */
  place: number;
  half: number;
  blocked: boolean;
}

interface Fall {
  disc: MadDisc;
  pocket: Point;
  x: number;
  y: number;
  vx: number;
  vy: number;
  t: number;
  /** The corner is covered: the coin stays on the plate. */
  lid: boolean;
}

/** A coin on its way back to the centre, or being pulled into a pocket. */
interface Flight {
  disc: MadDisc;
  from: Point;
  to: Point;
  t: number;
  pocket: boolean;
}

type Drag =
  | { mode: 'pick'; start: Point; offset: number }
  | { mode: 'move'; offset: number }
  | { mode: 'aim'; start: Point };

type Bot =
  | { stage: 'wait'; t: number }
  | { stage: 'think'; planner: Planner }
  | { stage: 'slide'; t: number; from: number; shot: MadShot }
  | { stage: 'aim'; t: number; shot: MadShot };

const ease = (t: number) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);
const mix = (a: number, b: number, t: number) => a + (b - a) * t;

/** Draws Madness Carrom, takes the players' input and plays the computers' turns. */
export class MadnessGame {
  private game: Madness;
  private art: BoardArt;
  private readonly discArt = new DiscArt();
  private readonly ctx: CanvasRenderingContext2D;
  private readonly observer: ResizeObserver;
  private raf = 0;
  private last = 0;
  private clock = 0;
  private acc = 0;
  private prev: Point[] = [];
  private falls: Fall[] = [];
  private flights: Flight[] = [];
  private aim: { angle: number; power: number } | null = null;
  private drag: Drag | null = null;
  private bot: Bot = { stage: 'wait', t: 0 };
  /** The corner under the keyboard's or the mouse's pointer while choosing one. */
  private corner = 0;
  private message = '';
  private messageId = 0;
  private news: MadHud['news'] = null;
  private fast = false;
  private idle = true;

  // The view: the board is turned so that the shooter sits at the bottom.
  private angle = 0;
  private turning: { from: number; by: number; t: number } | null = null;
  private w = 1;
  private h = 1;
  private scale = 1;
  private restScale = 1;
  private cx = 0;
  private cy = 0;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly onHud: (hud: MadHud) => void,
    /** Called with every new position worth keeping, and with null and the winner at the end. */
    private readonly onSave: (state: MadState | null, winner: MadPlayer | null) => void,
    game: Madness,
    private readonly random: () => number = Math.random,
  ) {
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D is not available');
    this.ctx = ctx;
    this.game = game;
    this.art = this.paint();
    canvas.addEventListener('pointerdown', this.onDown);
    canvas.addEventListener('pointermove', this.onMove);
    canvas.addEventListener('pointerup', this.onUp);
    canvas.addEventListener('pointercancel', this.onCancel);
    canvas.addEventListener('keydown', this.onKey);
    this.observer = new ResizeObserver(() => this.resize());
    this.observer.observe(canvas);
    this.open();
    this.raf = requestAnimationFrame(this.frame);
  }

  dispose() {
    cancelAnimationFrame(this.raf);
    this.observer.disconnect();
    this.canvas.removeEventListener('pointerdown', this.onDown);
    this.canvas.removeEventListener('pointermove', this.onMove);
    this.canvas.removeEventListener('pointerup', this.onUp);
    this.canvas.removeEventListener('pointercancel', this.onCancel);
    this.canvas.removeEventListener('keydown', this.onKey);
  }

  /** Puts another game on the table. An `idle` one is only there to be looked at. */
  play(game: Madness, idle = false) {
    this.idle = idle;
    this.game = game;
    this.art = this.paint();
    this.open();
  }

  /** Hurries the computers along. */
  setFast(fast: boolean) {
    this.fast = fast;
  }

  private paint() {
    return paintBoard(
      this.game.board,
      this.game.players.map((p) => p.color),
    );
  }

  private open() {
    this.falls = [];
    this.flights = [];
    this.aim = null;
    this.drag = null;
    this.turning = null;
    this.news = null;
    this.acc = 0;
    this.bot = { stage: 'wait', t: 0 };
    const first = this.game.players.findIndex((p) => !p.computer);
    const { turn, players } = this.game;
    this.angle = this.angleFor(players[turn]!.computer ? Math.max(0, first) : turn);
    this.resize();
    this.say(
      `${players[turn]!.name} ${this.game.turns === 0 ? 'starts' : 'goes on'}. First to clear their colour wins!`,
    );
    if (!this.idle) this.onSave(this.game.save(), null);
    this.emit();
  }

  // ── What the screen shows ──────────────────────────────────────────────────

  private say(message: string) {
    this.message = message;
    this.messageId++;
  }

  private get human() {
    return !this.game.players[this.game.turn]!.computer;
  }

  /** Nothing is flying around and the board has stopped turning. */
  private get calm() {
    return this.falls.length === 0 && this.flights.length === 0 && !this.turning;
  }

  private get canShoot() {
    return !this.idle && this.game.phase === 'aim' && this.human && this.calm;
  }

  private emit() {
    const g = this.game;
    this.onHud({
      phase: g.phase,
      players: g.players.map((p, i) => ({ ...p, left: g.left(i), lives: g.lives[i]! })),
      turn: g.turn,
      mine: this.human && this.calm,
      canShoot: this.canShoot,
      message: this.message,
      messageId: this.messageId,
      news: this.news,
      offer: this.human && this.calm ? g.offer : [],
      tasks: g.tasks.map((t) => ({
        kind: t.kind,
        color: g.players[g.discs[t.coin]!.owner]!.color,
      })),
      effects: g.effects
        .filter((e) => e.seat === null || e.seat === g.turn)
        .map((e) => ({ power: e.power, left: e.left, shots: POWERS[e.power].on === 'self' })),
      winner: g.winner,
      place: g.lineAt,
      half: g.board.seats[g.turn]!.half,
      blocked: g.phase === 'aim' && g.blockedAt(g.lineAt),
    });
  }

  // ── Playing ────────────────────────────────────────────────────────────────

  /** Moves the shooter's striker along the line. */
  slideTo(place: number) {
    if (!this.canShoot) return;
    this.game.place(place);
    this.emit();
  }

  /** Takes a power from the cards. */
  choose(i: number) {
    if (this.game.phase !== 'choose' || !this.human || !this.calm) return;
    const { turn } = this.game;
    this.game.choose(i);
    this.after(turn);
  }

  private shoot(shot: MadShot) {
    this.snapshot();
    this.aim = null;
    if (!this.game.shoot(shot)) {
      // Something lies there: shoot from the nearest free place instead.
      if (this.human) return;
      this.game.shoot({ ...shot, s: this.game.lineAt });
    }
    this.acc = 0;
    this.emit();
  }

  private cover(pocket: number) {
    const { turn } = this.game;
    if (this.game.cover(pocket)) this.after(turn);
  }

  /** Shows what a shot or a choice has led to. */
  private after(was: number) {
    const g = this.game;
    const name = (seat: number | null) => (seat === null ? null : g.players[seat]!.name);
    const said: string[] = [];
    for (const e of g.events) {
      if (e.t === 'say') said.push(e.text);
      else if (e.t === 'power') {
        this.news = {
          id: (this.news?.id ?? 0) + 1,
          power: e.power,
          by: name(e.by),
          on: name(e.on),
        };
        said.push(
          e.by === null
            ? `Surprise: ${POWERS[e.power].name}!`
            : `${name(e.by)} plays ${POWERS[e.power].name}.`,
        );
      } else if (e.t === 'back')
        for (const id of e.coins) {
          const disc = g.discs[id]!;
          this.flights.push({
            disc,
            from: this.dropped.get(id) ?? this.nearestPocket(disc),
            to: { x: disc.x, y: disc.y },
            t: 0,
            pocket: false,
          });
        }
      else {
        const disc = g.discs[e.coin]!;
        const to = g.board.pockets[e.pocket]!;
        this.dropped.set(e.coin, to);
        this.flights.push({ disc, from: { x: disc.x, y: disc.y }, to, t: 0, pocket: true });
      }
    }
    g.events = [];
    const now = g.players[g.turn]!;
    if (g.phase === 'over') {
      this.say(`${g.players[g.winner!]!.name} cleared the board and wins!`);
      this.onSave(null, g.players[g.winner!]!);
    } else {
      if (g.phase === 'corner' && this.human) {
        said.push('Tap the corner you want to cover.');
        this.corner = g.board.pockets.findIndex((_, i) => !g.covered.includes(i));
      } else if (g.phase === 'aim') {
        if (g.turn !== was) said.push(`${now.name}’s turn.`);
        else if (said.length === 0) said.push(`${now.name} shoots again.`);
      }
      this.onSave(g.save(), null);
      if (said.length > 0) this.say(said.join(' '));
      if (!now.computer) this.turnTo(g.turn);
    }
    this.bot = { stage: 'wait', t: 0 };
    this.emit();
  }

  /** Where each pocketed coin went in. */
  private readonly dropped = new Map<number, Point>();

  private nearestPocket(p: Point): Point {
    const far = (q: Point) => Math.hypot(q.x - p.x, q.y - p.y);
    return this.game.board.pockets.reduce((a, b) => (far(b) < far(a) ? b : a));
  }

  /** A computer player's turn, a little per frame. */
  private playBot(dt: number) {
    const g = this.game;
    if (this.idle || this.human || !this.calm) return;
    if (g.phase === 'moving' || g.phase === 'over') return;
    const { bot } = this;
    if (bot.stage === 'wait') {
      bot.t += dt;
      if (bot.t < (g.phase === 'aim' ? 0.35 : 1.1)) return;
      if (g.phase === 'choose') {
        const { turn } = g;
        g.choose(pickPower(g, this.random));
        this.after(turn);
      } else if (g.phase === 'corner') this.cover(pickCorner(g, this.random));
      else this.bot = { stage: 'think', planner: new Planner(g, this.random) };
    } else if (bot.stage === 'think') {
      if (bot.planner.think(7))
        this.bot = { stage: 'slide', t: 0, from: g.lineAt, shot: bot.planner.shot };
    } else if (bot.stage === 'slide') {
      bot.t += dt;
      const t = Math.min(1, bot.t / 0.4);
      g.place(mix(bot.from, bot.shot.s, ease(t)));
      if (t === 1) this.bot = { stage: 'aim', t: 0, shot: bot.shot };
    } else {
      bot.t += dt;
      const { shot } = bot;
      this.aim = {
        angle: shot.angle,
        power: (shot.speed / MAX_SHOT_SPEED) * Math.min(1, bot.t * 3),
      };
      if (bot.t < 0.5) return;
      this.bot = { stage: 'wait', t: 0 };
      this.shoot(shot);
    }
  }

  // ── Input ──────────────────────────────────────────────────────────────────

  private get seat(): SeatLine {
    return this.game.board.seats[this.game.turn]!;
  }

  private toBoard(e: PointerEvent): Point {
    const rect = this.canvas.getBoundingClientRect();
    const x = (e.clientX - rect.left - this.cx) / this.scale;
    const y = (e.clientY - rect.top - this.cy) / this.scale;
    const c = Math.cos(-this.angle);
    const s = Math.sin(-this.angle);
    return { x: x * c - y * s, y: x * s + y * c };
  }

  /** A point as the shooter sees it: how far right, and how far towards them. */
  private local(p: Point): Point {
    const { out, right } = this.seat;
    return { x: p.x * right.x + p.y * right.y, y: p.x * out.x + p.y * out.y };
  }

  /** Board units covering at least `px` CSS pixels, so touch targets suit a fingertip. */
  private reach(units: number, px: number) {
    return Math.max(units, px / this.scale);
  }

  private readonly onDown = (e: PointerEvent) => {
    this.canvas.focus();
    const at = this.toBoard(e);
    if (this.game.phase === 'corner' && this.human && this.calm) {
      const i = this.cornerAt(at);
      if (i !== null) this.cover(i);
      return;
    }
    if (!this.canShoot) return;
    this.canvas.setPointerCapture(e.pointerId);
    const p = this.local(at);
    const s = { x: this.game.lineAt, y: this.seat.far };
    if (Math.hypot(p.x - s.x, p.y - s.y) < this.reach(this.game.striker.r * 1.6, 30)) {
      // Wait to see which way the finger goes: sideways slides, back aims.
      this.drag = { mode: 'pick', start: p, offset: s.x - p.x };
    } else if (Math.abs(p.y - s.y) < this.reach(36, 26) && Math.abs(p.x) < this.seat.half + 40) {
      this.drag = { mode: 'move', offset: 0 };
      this.slideTo(p.x);
    } else this.drag = { mode: 'aim', start: p };
  };

  private cornerAt(p: Point): number | null {
    const { pockets } = this.game.board;
    const i = pockets.indexOf(this.nearestPocket(p));
    const near = Math.hypot(pockets[i]!.x - p.x, pockets[i]!.y - p.y) < this.reach(90, 44);
    return near && !this.game.covered.includes(i) ? i : null;
  }

  private readonly onMove = (e: PointerEvent) => {
    if (this.game.phase === 'corner' && this.human) {
      this.corner = this.cornerAt(this.toBoard(e)) ?? this.corner;
      return;
    }
    if (!this.drag || !this.canShoot) return;
    const p = this.local(this.toBoard(e));
    const s = { x: this.game.lineAt, y: this.seat.far };
    if (this.drag.mode === 'pick') {
      const dx = p.x - this.drag.start.x;
      const dy = p.y - this.drag.start.y;
      if (Math.hypot(dx, dy) * this.scale < 8) return;
      this.drag =
        Math.abs(dx) > Math.abs(dy)
          ? { mode: 'move', offset: this.drag.offset }
          : { mode: 'aim', start: s };
    }
    if (this.drag.mode === 'move') {
      // Pulling well behind the line turns the slide into an aim, in one gesture.
      if (p.y - s.y <= this.reach(55, 45)) {
        this.slideTo(p.x + this.drag.offset);
        return;
      }
      this.drag = { mode: 'aim', start: s };
    }
    this.pull(this.drag.start.x - p.x, this.drag.start.y - p.y);
  };

  /** Aims along a pull, `x` to the shooter's right and `y` towards them. */
  private pull(x: number, y: number) {
    const len = Math.hypot(x, y);
    if (len < 6) {
      this.aim = null;
      return;
    }
    const side = this.game.feels('mirror') ? -x : x;
    const { out, right } = this.seat;
    this.aim = {
      angle: Math.atan2(right.y * side + out.y * y, right.x * side + out.x * y),
      power: Math.min(1, len / MAX_PULL),
    };
  }

  private readonly onUp = () => {
    const { drag, aim } = this;
    this.drag = null;
    if (drag?.mode !== 'aim' || !aim || !this.canShoot) return;
    this.release();
  };

  private release() {
    const { aim } = this;
    this.aim = null;
    if (!aim || aim.power < 0.06) return;
    if (this.game.blockedAt(this.game.lineAt)) {
      this.say('Something is in the way of the striker. Move it first.');
      this.emit();
      return;
    }
    this.shoot({
      s: this.game.lineAt,
      angle: aim.angle,
      speed: Math.max(0.08, aim.power) * MAX_SHOT_SPEED,
    });
  }

  private readonly onCancel = () => {
    this.drag = null;
    this.aim = null;
  };

  private readonly onKey = (e: KeyboardEvent) => {
    const by = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0;
    if (this.game.phase === 'corner' && this.human && this.calm) {
      const n = this.game.board.pockets.length;
      if (by !== 0)
        do this.corner = (this.corner + by + n) % n;
        while (this.game.covered.includes(this.corner));
      else if (e.key === 'Enter' || e.key === ' ') this.cover(this.corner);
      else return;
      e.preventDefault();
      return;
    }
    if (by === 0 || !this.canShoot) return;
    e.preventDefault();
    this.slideTo(this.game.lineAt + by * (e.shiftKey ? 20 : 5));
  };

  // ── The view ───────────────────────────────────────────────────────────────

  private angleFor(seat: number) {
    const { out } = this.game.board.seats[seat]!;
    return Math.PI / 2 - Math.atan2(out.y, out.x);
  }

  /** Turns the board so that `seat` is at the bottom. */
  private turnTo(seat: number) {
    let by = (this.angleFor(seat) - this.angle) % (Math.PI * 2);
    if (by > Math.PI) by -= Math.PI * 2;
    if (by < -Math.PI) by += Math.PI * 2;
    if (Math.abs(by) < 0.01) return;
    this.turning = { from: this.angle, by, t: 0 };
  }

  private resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.w = this.canvas.clientWidth;
    this.h = this.canvas.clientHeight;
    this.canvas.width = Math.max(1, Math.round(this.w * dpr));
    this.canvas.height = Math.max(1, Math.round(this.h * dpr));
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.aimView();
    this.discArt.resize(this.restScale * dpr);
  }

  /**
   * Fits the board into the canvas. At rest it fills it; while it turns, the view draws back
   * just enough for the corners to pass, and comes in again.
   */
  private aimView() {
    const rim = outline(this.game.board, FRAME, 46);
    const seat = this.game.board.seats[0]!;
    const a = Math.PI / 2 - Math.atan2(seat.out.y, seat.out.x);
    const c = Math.cos(a);
    const s = Math.sin(a);
    const xs = rim.map((p) => p.x * c - p.y * s);
    const ys = rim.map((p) => p.x * s + p.y * c);
    const [x0, x1] = [Math.min(...xs), Math.max(...xs)];
    const [y0, y1] = [Math.min(...ys), Math.max(...ys)];
    const pad = 12;
    const rest = Math.min(this.w / (x1 - x0 + pad), this.h / (y1 - y0 + pad));
    const reach = Math.max(...rim.map((p) => Math.hypot(p.x, p.y)));
    const round = Math.min(this.w, this.h) / (reach * 2 + pad);
    const back = this.turning ? Math.sin(Math.PI * ease(this.turning.t)) : 0;
    this.restScale = Math.max(0.05, rest);
    this.scale = Math.max(0.05, mix(rest, Math.min(rest, round), back));
    this.cx = this.w / 2 - ((x0 + x1) / 2) * rest * (1 - back);
    this.cy = this.h / 2 - ((y0 + y1) / 2) * rest * (1 - back);
  }

  /** Where a point of the board is drawn, before scaling. */
  private seen(p: Point): Point {
    const c = Math.cos(this.angle);
    const s = Math.sin(this.angle);
    return { x: p.x * c - p.y * s, y: p.x * s + p.y * c };
  }

  private readonly frame = (now: number) => {
    this.raf = requestAnimationFrame(this.frame);
    const real = this.last ? Math.min(0.05, (now - this.last) / 1000) : 0;
    this.last = now;
    this.clock += real;
    const dt = this.fast && !this.human ? real * HURRY : real;

    if (this.turning) {
      this.turning.t = Math.min(1, this.turning.t + real / TURN_TIME);
      const { from, by, t } = this.turning;
      this.angle = from + by * ease(t);
      this.aimView();
      if (t === 1) {
        this.turning = null;
        this.aimView();
        this.emit();
      }
    }
    if (this.game.phase === 'moving') {
      this.acc += dt;
      while (this.acc >= STEP) {
        this.acc -= STEP;
        this.snapshot();
        for (const drop of this.game.step()) this.startFall(drop.disc, drop.pocket);
      }
    }
    this.updateFalls(dt);
    // The shot ends only once everything has stopped and every pocketed coin has dropped.
    if (this.game.phase === 'moving' && this.game.still && this.falls.length === 0) {
      const was = this.game.turn;
      this.game.finish();
      this.after(was);
    }
    this.playBot(dt);
    this.draw();
  };

  private snapshot() {
    this.prev = this.game.discs.map((d) => ({ x: d.x, y: d.y }));
  }

  private startFall(disc: MadDisc, pocket: number) {
    const p = this.game.world.pockets[pocket]!;
    this.dropped.set(disc.id, p);
    // Keep the speed it arrived with (capped) so it carries on over the lip before dropping.
    const speed = Math.hypot(disc.vx, disc.vy);
    const k = speed > 520 ? 520 / speed : 1;
    this.falls.push({
      disc,
      pocket: p,
      x: disc.x,
      y: disc.y,
      vx: disc.vx * k,
      vy: disc.vy * k,
      t: 0,
      lid: this.game.covered.includes(pocket) && disc.owner !== STRIKER,
    });
    disc.vx = 0;
    disc.vy = 0;
  }

  private updateFalls(dt: number) {
    const calm = this.calm;
    for (const f of this.falls) {
      f.t += dt;
      f.vx += (f.pocket.x - f.x) * 160 * dt;
      f.vy += (f.pocket.y - f.y) * 160 * dt;
      const damp = Math.exp(-8 * dt);
      f.vx *= damp;
      f.vy *= damp;
      f.x += f.vx * dt;
      f.y += f.vy * dt;
      const dx = f.x - f.pocket.x;
      const dy = f.y - f.pocket.y;
      const dist = Math.hypot(dx, dy);
      const room = POCKET_R - f.disc.r * 0.35;
      if (dist > room) {
        f.x = f.pocket.x + (dx / dist) * room;
        f.y = f.pocket.y + (dy / dist) * room;
      }
    }
    this.falls = this.falls.filter((f) => f.t < (f.lid ? FALL_TIME * 0.6 : FALL_TIME));
    for (const f of this.flights) {
      f.t += dt;
      if (f.t < FLY_TIME || !f.pocket) continue;
      this.falls.push({ disc: f.disc, pocket: f.to, ...f.to, vx: 0, vy: 0, t: 0, lid: false });
    }
    this.flights = this.flights.filter((f) => f.t < FLY_TIME);
    if (!calm && this.calm && this.game.phase !== 'moving') this.emit();
  }

  // ── Drawing ────────────────────────────────────────────────────────────────

  private draw() {
    const { ctx, game: g } = this;
    ctx.clearRect(0, 0, this.w, this.h);
    ctx.save();
    ctx.translate(this.cx, this.cy);
    ctx.scale(this.scale, this.scale);
    ctx.save();
    ctx.rotate(this.angle);
    const { canvas, span } = this.art;
    ctx.drawImage(canvas, -span / 2, -span / 2, span, span);
    this.drawSide();
    this.drawWeather();
    ctx.restore();

    const pulse = 0.5 + Math.sin(this.clock * 3.4) * 0.5;
    const of = (power: PowerId): Effect[] => g.effects.filter((e) => e.power === power);
    for (const e of of('trap'))
      for (const p of e.spots!)
        drawHole(ctx, this.seen(p), `rgba(214,120,255,${0.6 + pulse * 0.4})`);
    if (g.feels('magnet')) this.drawPulls(pulse);
    this.drawFalls(false);
    for (const e of of('stones'))
      e.spots!.forEach((p, i) => drawStone(ctx, this.seen(p), i * 2.1 + p.x * 0.01));
    this.drawDiscs(pulse);
    for (const e of of('lid')) drawLid(ctx, this.seen(g.board.pockets[e.pocket!]!));
    this.drawFalls(true);
    this.drawTasks(pulse);
    if (g.phase === 'corner' && this.human && this.calm) this.drawCorners(pulse);
    this.drawFlights();
    this.drawAim();
    ctx.restore();
  }

  /** The shooter's side of the frame lights up. */
  private drawSide() {
    const { ctx, game: g } = this;
    if (g.phase === 'over') return;
    const { out, right, far, half } = this.seat;
    const at = far + 88 + FRAME * 0.5;
    ctx.strokeStyle = colorOf(g.players[g.turn]!.color).accent;
    ctx.lineCap = 'round';
    for (const [width, alpha] of [
      [34, 0.16],
      [24, 0.24],
      [12, 1],
    ] as const) {
      ctx.globalAlpha = alpha;
      ctx.lineWidth = width;
      ctx.beginPath();
      ctx.moveTo(out.x * at - right.x * (half + 26), out.y * at - right.y * (half + 26));
      ctx.lineTo(out.x * at + right.x * (half + 26), out.y * at + right.y * (half + 26));
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    ctx.lineCap = 'butt';
  }

  /** Ice and wind. */
  private drawWeather() {
    const { ctx, game: g } = this;
    const ice = g.feels('ice') !== undefined;
    const wind = g.feels('wind')?.angle;
    if (!ice && wind === undefined) return;
    ctx.save();
    ctx.beginPath();
    for (const p of outline(g.board, 0, 4)) ctx.lineTo(p.x, p.y);
    ctx.clip();
    if (ice) {
      ctx.fillStyle = 'rgba(160,220,255,0.2)';
      ctx.fillRect(-900, -900, 1800, 1800);
      ctx.strokeStyle = 'rgba(230,248,255,0.28)';
      ctx.lineWidth = 2;
      for (let i = 0; i < 14; i++) {
        const x = ((i * 397) % 800) - 400;
        const y = ((i * 271) % 800) - 400;
        ctx.beginPath();
        for (let k = 0; k < 6; k++) {
          const a = (k / 6) * Math.PI * 2 + i;
          ctx.moveTo(x, y);
          ctx.lineTo(x + Math.cos(a) * 22, y + Math.sin(a) * 22);
        }
        ctx.stroke();
      }
    }
    if (wind !== undefined) {
      ctx.rotate(wind);
      ctx.strokeStyle = 'rgba(210,235,255,0.3)';
      ctx.lineWidth = 3;
      ctx.lineCap = 'round';
      for (let i = 0; i < 16; i++) {
        const x = ((i * 233 + this.clock * 330) % 1300) - 650;
        const y = ((i * 149) % 1000) - 500;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.quadraticCurveTo(x + 45, y - 12, x + 95, y);
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  private drawPulls(pulse: number) {
    const { ctx, game: g } = this;
    ctx.strokeStyle = colorOf(g.players[g.turn]!.color).accent;
    ctx.lineWidth = 3;
    for (const p of g.world.pulls.map((q) => this.seen(q)))
      for (let i = 0; i < 3; i++) {
        const u = (i / 3 + this.clock * 0.6) % 1;
        ctx.globalAlpha = u * 0.55 * (0.7 + pulse * 0.3);
        ctx.beginPath();
        ctx.arc(p.x, p.y, 96 - u * 64, 0, Math.PI * 2);
        ctx.stroke();
      }
    ctx.globalAlpha = 1;
  }

  /** What a disc looks like to the player whose turn it is. */
  private look(d: MadDisc): number | 'hidden' {
    if (d.owner < 0) return 0;
    if (this.human && this.game.phase !== 'over' && this.game.feels('dark')) return 'hidden';
    return this.game.players[d.owner]!.color;
  }

  private drawDiscs(pulse: number) {
    const { ctx, game: g } = this;
    const moving = g.phase === 'moving';
    // Between physics steps, draw each disc part-way along its path so motion stays even.
    const a = moving ? Math.min(1, this.acc / STEP) : 1;
    const ghosts = g.effects.flatMap((e) => (e.power === 'ghost' ? e.coins! : []));
    g.discs.forEach((d, i) => {
      if (d.off || (d.owner === STRIKER && g.phase === 'over')) return;
      if (this.flights.some((f) => f.disc === d)) return;
      const from = this.prev[i];
      const at = this.seen(moving && from ? { x: mix(from.x, d.x, a), y: mix(from.y, d.y, a) } : d);
      const ghost = ghosts.includes(d.id);
      if (ghost) ctx.globalAlpha = 0.32 + pulse * 0.16;
      this.discArt.draw(ctx, d.owner, this.look(d), at, d.r, { shadow: !ghost });
      ctx.globalAlpha = 1;
      if (ghost) {
        ctx.strokeStyle = 'rgba(255,255,255,0.8)';
        ctx.lineWidth = 2.2;
        ctx.setLineDash([6, 5]);
        ctx.lineDashOffset = -this.clock * 14;
        ctx.beginPath();
        ctx.arc(at.x, at.y, d.r + 2, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
      }
    });
    if (g.phase !== 'aim' || !this.human) return;
    // A ring under the striker on the shooter's turn; red when it lies on something.
    const s = this.seen(g.striker);
    ctx.strokeStyle = g.blockedAt(g.lineAt)
      ? '#ff5a5a'
      : `rgba(255,236,140,${0.35 + pulse * 0.45})`;
    ctx.lineWidth = 3.4;
    ctx.beginPath();
    ctx.arc(s.x, s.y, g.striker.r + 6, 0, Math.PI * 2);
    ctx.stroke();
  }

  private drawFalls(lid: boolean) {
    const { ctx } = this;
    for (const f of this.falls) {
      if (f.lid !== lid) continue;
      const at = this.seen(f);
      if (lid) {
        this.discArt.draw(ctx, f.disc.owner, this.look(f.disc), at, f.disc.r);
        continue;
      }
      const u = Math.min(1, f.t / FALL_TIME);
      const sink = u * u * (3 - 2 * u);
      const pocket = this.seen(f.pocket);
      ctx.save();
      // Only what is over the hole can disappear into it.
      ctx.beginPath();
      ctx.arc(pocket.x, pocket.y, POCKET_R + f.disc.r * (1 - sink) * 1.2, 0, Math.PI * 2);
      ctx.clip();
      ctx.globalAlpha = u > 0.75 ? 1 - (u - 0.75) / 0.25 : 1;
      ctx.translate(at.x, at.y);
      ctx.scale(1 - sink * 0.45, 1 - sink * 0.45);
      this.discArt.draw(ctx, f.disc.owner, this.look(f.disc), { x: 0, y: 0 }, f.disc.r, {
        shadow: false,
      });
      ctx.fillStyle = `rgba(0,0,0,${Math.min(0.92, sink * 1.1)})`;
      ctx.beginPath();
      ctx.arc(0, 2, f.disc.r + 5, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  private drawFlights() {
    const { ctx } = this;
    for (const f of this.flights) {
      const t = ease(Math.min(1, f.t / FLY_TIME));
      const at = this.seen({ x: mix(f.from.x, f.to.x, t), y: mix(f.from.y, f.to.y, t) });
      const lift = f.pocket ? 0 : Math.sin(Math.PI * t);
      ctx.save();
      ctx.translate(at.x, at.y - lift * 46);
      ctx.scale(1 + lift * 0.4, 1 + lift * 0.4);
      this.discArt.draw(ctx, f.disc.owner, this.look(f.disc), { x: 0, y: 0 }, f.disc.r, {
        shadow: lift < 0.3,
      });
      ctx.restore();
    }
  }

  private drawTasks(pulse: number) {
    const { ctx, game: g } = this;
    if (g.phase === 'moving' || g.phase === 'over') {
      // Keep the board clear while things are moving, but show where the marks are.
      for (const t of g.tasks) {
        const d = g.discs[t.coin]!;
        if (d.off) continue;
        const at = this.seen(d);
        ctx.strokeStyle = 'rgba(255,216,77,0.7)';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(at.x, at.y, d.r + 3, 0, Math.PI * 2);
        ctx.stroke();
      }
      return;
    }
    const flags = new Set(g.tasks.flatMap((t) => (t.pocket === null ? [] : [t.pocket])));
    for (const i of flags) drawFlag(ctx, this.seen(g.board.pockets[i]!), pulse);
    for (const t of g.tasks) {
      const d = g.discs[t.coin]!;
      if (!d.off && !this.flights.some((f) => f.disc === d))
        drawTask(ctx, this.seen(d), t.kind, pulse);
    }
  }

  /** The corners that can be covered. */
  private drawCorners(pulse: number) {
    const { ctx, game: g } = this;
    g.board.pockets.forEach((p, i) => {
      if (g.covered.includes(i)) return;
      const at = this.seen(p);
      ctx.strokeStyle = i === this.corner ? '#ffd84d' : '#ffffff';
      ctx.globalAlpha = i === this.corner ? 1 : 0.35 + pulse * 0.4;
      ctx.lineWidth = i === this.corner ? 7 : 4;
      ctx.beginPath();
      ctx.arc(at.x, at.y, POCKET_R + 12 + pulse * 6, 0, Math.PI * 2);
      ctx.stroke();
    });
    ctx.globalAlpha = 1;
  }

  private drawAim() {
    if (!this.aim || this.game.phase !== 'aim') return;
    const { ctx, game: g } = this;
    const { power } = this.aim;
    const s = this.seen(g.striker);
    const { r } = g.striker;
    if (this.human && g.feels('aim')) this.drawPath();
    else {
      // A trail of shrinking dots, longer for harder shots.
      const angle = this.aim.angle + this.angle;
      const dots = 6 + Math.round(power * 12);
      let dist = r + 14;
      for (let i = 0; i < dots; i++) {
        const size = Math.max(2.4, 7.5 - i * 0.35);
        ctx.fillStyle = `rgba(255,255,255,${0.95 - i * 0.03})`;
        ctx.beginPath();
        ctx.arc(s.x + Math.cos(angle) * dist, s.y + Math.sin(angle) * dist, size, 0, Math.PI * 2);
        ctx.fill();
        dist += size * 2 + 9;
      }
    }
    // Power arc around the striker: green → yellow → red.
    ctx.lineCap = 'round';
    ctx.strokeStyle = 'rgba(0,0,0,0.4)';
    ctx.lineWidth = 8;
    ctx.beginPath();
    ctx.arc(s.x, s.y, r + 12, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = `hsl(${120 - power * 120} 90% 55%)`;
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.arc(s.x, s.y, r + 12, -Math.PI / 2, -Math.PI / 2 + power * Math.PI * 2);
    ctx.stroke();
    ctx.lineCap = 'butt';
  }

  /** Long Aim: the striker's way up to the first coin, and where that coin will go. */
  private drawPath() {
    const { ctx } = this;
    const { points, coin } = this.game.trace(this.aim!.angle);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = 'rgba(255,255,255,0.85)';
    ctx.lineWidth = 4;
    ctx.setLineDash([2, 12]);
    ctx.beginPath();
    for (const p of points.map((q) => this.seen(q))) ctx.lineTo(p.x, p.y);
    ctx.stroke();
    ctx.setLineDash([]);
    const end = this.seen(points.at(-1)!);
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.arc(end.x, end.y, this.game.striker.r, 0, Math.PI * 2);
    ctx.stroke();
    if (coin) {
      const from = this.seen(coin.from);
      const to = this.seen(coin.to);
      ctx.strokeStyle = '#ffd84d';
      ctx.lineWidth = 4.5;
      ctx.beginPath();
      ctx.moveTo(from.x, from.y);
      ctx.lineTo(to.x, to.y);
      ctx.stroke();
    }
    ctx.lineCap = 'butt';
  }
}
