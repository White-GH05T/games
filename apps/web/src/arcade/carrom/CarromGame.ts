import { planShot } from './ai';
import {
  BASELINE_MAX,
  BASELINE_MIN,
  BASELINE_OFFSET,
  BOARD,
  COIN_R,
  MAX_SHOT_SPEED,
  POCKETS,
  POCKET_R,
  STEP,
  STRIKER_R,
  baselineY,
  freeSpotNearCentre,
  initialDiscs,
  isMoving,
  step,
  strikerBlocked,
  type Disc,
  type DiscKind,
  type Side,
} from './physics';
import { other, resolveShot, sidePoints, type QueenState } from './rules';

/** The human plays white from the bottom baseline; the computer plays black from the top. */
export const PLAYER: Side = 'white';
export const CPU: Side = 'black';
const COINS_PER_SIDE = 9;
const FRAME = 52;
const MAX_PULL = 230;

export type CarromPhase = 'aim' | 'moving' | 'cpu' | 'over';

export interface CarromHud {
  phase: CarromPhase;
  turn: Side;
  off: Record<Side, number>;
  points: Record<Side, number>;
  queen: QueenState;
  message: string;
  /** Bumps whenever `message` changes, so the UI can replay its animation. */
  messageId: number;
  winner: Side | null;
  strikerX: number;
  blocked: boolean;
}

interface Aim {
  angle: number;
  power: number;
}

export class CarromGame {
  private discs: Disc[] = [];
  private striker!: Disc;
  private queen: QueenState = { status: 'board' };
  private turn: Side = PLAYER;
  private phase: CarromPhase = 'aim';
  private winner: Side | null = null;
  private message = '';
  private messageId = 0;
  private shotDropped: Disc[] = [];
  private offAtShot: Record<Side, number> = { white: 0, black: 0 };
  private aim: Aim | null = null;
  private drag: { mode: 'move' } | { mode: 'aim'; startX: number; startY: number } | null = null;
  private cpuTimers: number[] = [];
  private raf = 0;
  private last = 0;
  private acc = 0;
  private scale = 1;
  private originX = 0;
  private originY = 0;
  private surface: HTMLCanvasElement | null = null;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly resizeObserver: ResizeObserver;
  private readonly random: () => number;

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
    this.striker = this.discs.find((d) => d.kind === 'striker')!;
    this.queen = { status: 'board' };
    this.winner = null;
    this.aim = null;
    this.drag = null;
    this.setMessage('Your break! Drag the striker along the baseline, then pull back to shoot.');
    this.beginTurn(PLAYER);
  }

  /** Moves the player's striker along the baseline (used by the slider and keys). */
  setStrikerX(x: number) {
    if (this.phase !== 'aim' || this.turn !== PLAYER) return;
    this.striker.x = clamp(x, BASELINE_MIN, BASELINE_MAX);
    this.emit();
  }

  // ── Turn flow ──────────────────────────────────────────────────────────────

  private beginTurn(side: Side) {
    this.turn = side;
    this.aim = null;
    const y = baselineY(side);
    this.striker.pocketed = false;
    this.striker.vx = 0;
    this.striker.vy = 0;
    this.striker.y = y;
    this.striker.x = this.nearestFreeX(BOARD / 2, y);
    if (side === CPU) {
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
    this.offAtShot = this.offCounts();
    this.shotDropped = [];
    this.striker.vx = Math.cos(angle) * speed;
    this.striker.vy = Math.sin(angle) * speed;
    this.aim = null;
    this.phase = 'moving';
    this.emit();
  }

  private cpuPlay() {
    const shot = planShot(this.discs, CPU, this.queen, this.offCounts(), this.random, 0.72);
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
    const strikerIn = this.shotDropped.some((d) => d.kind === 'striker');
    const coins = this.shotDropped.filter((d) => d.kind !== 'striker').map((d) => d.kind);
    const result = resolveShot({
      shooter: this.turn,
      pocketed: coins,
      strikerPocketed: strikerIn,
      queen: this.queen,
      offBefore: this.offAtShot,
    });
    this.queen = result.queen;
    for (const kind of result.restore) this.restore(kind);

    const off = this.offCounts();
    const who = this.turn === PLAYER ? 'You' : 'Computer';
    if (off[this.turn] >= COINS_PER_SIDE || off[other(this.turn)] >= COINS_PER_SIDE) {
      this.winner = off[this.turn] >= COINS_PER_SIDE ? this.turn : other(this.turn);
      this.phase = 'over';
      this.setMessage(
        this.winner === PLAYER
          ? 'You cleared the board — you win!'
          : 'The computer cleared the board.',
      );
      this.emit();
      return;
    }
    if (result.message) this.setMessage(`${who}: ${result.message}`);
    else if (result.nextShooter !== this.turn)
      this.setMessage(result.nextShooter === PLAYER ? 'Your turn.' : "Computer's turn.");
    this.beginTurn(result.nextShooter);
  }

  private restore(kind: DiscKind) {
    const disc = this.discs.find((d) => d.kind === kind && d.pocketed);
    if (!disc) return;
    const spot = freeSpotNearCentre(
      this.discs.filter((d) => d.kind !== 'striker'),
      COIN_R,
    );
    disc.pocketed = false;
    disc.x = spot.x;
    disc.y = spot.y;
    disc.vx = 0;
    disc.vy = 0;
  }

  private offCounts(): Record<Side, number> {
    const off = { white: 0, black: 0 };
    for (const d of this.discs)
      if (d.pocketed && (d.kind === 'white' || d.kind === 'black')) off[d.kind]++;
    return off;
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
    const off = this.offCounts();
    this.onHud({
      phase: this.phase,
      turn: this.turn,
      off,
      points: {
        white: sidePoints(off.white, this.queen, 'white'),
        black: sidePoints(off.black, this.queen, 'black'),
      },
      queen: this.queen,
      message: this.message,
      messageId: this.messageId,
      winner: this.winner,
      strikerX: this.striker.x,
      blocked: strikerBlocked(this.discs, this.striker.x, this.striker.y),
    });
  }

  // ── Input ──────────────────────────────────────────────────────────────────

  private toBoard(e: PointerEvent) {
    const rect = this.canvas.getBoundingClientRect();
    return {
      x: (e.clientX - rect.left - this.originX) / this.scale,
      y: (e.clientY - rect.top - this.originY) / this.scale,
    };
  }

  private readonly onPointerDown = (e: PointerEvent) => {
    if (this.phase !== 'aim' || this.turn !== PLAYER) return;
    this.canvas.focus();
    const p = this.toBoard(e);
    const onStriker = Math.hypot(p.x - this.striker.x, p.y - this.striker.y) < STRIKER_R * 1.6;
    const onBaseline =
      Math.abs(p.y - this.striker.y) < 36 && p.x > BASELINE_MIN - 40 && p.x < BASELINE_MAX + 40;
    this.canvas.setPointerCapture(e.pointerId);
    if (onBaseline && !onStriker) {
      this.drag = { mode: 'move' };
      this.setStrikerX(p.x);
    } else {
      this.drag = { mode: 'aim', startX: p.x, startY: p.y };
      if (onStriker) this.drag = { mode: 'aim', startX: this.striker.x, startY: this.striker.y };
    }
  };

  private readonly onPointerMove = (e: PointerEvent) => {
    if (!this.drag || this.phase !== 'aim') return;
    const p = this.toBoard(e);
    if (this.drag.mode === 'move') {
      this.setStrikerX(p.x);
      return;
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
      const delta = (e.shiftKey ? 20 : 5) * (e.key === 'ArrowLeft' ? -1 : 1);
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
        this.shotDropped.push(...step(this.discs));
      }
      if (!isMoving(this.discs)) {
        this.acc = 0;
        this.endShot();
      }
    }
    this.draw();
  };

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
    this.surface = null;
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
    this.drawDiscs();
    this.drawAim();
    ctx.restore();
  }

  private drawBoard() {
    const { ctx } = this;
    // Wooden frame.
    const frame = ctx.createLinearGradient(-FRAME, -FRAME, BOARD + FRAME, BOARD + FRAME);
    frame.addColorStop(0, '#6b4226');
    frame.addColorStop(0.5, '#4a2c18');
    frame.addColorStop(1, '#3a2213');
    ctx.fillStyle = frame;
    roundRect(ctx, -FRAME, -FRAME, BOARD + FRAME * 2, BOARD + FRAME * 2, 26);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,220,170,0.18)';
    ctx.lineWidth = 3;
    ctx.stroke();

    if (!this.surface) this.surface = paintSurface();
    ctx.drawImage(this.surface, 0, 0, BOARD, BOARD);
    ctx.strokeStyle = 'rgba(40,20,10,0.6)';
    ctx.lineWidth = 2;
    ctx.strokeRect(0, 0, BOARD, BOARD);

    // Pockets.
    for (const p of POCKETS) {
      const g = ctx.createRadialGradient(p.x, p.y, 2, p.x, p.y, POCKET_R + 3);
      g.addColorStop(0, '#000');
      g.addColorStop(0.8, '#140c08');
      g.addColorStop(1, '#5a3a22');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(p.x, p.y, POCKET_R + 3, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  private drawDiscs() {
    const { ctx } = this;
    for (const d of this.discs) {
      if (d.pocketed) continue;
      ctx.fillStyle = 'rgba(0,0,0,0.28)';
      ctx.beginPath();
      ctx.arc(d.x + 2.5, d.y + 3.5, d.r, 0, Math.PI * 2);
      ctx.fill();
      drawDisc(
        ctx,
        d,
        d.kind === 'striker' && this.phase === 'aim' && strikerBlocked(this.discs, d.x, d.y),
      );
    }
    // Highlight the shooter's baseline.
    const y = baselineY(this.turn);
    ctx.strokeStyle = this.turn === PLAYER ? 'rgba(90,170,255,0.55)' : 'rgba(255,120,90,0.5)';
    ctx.lineWidth = 3;
    ctx.setLineDash([10, 8]);
    ctx.beginPath();
    ctx.moveTo(BASELINE_MIN, y);
    ctx.lineTo(BASELINE_MAX, y);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  private drawAim() {
    if (!this.aim || (this.phase !== 'aim' && this.phase !== 'cpu')) return;
    const { ctx } = this;
    const { angle, power } = this.aim;
    const s = this.striker;
    const len = 80 + power * 420;
    const ex = s.x + Math.cos(angle) * len;
    const ey = s.y + Math.sin(angle) * len;
    ctx.strokeStyle = this.turn === PLAYER ? 'rgba(255,255,255,0.85)' : 'rgba(255,150,120,0.85)';
    ctx.lineWidth = 3;
    ctx.setLineDash([12, 10]);
    ctx.beginPath();
    ctx.moveTo(s.x, s.y);
    ctx.lineTo(ex, ey);
    ctx.stroke();
    ctx.setLineDash([]);
    // Arrow head.
    ctx.fillStyle = ctx.strokeStyle;
    ctx.beginPath();
    ctx.moveTo(ex + Math.cos(angle) * 16, ey + Math.sin(angle) * 16);
    ctx.lineTo(ex + Math.cos(angle + 2.5) * 14, ey + Math.sin(angle + 2.5) * 14);
    ctx.lineTo(ex + Math.cos(angle - 2.5) * 14, ey + Math.sin(angle - 2.5) * 14);
    ctx.fill();
    // Power ring around the striker.
    const hue = 120 - power * 120;
    ctx.strokeStyle = `hsl(${hue} 85% 55%)`;
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.arc(s.x, s.y, STRIKER_R + 9, -Math.PI / 2, -Math.PI / 2 + power * Math.PI * 2);
    ctx.stroke();
  }
}

function drawDisc(ctx: CanvasRenderingContext2D, d: Disc, blocked: boolean) {
  const colors: Record<DiscKind, [string, string, string]> = {
    white: ['#fffaf0', '#e6d8bb', '#b9a682'],
    black: ['#4a3a32', '#2a201b', '#120d0a'],
    queen: ['#ff6b6b', '#d1263a', '#7d0f1d'],
    striker: blocked ? ['#ffb0a0', '#e0574a', '#8f2a20'] : ['#d8ecff', '#7fb0d8', '#2f5f8a'],
  };
  const [hi, mid, lo] = colors[d.kind];
  const g = ctx.createRadialGradient(d.x - d.r * 0.35, d.y - d.r * 0.35, d.r * 0.1, d.x, d.y, d.r);
  g.addColorStop(0, hi);
  g.addColorStop(0.6, mid);
  g.addColorStop(1, lo);
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(d.x, d.y, d.r, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = d.kind === 'black' ? 'rgba(255,255,255,0.18)' : 'rgba(0,0,0,0.22)';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.arc(d.x, d.y, d.r * 0.62, 0, Math.PI * 2);
  ctx.stroke();
  if (d.kind === 'striker') {
    ctx.beginPath();
    ctx.arc(d.x, d.y, d.r * 0.3, 0, Math.PI * 2);
    ctx.stroke();
  }
}

/** Paints the playing surface and its markings once into an offscreen canvas. */
function paintSurface(): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 1024;
  const ctx = c.getContext('2d')!;
  ctx.scale(1024 / BOARD, 1024 / BOARD);
  const base = ctx.createLinearGradient(0, 0, BOARD, BOARD);
  base.addColorStop(0, '#f0dcae');
  base.addColorStop(1, '#e2c58e');
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, BOARD, BOARD);
  // Plywood grain.
  let seed = 7;
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 90; i++) {
    const y = rand() * BOARD;
    ctx.strokeStyle = `rgba(150,100,50,${0.04 + rand() * 0.06})`;
    ctx.lineWidth = 0.6 + rand() * 1.6;
    ctx.beginPath();
    ctx.moveTo(0, y);
    for (let x = 0; x <= BOARD; x += 40) ctx.lineTo(x, y + Math.sin(x / 90 + i) * 4);
    ctx.stroke();
  }

  const ink = '#2b1a12';
  const red = '#b23a2e';
  ctx.strokeStyle = ink;
  ctx.lineWidth = 1.6;

  // Baselines: a pair of lines per side ending in red circles.
  const sides: { horizontal: boolean; offset: number }[] = [
    { horizontal: true, offset: BASELINE_OFFSET },
    { horizontal: true, offset: BOARD - BASELINE_OFFSET },
    { horizontal: false, offset: BASELINE_OFFSET },
    { horizontal: false, offset: BOARD - BASELINE_OFFSET },
  ];
  const gap = STRIKER_R;
  for (const s of sides) {
    for (const o of [s.offset - gap, s.offset + gap]) {
      ctx.beginPath();
      if (s.horizontal) {
        ctx.moveTo(BASELINE_MIN, o);
        ctx.lineTo(BASELINE_MAX, o);
      } else {
        ctx.moveTo(o, BASELINE_MIN);
        ctx.lineTo(o, BASELINE_MAX);
      }
      ctx.stroke();
    }
    for (const end of [BASELINE_MIN, BASELINE_MAX]) {
      const [x, y] = s.horizontal ? [end, s.offset] : [s.offset, end];
      ctx.fillStyle = red;
      ctx.beginPath();
      ctx.arc(x, y, gap, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
  }

  // Diagonal arrows towards the pockets.
  const c0 = BOARD / 2;
  for (const p of POCKETS) {
    const dx = Math.sign(p.x - c0);
    const dy = Math.sign(p.y - c0);
    const sx = c0 + dx * 170;
    const sy = c0 + dy * 170;
    const ex = p.x - dx * 70;
    const ey = p.y - dy * 70;
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.lineTo(ex, ey);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(sx - dx * 10, sy - dy * 10, 13, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(ex, ey);
    ctx.lineTo(ex - dx * 14, ey - dy * 4);
    ctx.moveTo(ex, ey);
    ctx.lineTo(ex - dx * 4, ey - dy * 14);
    ctx.stroke();
  }

  // Centre circles and star.
  ctx.beginPath();
  ctx.arc(c0, c0, 170, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(c0, c0, 160, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = 'rgba(178,58,46,0.18)';
  ctx.beginPath();
  for (let i = 0; i < 16; i++) {
    const r = i % 2 === 0 ? 70 : 30;
    const a = (i / 16) * Math.PI * 2;
    ctx.lineTo(c0 + Math.cos(a) * r, c0 + Math.sin(a) * r);
  }
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = red;
  ctx.beginPath();
  ctx.arc(c0, c0, 18, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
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
