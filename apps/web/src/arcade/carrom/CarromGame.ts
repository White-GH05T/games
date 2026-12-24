import { planShot } from './ai';
import type { Aiming } from './online';
import {
  BASELINE_MAX,
  BASELINE_MIN,
  BASELINE_OFFSET,
  BOARD,
  MAX_SHOT_SPEED,
  POCKETS,
  POCKET_R,
  STEP,
  STRIKER_R,
  baselineY,
  initialDiscs,
  isMoving,
  step,
  strikerBlocked,
  type Disc,
  type DiscKind,
  type Side,
} from './physics';
import { sidePoints, type QueenState } from './rules';
import { applyTable, offCounts, outcome, settle, type OnlineShot, type TableState } from './table';

/**
 * White shoots from the bottom baseline; black from the top. Black is the computer, or a second
 * player on the same device. Online, either colour can be this device's player, who always
 * sees their own line at the bottom.
 */
export const PLAYER: Side = 'white';
export const CPU: Side = 'black';

export type CarromMode = 'cpu' | 'local' | 'online';

const MODE_KEY = 'carrom.mode';

function loadMode(): CarromMode {
  try {
    const mode = localStorage.getItem(MODE_KEY);
    return mode === 'local' || mode === 'online' ? mode : 'cpu';
  } catch {
    return 'cpu';
  }
}

/** Display name of whoever plays `side` at this device. */
function sideName(side: Side, mode: CarromMode): string {
  if (mode === 'local') return side === PLAYER ? 'Player 1' : 'Player 2';
  return side === PLAYER ? 'You' : 'Computer';
}
const FRAME = 58;
const MAX_PULL = 230;

export type CarromPhase = 'aim' | 'moving' | 'cpu' | 'over';

export interface CarromHud {
  phase: CarromPhase;
  mode: CarromMode;
  /** An online game is on the table (as opposed to waiting for a friend). */
  online: boolean;
  /** The colour played at this device; white unless online. */
  mine: Side;
  turn: Side;
  /** Somebody at this device is to shoot. */
  myShot: boolean;
  names: Record<Side, string>;
  off: Record<Side, number>;
  points: Record<Side, number>;
  queen: QueenState;
  message: string;
  /** Bumps whenever `message` changes, so the UI can replay its animation. */
  messageId: number;
  winner: Side | null;
  /** Striker position along the line as this player sees it. */
  strikerX: number;
  blocked: boolean;
}

interface Aim {
  angle: number;
  power: number;
}

/** A disc on its way down a pocket: purely visual, the rules already count it. */
interface Fall {
  disc: Disc;
  pocket: { x: number; y: number };
  x: number;
  y: number;
  vx: number;
  vy: number;
  t: number;
}

const FALL_TIME = 0.8;
/** How often the other player is shown where this one is aiming. */
const AIMING_MS = 110;

export class CarromGame {
  private discs: Disc[] = [];
  private striker!: Disc;
  private queen: QueenState = { status: 'board' };
  private turn: Side = PLAYER;
  private mode: CarromMode = loadMode();
  private phase: CarromPhase = 'aim';
  private winner: Side | null = null;
  private message = '';
  private messageId = 0;
  private shotDropped: Disc[] = [];
  private falls: Fall[] = [];
  /** Positions before the latest physics step, for drawing between steps. */
  private prevX: number[] = [];
  private prevY: number[] = [];
  private offAtShot: Record<Side, number> = { white: 0, black: 0 };
  private aim: Aim | null = null;
  private drag:
    | { mode: 'pick'; startX: number; startY: number; offset: number }
    | { mode: 'move'; offset: number }
    | { mode: 'aim'; startX: number; startY: number }
    | null = null;
  private cpuTimers: number[] = [];
  private raf = 0;
  private last = 0;
  private acc = 0;
  private scale = 1;
  private originX = 0;
  private originY = 0;
  private surface: HTMLCanvasElement | null = null;
  private frameArt: HTMLCanvasElement | null = null;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly resizeObserver: ResizeObserver;
  private readonly random: () => number;

  // Online play.
  onShot: ((shot: OnlineShot) => void) | null = null;
  onAiming: ((aiming: Aiming) => void) | null = null;
  private online = false;
  private mine: Side = PLAYER;
  /** How the shot being played ends, as decided by the shooter's device. */
  private after: TableState | null = null;
  /** Shots that arrived while an earlier one was still being played. */
  private queued: OnlineShot[] = [];
  /** Where the other player's striker is heading. */
  private strikerGoal: number | null = null;
  private aimingSent = '';
  private aimingAt = 0;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly onHud: (hud: CarromHud) => void,
    random: () => number = Math.random,
  ) {
    this.random = random;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D is not available');
    this.ctx = ctx;
    canvas.addEventListener('pointerdown', this.onPointerDown);
    canvas.addEventListener('pointermove', this.onPointerMove);
    canvas.addEventListener('pointerup', this.onPointerUp);
    canvas.addEventListener('pointercancel', this.onPointerCancel);
    canvas.addEventListener('keydown', this.onKeyDown);
    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(canvas);
    this.resize();
    this.newGame();
    this.raf = requestAnimationFrame(this.frame);
  }

  dispose() {
    cancelAnimationFrame(this.raf);
    this.clearCpuTimers();
    this.resizeObserver.disconnect();
    this.canvas.removeEventListener('pointerdown', this.onPointerDown);
    this.canvas.removeEventListener('pointermove', this.onPointerMove);
    this.canvas.removeEventListener('pointerup', this.onPointerUp);
    this.canvas.removeEventListener('pointercancel', this.onPointerCancel);
    this.canvas.removeEventListener('keydown', this.onKeyDown);
  }

  newGame() {
    this.clearCpuTimers();
    this.discs = initialDiscs();
    this.falls = [];
    this.striker = this.discs.find((d) => d.kind === 'striker')!;
    this.queen = { status: 'board' };
    this.winner = null;
    this.aim = null;
    this.drag = null;
    this.after = null;
    this.queued = [];
    this.setMessage(
      this.mode === 'local'
        ? 'Player 1 breaks! Slide the striker along the bottom line, then pull back to shoot.'
        : this.mode === 'online' && !this.online
          ? 'Play a friend on their own phone or computer.'
          : this.humanTurn(PLAYER)
            ? 'Your break! Drag the striker along the baseline, then pull back to shoot.'
            : 'Your friend breaks. Watch their shot!',
    );
    this.beginTurn(PLAYER);
  }

  get currentMode() {
    return this.mode;
  }

  /** Switches between the computer, 2 players on one device and online; starts a new game. */
  setMode(mode: CarromMode) {
    this.mode = mode;
    this.online = false;
    this.mine = PLAYER;
    try {
      localStorage.setItem(MODE_KEY, mode);
    } catch {
      // Storage unavailable: the choice lasts for this visit only.
    }
    this.newGame();
  }

  /** Whether somebody at this device shoots when it is `turn`'s turn. */
  private humanTurn(turn = this.turn) {
    if (this.mode === 'online') return this.online && turn === this.mine;
    return this.mode === 'local' || turn === PLAYER;
  }

  // ── Online ─────────────────────────────────────────────────────────────────

  /** Starts an online game, or picks one up at `state`. */
  startOnline(mine: Side, state?: TableState) {
    this.mode = 'online';
    this.online = true;
    this.mine = mine;
    this.newGame();
    if (state) this.continueFrom(state);
  }

  /** The other player is gone. A finished game stays on screen, so both can see the result. */
  endOnline() {
    if (this.online && this.phase !== 'over') this.clearOnline();
  }

  /** Back to an empty table, waiting for a friend. */
  clearOnline() {
    this.online = false;
    this.mine = PLAYER;
    this.newGame();
  }

  /** Plays the other player's shot. */
  remoteShot(shot: OnlineShot) {
    if (!this.online || this.phase === 'over') return;
    if (this.phase === 'moving') {
      this.queued.push(shot);
      return;
    }
    this.after = shot.after;
    this.strikerGoal = null;
    this.striker.x = shot.x;
    this.launch(shot.angle, shot.speed);
  }

  /** Shows where the other player is aiming. */
  remoteAiming({ x, aim }: Aiming) {
    if (!this.online || this.phase !== 'aim' || this.humanTurn()) return;
    this.strikerGoal = x;
    this.aim = aim;
  }

  /** Puts the table as it was after a shot, and the next player to the line. */
  private continueFrom(state: TableState) {
    applyTable(this.discs, state);
    this.falls = [];
    this.queen = state.queen;
    this.finishShot(state.turn, state.winner, '');
  }

  private shareAiming(now: number) {
    if (!this.online || this.phase !== 'aim' || !this.humanTurn()) return;
    if (now - this.aimingAt < AIMING_MS) return;
    const round = (v: number, places: number) => Number(v.toFixed(places));
    const aiming: Aiming = {
      x: round(this.striker.x, 1),
      aim: this.aim && { angle: round(this.aim.angle, 3), power: round(this.aim.power, 2) },
    };
    const text = JSON.stringify(aiming);
    if (text === this.aimingSent) return;
    this.aimingSent = text;
    this.aimingAt = now;
    this.onAiming?.(aiming);
  }

  /** This player sees the board turned around, so their line is at the bottom. */
  private get flipped() {
    return this.mine === CPU;
  }

  /** Moves the striker to `x` along the line as this player sees it (the slider). */
  slideTo(x: number) {
    this.setStrikerX(this.flipped ? BOARD - x : x);
  }

  /** Moves the shooter's striker along the baseline. */
  private setStrikerX(x: number) {
    if (this.phase !== 'aim' || !this.humanTurn()) return;
    this.striker.x = clamp(x, BASELINE_MIN, BASELINE_MAX);
    this.emit();
  }

  // ── Turn flow ──────────────────────────────────────────────────────────────

  private beginTurn(side: Side) {
    this.turn = side;
    this.aim = null;
    this.strikerGoal = null;
    const y = baselineY(side);
    this.striker.pocketed = false;
    this.striker.vx = 0;
    this.striker.vy = 0;
    this.striker.y = y;
    this.striker.x = this.nearestFreeX(BOARD / 2, y);
    if (side === CPU && this.mode === 'cpu') {
      this.phase = 'cpu';
      this.emit();
      this.cpuTimers.push(window.setTimeout(() => this.cpuPlay(), 750));
    } else {
      this.phase = 'aim';
      this.emit();
    }
  }

  private nearestFreeX(x: number, y: number) {
    for (let d = 0; d <= BASELINE_MAX - BASELINE_MIN; d += 4) {
      for (const c of [x + d, x - d]) {
        if (c >= BASELINE_MIN && c <= BASELINE_MAX && !strikerBlocked(this.discs, c, y)) return c;
      }
    }
    return x;
  }

  private shoot(angle: number, speed: number) {
    if (strikerBlocked(this.discs, this.striker.x, this.striker.y)) return;
    if (this.online) {
      const { x } = this.striker;
      const { turn: shooter, queen } = this;
      this.after = outcome(this.discs, { shooter, queen, x, angle, speed });
      this.onShot?.({ x, angle, speed, after: this.after });
    }
    this.launch(angle, speed);
  }

  private launch(angle: number, speed: number) {
    this.offAtShot = offCounts(this.discs);
    this.shotDropped = [];
    this.snapshot();
    this.striker.vx = Math.cos(angle) * speed;
    this.striker.vy = Math.sin(angle) * speed;
    this.aim = null;
    this.phase = 'moving';
    this.emit();
  }

  private cpuPlay() {
    const shot = planShot(this.discs, CPU, this.queen, offCounts(this.discs), this.random, 0.72);
    // Slide the striker into place, show the aim briefly, then strike.
    const fromX = this.striker.x;
    const start = performance.now();
    const slide = () => {
      if (this.phase !== 'cpu') return;
      const t = Math.min(1, (performance.now() - start) / 450);
      this.striker.x = fromX + (shot.x - fromX) * easeInOut(t);
      if (t < 1) {
        this.cpuTimers.push(window.setTimeout(slide, 16));
        return;
      }
      this.aim = { angle: shot.angle, power: shot.speed / MAX_SHOT_SPEED };
      this.cpuTimers.push(
        window.setTimeout(() => {
          if (this.phase === 'cpu') this.shoot(shot.angle, shot.speed);
        }, 550),
      );
    };
    slide();
  }

  private endShot() {
    const settled = settle(this.discs, {
      shooter: this.turn,
      queen: this.queen,
      offBefore: this.offAtShot,
      dropped: this.shotDropped,
    });
    // Online, the shooter's device has the last word: another browser may round differently.
    const { after } = this;
    this.after = null;
    if (after) applyTable(this.discs, after);
    this.queen = after?.queen ?? settled.queen;
    const next = after?.turn ?? settled.next;
    const winner = after ? after.winner : settled.winner;
    this.finishShot(next, winner, settled.message);
    // Shots that came in meanwhile, e.g. while this page was in the background.
    const waiting = this.queued;
    this.queued = [];
    const last = waiting.pop();
    if (!last) return;
    if (waiting.length > 0) this.continueFrom(last.after);
    else this.remoteShot(last);
  }

  /** Announces how a shot went and hands over to `next`, or ends the game. */
  private finishShot(next: Side, winner: Side | null, message: string) {
    if (winner) {
      this.winner = winner;
      this.phase = 'over';
      this.setMessage(
        this.mode === 'cpu' && winner === CPU
          ? 'The computer cleared the board.'
          : this.mode !== 'local' && winner === this.mine
            ? 'You cleared the board — you win!'
            : `${this.name(winner)} cleared the board and wins!`,
      );
      this.emit();
      return;
    }
    if (message) this.setMessage(`${this.name(this.turn)}: ${message}`);
    else if (next !== this.turn)
      this.setMessage(
        this.mode === 'local'
          ? `${this.name(next)}'s turn${next === CPU ? ' — shoot from the top line.' : '.'}`
          : this.humanTurn(next)
            ? 'Your turn.'
            : `${this.name(next)}'s turn.`,
      );
    this.beginTurn(next);
  }

  /** Name of whoever plays `side`, as shown to this player. */
  private name(side: Side): string {
    if (this.mode === 'online') return side === this.mine ? 'You' : 'Your friend';
    return sideName(side, this.mode);
  }

  private clearCpuTimers() {
    for (const t of this.cpuTimers) clearTimeout(t);
    this.cpuTimers = [];
  }

  private setMessage(message: string) {
    this.message = message;
    this.messageId++;
  }

  private emit() {
    const off = offCounts(this.discs);
    this.onHud({
      phase: this.phase,
      mode: this.mode,
      online: this.online,
      mine: this.mine,
      turn: this.turn,
      myShot: this.phase === 'aim' && this.humanTurn(),
      names: { white: this.name('white'), black: this.name('black') },
      off,
      points: {
        white: sidePoints(off.white, this.queen, 'white'),
        black: sidePoints(off.black, this.queen, 'black'),
      },
      queen: this.queen,
      message: this.message,
      messageId: this.messageId,
      winner: this.winner,
      strikerX: this.flipped ? BOARD - this.striker.x : this.striker.x,
      blocked: strikerBlocked(this.discs, this.striker.x, this.striker.y),
    });
  }

  // ── Input ──────────────────────────────────────────────────────────────────

  private toBoard(e: PointerEvent) {
    const rect = this.canvas.getBoundingClientRect();
    const x = (e.clientX - rect.left - this.originX) / this.scale;
    const y = (e.clientY - rect.top - this.originY) / this.scale;
    return this.flipped ? { x: BOARD - x, y: BOARD - y } : { x, y };
  }

  /** Board units covering at least `px` CSS pixels, so touch targets suit a fingertip. */
  private reach(units: number, px: number) {
    return Math.max(units, px / this.scale);
  }

  private readonly onPointerDown = (e: PointerEvent) => {
    if (this.phase !== 'aim' || !this.humanTurn()) return;
    this.canvas.focus();
    const p = this.toBoard(e);
    const s = this.striker;
    const onStriker = Math.hypot(p.x - s.x, p.y - s.y) < this.reach(STRIKER_R * 1.6, 30);
    const onBaseline =
      Math.abs(p.y - s.y) < this.reach(36, 30) &&
      p.x > BASELINE_MIN - 40 &&
      p.x < BASELINE_MAX + 40;
    this.canvas.setPointerCapture(e.pointerId);
    if (onStriker) {
      // Wait to see which way the finger goes: sideways slides, back aims.
      this.drag = { mode: 'pick', startX: p.x, startY: p.y, offset: s.x - p.x };
    } else if (onBaseline) {
      this.drag = { mode: 'move', offset: 0 };
      this.setStrikerX(p.x);
    } else {
      this.drag = { mode: 'aim', startX: p.x, startY: p.y };
    }
  };

  private readonly onPointerMove = (e: PointerEvent) => {
    if (!this.drag || this.phase !== 'aim') return;
    const p = this.toBoard(e);
    const s = this.striker;
    if (this.drag.mode === 'pick') {
      const dx = p.x - this.drag.startX;
      const dy = p.y - this.drag.startY;
      if (Math.hypot(dx, dy) * this.scale < 8) return;
      this.drag =
        Math.abs(dx) > Math.abs(dy)
          ? { mode: 'move', offset: this.drag.offset }
          : { mode: 'aim', startX: s.x, startY: s.y };
    }
    if (this.drag.mode === 'move') {
      // Pulling well behind the baseline turns the slide into an aim, in one gesture.
      // "Behind" is below the bottom line, or above the top one.
      const behind = this.turn === PLAYER ? p.y - s.y : s.y - p.y;
      if (behind > this.reach(55, 45)) {
        this.drag = { mode: 'aim', startX: s.x, startY: s.y };
      } else {
        this.setStrikerX(p.x + this.drag.offset);
        return;
      }
    }
    const pullX = this.drag.startX - p.x;
    const pullY = this.drag.startY - p.y;
    const len = Math.hypot(pullX, pullY);
    this.aim =
      len < 6 ? null : { angle: Math.atan2(pullY, pullX), power: Math.min(1, len / MAX_PULL) };
  };

  private readonly onPointerUp = () => {
    const drag = this.drag;
    this.drag = null;
    if (!drag || drag.mode !== 'aim' || !this.aim || this.phase !== 'aim') return;
    if (this.aim.power < 0.06) {
      this.aim = null;
      return;
    }
    if (strikerBlocked(this.discs, this.striker.x, this.striker.y)) {
      this.setMessage('The striker is touching a coin — move it first.');
      this.aim = null;
      this.emit();
      return;
    }
    this.shoot(this.aim.angle, Math.max(0.08, this.aim.power) * MAX_SHOT_SPEED);
  };

  private readonly onPointerCancel = () => {
    this.drag = null;
    this.aim = null;
  };

  private readonly onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      e.preventDefault();
      const delta =
        (e.shiftKey ? 20 : 5) * (e.key === 'ArrowLeft' ? -1 : 1) * (this.flipped ? -1 : 1);
      this.setStrikerX(this.striker.x + delta);
    }
  };

  // ── Loop and rendering ─────────────────────────────────────────────────────

  private readonly frame = (now: number) => {
    this.raf = requestAnimationFrame(this.frame);
    const dt = this.last ? Math.min(0.05, (now - this.last) / 1000) : 0;
    this.last = now;
    if (this.phase === 'moving') {
      this.acc += dt;
      while (this.acc >= STEP) {
        this.acc -= STEP;
        this.snapshot();
        for (const d of step(this.discs)) this.startFall(d);
      }
    }
    if (this.strikerGoal !== null && this.phase === 'aim')
      this.striker.x += (this.strikerGoal - this.striker.x) * Math.min(1, dt * 14);
    this.shareAiming(now);
    this.updateFalls(dt);
    // The turn ends only once everything has stopped and every pocketed coin has dropped.
    if (this.phase === 'moving' && !isMoving(this.discs) && this.falls.length === 0) {
      this.acc = 0;
      this.endShot();
    }
    this.draw();
  };

  private snapshot() {
    this.discs.forEach((d, i) => {
      this.prevX[i] = d.x;
      this.prevY[i] = d.y;
    });
  }

  private startFall(d: Disc) {
    this.shotDropped.push(d);
    let pocket = POCKETS[0]!;
    for (const p of POCKETS)
      if (Math.hypot(d.x - p.x, d.y - p.y) < Math.hypot(d.x - pocket.x, d.y - pocket.y)) pocket = p;
    // Keep the speed it arrived with (capped) so it carries on over the lip before dropping.
    const speed = Math.hypot(d.vx, d.vy);
    const k = speed > 520 ? 520 / speed : 1;
    this.falls.push({ disc: d, pocket, x: d.x, y: d.y, vx: d.vx * k, vy: d.vy * k, t: 0 });
    d.vx = 0;
    d.vy = 0;
  }

  /** The coin is drawn into the pocket like a funnel: pulled to the centre, then sinks. */
  private updateFalls(dt: number) {
    if (this.falls.length === 0) return;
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
    this.falls = this.falls.filter((f) => {
      if (f.t < FALL_TIME) return true;
      f.disc.x = f.pocket.x;
      f.disc.y = f.pocket.y;
      return false;
    });
  }

  private resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = this.canvas.clientWidth;
    const h = this.canvas.clientHeight;
    this.canvas.width = Math.max(1, Math.round(w * dpr));
    this.canvas.height = Math.max(1, Math.round(h * dpr));
    const total = BOARD + FRAME * 2;
    this.scale = Math.max(0.05, Math.min(w, h) / total);
    this.originX = (w - BOARD * this.scale) / 2;
    this.originY = (h - BOARD * this.scale) / 2;
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    // The board art is painted once at a fixed resolution and scaled, so a resize never repaints it.
  }

  private draw() {
    const { ctx } = this;
    const w = this.canvas.clientWidth;
    const h = this.canvas.clientHeight;
    ctx.clearRect(0, 0, w, h);
    ctx.save();
    ctx.translate(this.originX, this.originY);
    ctx.scale(this.scale, this.scale);
    this.drawBoard();
    this.drawFalls();
    this.drawDiscs();
    this.drawAim();
    ctx.restore();
  }

  private drawBoard() {
    const { ctx } = this;
    const outer = BOARD + FRAME * 2;
    // Soft shadow under the whole board so it sits on the table.
    ctx.save();
    ctx.shadowColor = 'rgba(20,0,40,0.55)';
    ctx.shadowBlur = 50 * this.scale;
    ctx.shadowOffsetY = 18 * this.scale;
    ctx.fillStyle = '#7a4a22';
    roundRect(ctx, -FRAME, -FRAME, outer, outer, 34);
    ctx.fill();
    ctx.restore();

    if (!this.frameArt) this.frameArt = paintFrame();
    ctx.drawImage(this.frameArt, -FRAME, -FRAME, outer, outer);
    if (!this.surface) this.surface = paintSurface();
    ctx.drawImage(this.surface, 0, 0, BOARD, BOARD);
  }

  /** Where something on the board is drawn for this player. */
  private seen<T extends { x: number; y: number }>(p: T): T {
    return this.flipped ? { ...p, x: BOARD - p.x, y: BOARD - p.y } : p;
  }

  private drawDiscs() {
    const { ctx } = this;
    // Between physics steps, draw each disc part-way along its path so motion stays even.
    const moving = this.phase === 'moving';
    const a = moving ? Math.min(1, this.acc / STEP) : 1;
    this.discs.forEach((d, i) => {
      if (d.pocketed) return;
      const px = this.prevX[i];
      const py = this.prevY[i];
      const at =
        moving && px !== undefined && py !== undefined
          ? { ...d, x: px + (d.x - px) * a, y: py + (d.y - py) * a }
          : d;
      drawDisc(
        ctx,
        this.seen(at),
        d.kind === 'striker' && this.phase === 'aim' && strikerBlocked(this.discs, d.x, d.y),
      );
    });
    // Glow under the striker on the shooter's turn.
    if (this.phase === 'aim' && this.humanTurn()) {
      const s = this.seen(this.striker);
      const pulse = 0.5 + Math.sin(performance.now() / 260) * 0.25;
      ctx.strokeStyle = `rgba(255,236,140,${pulse})`;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(s.x, s.y, STRIKER_R + 6, 0, Math.PI * 2);
      ctx.stroke();
    }
  }

  private drawFalls() {
    const { ctx } = this;
    for (const f of this.falls) {
      const u = Math.min(1, f.t / FALL_TIME);
      const sink = u * u * (3 - 2 * u);
      const at = this.seen({ x: f.x, y: f.y });
      const pocket = this.seen(f.pocket);
      ctx.save();
      // Only what is over the hole can disappear into it.
      ctx.beginPath();
      ctx.arc(pocket.x, pocket.y, POCKET_R + f.disc.r * (1 - sink) * 1.2, 0, Math.PI * 2);
      ctx.clip();
      ctx.globalAlpha = u > 0.75 ? 1 - (u - 0.75) / 0.25 : 1;
      ctx.translate(at.x, at.y);
      ctx.scale(1 - sink * 0.45, 1 - sink * 0.45);
      drawDisc(ctx, { ...f.disc, x: 0, y: 0 }, false, sink);
      ctx.restore();
    }
  }

  private drawAim() {
    if (!this.aim || (this.phase !== 'aim' && this.phase !== 'cpu')) return;
    const { ctx } = this;
    const { angle, power } = this.aim;
    const s = this.seen(this.striker);
    const turn = this.flipped ? -1 : 1;
    const cos = Math.cos(angle) * turn;
    const sin = Math.sin(angle) * turn;
    // A trail of shrinking dots, longer for harder shots.
    const dots = 6 + Math.round(power * 12);
    let dist = STRIKER_R + 14;
    for (let i = 0; i < dots; i++) {
      const r = Math.max(2.2, 7.5 - i * 0.35);
      ctx.fillStyle = `rgba(255,255,255,${0.95 - i * 0.03})`;
      ctx.beginPath();
      ctx.arc(s.x + cos * dist, s.y + sin * dist, r, 0, Math.PI * 2);
      ctx.fill();
      dist += r * 2 + 9;
    }
    // Power arc around the striker: green → yellow → red.
    const hue = 120 - power * 120;
    ctx.lineCap = 'round';
    ctx.strokeStyle = 'rgba(0,0,0,0.25)';
    ctx.lineWidth = 8;
    ctx.beginPath();
    ctx.arc(s.x, s.y, STRIKER_R + 12, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = `hsl(${hue} 90% 55%)`;
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.arc(s.x, s.y, STRIKER_R + 12, -Math.PI / 2, -Math.PI / 2 + power * Math.PI * 2);
    ctx.stroke();
    ctx.lineCap = 'butt';
  }
}

const DISC_LOOK: Record<
  Exclude<DiscKind, 'striker'>,
  { top: [string, string, string]; side: string; ring: string }
> = {
  white: { top: ['#fffdf6', '#f2e4c4', '#d8c398'], side: '#b39a6c', ring: 'rgba(150,120,70,0.55)' },
  black: {
    top: ['#5a5a5e', '#2c2c30', '#151517'],
    side: '#08080a',
    ring: 'rgba(255,255,255,0.22)',
  },
  queen: {
    top: ['#ff8a8a', '#e22d3a', '#a3101f'],
    side: '#6e0712',
    ring: 'rgba(255,220,220,0.45)',
  },
};

/** Draws a coin or the striker as a glossy disc with a visible edge (thickness). */
function drawDisc(ctx: CanvasRenderingContext2D, d: Disc, blocked: boolean, sink = 0) {
  const thick = d.kind === 'striker' ? 4.5 : 3.5;
  // Contact shadow (gone once the disc is dropping into a pocket).
  if (sink === 0) {
    ctx.fillStyle = 'rgba(40,15,0,0.35)';
    ctx.beginPath();
    ctx.ellipse(d.x + 2, d.y + thick + 3, d.r * 1.02, d.r * 0.98, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  if (d.kind === 'striker') {
    drawStriker(ctx, d, blocked, thick);
  } else {
    drawCoin(ctx, d, thick);
  }
  // Falling into the dark pocket.
  if (sink > 0) {
    ctx.fillStyle = `rgba(0,0,0,${Math.min(0.92, sink * 1.1)})`;
    ctx.beginPath();
    ctx.arc(d.x, d.y + thick / 2, d.r + thick, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawCoin(ctx: CanvasRenderingContext2D, d: Disc, thick: number) {
  const look = DISC_LOOK[d.kind === 'striker' ? 'white' : d.kind];
  // Edge.
  ctx.fillStyle = look.side;
  ctx.beginPath();
  ctx.arc(d.x, d.y + thick, d.r, 0, Math.PI * 2);
  ctx.fill();
  // Face.
  const g = ctx.createRadialGradient(d.x - d.r * 0.4, d.y - d.r * 0.45, d.r * 0.1, d.x, d.y, d.r);
  g.addColorStop(0, look.top[0]);
  g.addColorStop(0.55, look.top[1]);
  g.addColorStop(1, look.top[2]);
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(d.x, d.y, d.r, 0, Math.PI * 2);
  ctx.fill();
  // Carved rings.
  ctx.strokeStyle = look.ring;
  ctx.lineWidth = 1.4;
  for (const k of [0.72, 0.42]) {
    ctx.beginPath();
    ctx.arc(d.x, d.y, d.r * k, 0, Math.PI * 2);
    ctx.stroke();
  }
  // Specular highlight.
  ctx.fillStyle = 'rgba(255,255,255,0.35)';
  ctx.beginPath();
  ctx.ellipse(d.x - d.r * 0.32, d.y - d.r * 0.42, d.r * 0.42, d.r * 0.2, -0.5, 0, Math.PI * 2);
  ctx.fill();
}

function drawStriker(ctx: CanvasRenderingContext2D, d: Disc, blocked: boolean, thick: number) {
  const base = blocked ? ['#ff9b8c', '#d23b2c', '#7d160d'] : ['#5f7ff0', '#2440a8', '#101f5c'];
  ctx.fillStyle = blocked ? '#5c0f08' : '#0a1236';
  ctx.beginPath();
  ctx.arc(d.x, d.y + thick, d.r, 0, Math.PI * 2);
  ctx.fill();
  const g = ctx.createRadialGradient(d.x - d.r * 0.35, d.y - d.r * 0.4, d.r * 0.1, d.x, d.y, d.r);
  g.addColorStop(0, base[0]!);
  g.addColorStop(0.6, base[1]!);
  g.addColorStop(1, base[2]!);
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(d.x, d.y, d.r, 0, Math.PI * 2);
  ctx.fill();
  // Ornament: a ring of petals around a small rosette.
  ctx.save();
  ctx.translate(d.x, d.y);
  ctx.strokeStyle = 'rgba(190,215,255,0.85)';
  ctx.lineWidth = 1.3;
  ctx.beginPath();
  ctx.arc(0, 0, d.r * 0.82, 0, Math.PI * 2);
  ctx.stroke();
  for (let i = 0; i < 8; i++) {
    ctx.rotate(Math.PI / 4);
    ctx.beginPath();
    ctx.ellipse(0, -d.r * 0.45, d.r * 0.13, d.r * 0.28, 0, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.fillStyle = 'rgba(190,215,255,0.9)';
  ctx.beginPath();
  ctx.arc(0, 0, d.r * 0.14, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
  ctx.fillStyle = 'rgba(255,255,255,0.3)';
  ctx.beginPath();
  ctx.ellipse(d.x - d.r * 0.3, d.y - d.r * 0.45, d.r * 0.45, d.r * 0.18, -0.5, 0, Math.PI * 2);
  ctx.fill();
}

const ART_RES = 1100;

/** Paints the wooden frame with red corner guards once into an offscreen canvas. */
function paintFrame(): HTMLCanvasElement {
  const outer = BOARD + FRAME * 2;
  const c = document.createElement('canvas');
  c.width = ART_RES;
  c.height = ART_RES;
  const ctx = c.getContext('2d')!;
  ctx.scale(ART_RES / outer, ART_RES / outer);

  // Rails: warm polished wood with a bevelled outer lip.
  const wood = ctx.createLinearGradient(0, 0, outer, outer);
  wood.addColorStop(0, '#d79a57');
  wood.addColorStop(0.5, '#c0803f');
  wood.addColorStop(1, '#a5672c');
  ctx.fillStyle = wood;
  roundRect(ctx, 0, 0, outer, outer, 34);
  ctx.fill();
  let seed = 3;
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  ctx.save();
  roundRect(ctx, 0, 0, outer, outer, 34);
  ctx.clip();
  for (let i = 0; i < 70; i++) {
    ctx.strokeStyle = `rgba(90,45,10,${0.05 + rand() * 0.08})`;
    ctx.lineWidth = 0.8 + rand() * 2;
    const horizontal = i % 2 === 0;
    const o = rand() * outer;
    ctx.beginPath();
    for (let t = 0; t <= outer; t += 30) {
      const wob = Math.sin(t / 70 + i) * 3;
      if (horizontal) ctx.lineTo(t, o + wob);
      else ctx.lineTo(o + wob, t);
    }
    ctx.stroke();
  }
  ctx.restore();
  // Bevel: light on the top-left edge, dark on the bottom-right.
  ctx.lineWidth = 5;
  ctx.strokeStyle = 'rgba(255,230,190,0.55)';
  roundRect(ctx, 3, 3, outer - 6, outer - 6, 31);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(70,30,0,0.45)';
  ctx.lineWidth = 3;
  roundRect(ctx, 1.5, 1.5, outer - 3, outer - 3, 33);
  ctx.stroke();

  // Red corner guards.
  const arm = 118;
  const t = FRAME * 0.62;
  for (const [cx, cy] of [
    [0, 0],
    [outer, 0],
    [0, outer],
    [outer, outer],
  ] as const) {
    const sx = cx === 0 ? 1 : -1;
    const sy = cy === 0 ? 1 : -1;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(sx, sy);
    const red = ctx.createLinearGradient(0, 0, arm, arm);
    red.addColorStop(0, '#ff4a4f');
    red.addColorStop(1, '#b3121c');
    ctx.fillStyle = red;
    ctx.beginPath();
    ctx.moveTo(34, 0);
    ctx.lineTo(arm, 0);
    ctx.lineTo(arm, t);
    ctx.lineTo(t, t);
    ctx.lineTo(t, arm);
    ctx.lineTo(0, arm);
    ctx.lineTo(0, 34);
    ctx.arcTo(0, 0, 34, 0, 34);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,200,200,0.5)';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.restore();
  }

  // Inner cushion: a dark lip where the rails meet the playing surface.
  ctx.fillStyle = '#5b3313';
  ctx.fillRect(FRAME - 7, FRAME - 7, BOARD + 14, BOARD + 14);
  return c;
}

/** Paints the playing surface and its markings once into an offscreen canvas. */
function paintSurface(): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = ART_RES;
  c.height = ART_RES;
  const ctx = c.getContext('2d')!;
  ctx.scale(ART_RES / BOARD, ART_RES / BOARD);
  const c0 = BOARD / 2;

  // Varnished plywood with a gentle vignette.
  const base = ctx.createRadialGradient(c0, c0 * 0.9, 60, c0, c0, BOARD * 0.75);
  base.addColorStop(0, '#f4cf98');
  base.addColorStop(0.6, '#e8b678');
  base.addColorStop(1, '#cf9558');
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, BOARD, BOARD);
  let seed = 7;
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 110; i++) {
    const y = rand() * BOARD;
    ctx.strokeStyle = `rgba(150,85,30,${0.03 + rand() * 0.06})`;
    ctx.lineWidth = 0.5 + rand() * 1.8;
    ctx.beginPath();
    ctx.moveTo(0, y);
    for (let x = 0; x <= BOARD; x += 40) ctx.lineTo(x, y + Math.sin(x / 110 + i) * 5);
    ctx.stroke();
  }
  // Inner shadow cast by the rails.
  const edge = 22;
  for (const [x, y, w, h, gx0, gy0, gx1, gy1] of [
    [0, 0, BOARD, edge, 0, 0, 0, edge],
    [0, BOARD - edge, BOARD, edge, 0, BOARD, 0, BOARD - edge],
    [0, 0, edge, BOARD, 0, 0, edge, 0],
    [BOARD - edge, 0, edge, BOARD, BOARD, 0, BOARD - edge, 0],
  ] as const) {
    const g = ctx.createLinearGradient(gx0, gy0, gx1, gy1);
    g.addColorStop(0, 'rgba(70,30,0,0.35)');
    g.addColorStop(1, 'rgba(70,30,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x, y, w, h);
  }

  const ink = '#7a4520';
  const red = '#d8262e';
  ctx.strokeStyle = ink;
  ctx.lineWidth = 2.4;

  // Baselines: a rounded track per side with a red circle at each end.
  const gap = STRIKER_R;
  const tracks: { horizontal: boolean; offset: number }[] = [
    { horizontal: true, offset: BASELINE_OFFSET },
    { horizontal: true, offset: BOARD - BASELINE_OFFSET },
    { horizontal: false, offset: BASELINE_OFFSET },
    { horizontal: false, offset: BOARD - BASELINE_OFFSET },
  ];
  for (const s of tracks) {
    const len = BASELINE_MAX - BASELINE_MIN + gap * 2;
    ctx.beginPath();
    if (s.horizontal) roundRect(ctx, BASELINE_MIN - gap, s.offset - gap, len, gap * 2, gap);
    else roundRect(ctx, s.offset - gap, BASELINE_MIN - gap, gap * 2, len, gap);
    ctx.stroke();
    for (const end of [BASELINE_MIN, BASELINE_MAX]) {
      const [x, y] = s.horizontal ? [end, s.offset] : [s.offset, end];
      const g = ctx.createRadialGradient(x - 4, y - 4, 2, x, y, gap - 3);
      g.addColorStop(0, '#ff6a6f');
      g.addColorStop(1, red);
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(x, y, gap - 3, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#8c1218';
      ctx.lineWidth = 1.6;
      ctx.stroke();
      ctx.strokeStyle = ink;
      ctx.lineWidth = 2.4;
    }
  }

  // Short diagonal guides pointing at the pockets.
  ctx.lineWidth = 1.6;
  for (const p of POCKETS) {
    const dx = Math.sign(p.x - c0);
    const dy = Math.sign(p.y - c0);
    ctx.beginPath();
    ctx.moveTo(p.x - dx * 75, p.y - dy * 75);
    ctx.lineTo(p.x - dx * 150, p.y - dy * 150);
    ctx.stroke();
  }

  // Centre circle and compass star.
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.arc(c0, c0, 168, 0, Math.PI * 2);
  ctx.stroke();
  const star = (points: number, outer: number, inner: number, rot: number) => {
    for (let i = 0; i < points; i++) {
      const a = rot + (i / points) * Math.PI * 2;
      const a1 = a - Math.PI / points;
      const a2 = a + Math.PI / points;
      for (const [side, shade] of [
        [a1, '#9a5a28'],
        [a2, '#6e3a14'],
      ] as const) {
        ctx.fillStyle = shade;
        ctx.beginPath();
        ctx.moveTo(c0, c0);
        ctx.lineTo(c0 + Math.cos(a) * outer, c0 + Math.sin(a) * outer);
        ctx.lineTo(c0 + Math.cos(side) * inner, c0 + Math.sin(side) * inner);
        ctx.closePath();
        ctx.fill();
      }
    }
  };
  star(4, 62, 16, Math.PI / 4 - Math.PI / 2 + Math.PI / 4);
  star(4, 96, 20, -Math.PI / 2);
  ctx.fillStyle = '#f0c48a';
  ctx.beginPath();
  ctx.arc(c0, c0, 9, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = ink;
  ctx.lineWidth = 2;
  ctx.stroke();

  // Pockets: deep holes with a darker lip.
  for (const p of POCKETS) {
    ctx.fillStyle = 'rgba(60,25,0,0.35)';
    ctx.beginPath();
    ctx.arc(p.x + 2, p.y + 2, POCKET_R + 5, 0, Math.PI * 2);
    ctx.fill();
    const g = ctx.createRadialGradient(p.x + 4, p.y + 5, 2, p.x, p.y, POCKET_R + 3);
    g.addColorStop(0, '#000');
    g.addColorStop(0.75, '#0b0605');
    g.addColorStop(1, '#2b1a10');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(p.x, p.y, POCKET_R + 3, 0, Math.PI * 2);
    ctx.fill();
  }
  return c;
}

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function clamp(v: number, lo: number, hi: number) {
  return Math.max(lo, Math.min(hi, v));
}

function easeInOut(t: number) {
  return t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2;
}
