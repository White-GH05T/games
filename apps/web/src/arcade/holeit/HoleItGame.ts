import { ROUND_SECONDS, START_RADIUS, canSwallow, grow, sizeLevel, speedFor } from './hole';
import { CELL, ROAD, SIDEWALK, WORLD, generateCity, type Block, type CityObject } from './world';

export type HolePhase = 'ready' | 'playing' | 'paused' | 'over';

export interface HoleHud {
  phase: HolePhase;
  timeLeft: number;
  score: number;
  level: number;
  eaten: number;
  /** Share of the city's total points eaten, 0–1. */
  devoured: number;
  best: number;
  newBest: boolean;
}

interface Falling {
  obj: CityObject;
  t: number;
  sx: number;
  sy: number;
}

interface Popup {
  x: number;
  y: number;
  text: string;
  t: number;
}

const BEST_KEY = 'holeit.best';
const BOXY = new Set(['house', 'shop', 'office', 'tower', 'kiosk', 'car', 'van', 'bus']);

function readBest(): number {
  try {
    return Number(localStorage.getItem(BEST_KEY)) || 0;
  } catch {
    return 0;
  }
}

export class HoleItGame {
  private standing: CityObject[] = [];
  private falling: Falling[] = [];
  private popups: Popup[] = [];
  private blocks: Block[] = [];
  private totalPoints = 1;
  private hole = { x: 0, y: 0, r: START_RADIUS, targetR: START_RADIUS };
  private cam = { x: 0, y: 0, span: 900 };
  private phase: HolePhase = 'ready';
  private timeLeft = ROUND_SECONDS;
  private score = 0;
  private eaten = 0;
  private best = readBest();
  private newBest = false;
  private spin = 0;
  private shake = 0;
  private raf = 0;
  private last = 0;
  private hudClock = 0;
  private readonly keys = new Set<string>();
  private pointer: { x: number; y: number } | null = null;
  private joystick: { id: number; ox: number; oy: number; x: number; y: number } | null = null;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly resizeObserver: ResizeObserver;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly onHud: (hud: HoleHud) => void,
  ) {
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D is not available');
    this.ctx = ctx;
    canvas.addEventListener('pointermove', this.onPointerMove);
    canvas.addEventListener('pointerdown', this.onPointerDown);
    canvas.addEventListener('pointerup', this.onPointerUp);
    canvas.addEventListener('pointercancel', this.onPointerUp);
    canvas.addEventListener('pointerleave', this.onPointerLeave);
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(canvas);
    this.resize();
    this.reset();
    this.raf = requestAnimationFrame(this.frame);
  }

  dispose() {
    cancelAnimationFrame(this.raf);
    this.resizeObserver.disconnect();
    this.canvas.removeEventListener('pointermove', this.onPointerMove);
    this.canvas.removeEventListener('pointerdown', this.onPointerDown);
    this.canvas.removeEventListener('pointerup', this.onPointerUp);
    this.canvas.removeEventListener('pointercancel', this.onPointerUp);
    this.canvas.removeEventListener('pointerleave', this.onPointerLeave);
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
  }

  /** Builds a fresh city and waits on the start screen. */
  reset() {
    const city = generateCity(Math.floor(Math.random() * 1e9));
    this.blocks = city.blocks;
    this.standing = city.objects;
    this.falling = [];
    this.popups = [];
    this.totalPoints = city.objects.reduce((sum, o) => sum + o.points, 0) || 1;
    // Start in the middle of the first park.
    const park = city.blocks.find((b) => b.kind === 'park') ?? city.blocks[0]!;
    this.hole = {
      x: park.x + park.size / 2,
      y: park.y + park.size / 2 - 110,
      r: START_RADIUS,
      targetR: START_RADIUS,
    };
    this.cam = { x: this.hole.x, y: this.hole.y, span: this.spanFor(START_RADIUS) };
    this.timeLeft = ROUND_SECONDS;
    this.score = 0;
    this.eaten = 0;
    this.newBest = false;
    this.phase = 'ready';
    this.emit();
  }

  start() {
    if (this.phase === 'over') this.reset();
    this.phase = 'playing';
    this.canvas.focus();
    this.emit();
  }

  togglePause() {
    if (this.phase === 'playing') this.phase = 'paused';
    else if (this.phase === 'paused') this.phase = 'playing';
    this.emit();
  }

  private emit() {
    this.onHud({
      phase: this.phase,
      timeLeft: Math.max(0, this.timeLeft),
      score: this.score,
      level: sizeLevel(this.hole.targetR),
      eaten: this.eaten,
      devoured: this.score / this.totalPoints,
      best: this.best,
      newBest: this.newBest,
    });
  }

  private spanFor(r: number) {
    return 700 + r * 9;
  }

  // ── Input ──────────────────────────────────────────────────────────────────

  private readonly onPointerMove = (e: PointerEvent) => {
    if (this.joystick && e.pointerId === this.joystick.id) {
      this.joystick.x = e.offsetX;
      this.joystick.y = e.offsetY;
      return;
    }
    if (e.pointerType === 'mouse') this.pointer = { x: e.offsetX, y: e.offsetY };
  };

  private readonly onPointerDown = (e: PointerEvent) => {
    if (e.pointerType === 'mouse') return;
    this.canvas.setPointerCapture(e.pointerId);
    this.joystick = { id: e.pointerId, ox: e.offsetX, oy: e.offsetY, x: e.offsetX, y: e.offsetY };
  };

  private readonly onPointerUp = (e: PointerEvent) => {
    if (this.joystick && e.pointerId === this.joystick.id) this.joystick = null;
  };

  private readonly onPointerLeave = (e: PointerEvent) => {
    if (e.pointerType === 'mouse') this.pointer = null;
  };

  private readonly onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Escape' || e.key === 'p' || e.key === 'P') {
      this.togglePause();
      return;
    }
    if (e.key.startsWith('Arrow')) e.preventDefault();
    this.keys.add(e.key.toLowerCase());
  };

  private readonly onKeyUp = (e: KeyboardEvent) => {
    this.keys.delete(e.key.toLowerCase());
  };

  /** Movement intent as a vector of length ≤ 1. */
  private input(): { x: number; y: number } {
    const k = this.keys;
    const kx =
      (k.has('arrowright') || k.has('d') ? 1 : 0) - (k.has('arrowleft') || k.has('a') ? 1 : 0);
    const ky =
      (k.has('arrowdown') || k.has('s') ? 1 : 0) - (k.has('arrowup') || k.has('w') ? 1 : 0);
    if (kx || ky) {
      const len = Math.hypot(kx, ky);
      return { x: kx / len, y: ky / len };
    }
    if (this.joystick) {
      const dx = this.joystick.x - this.joystick.ox;
      const dy = this.joystick.y - this.joystick.oy;
      const len = Math.hypot(dx, dy);
      if (len < 4) return { x: 0, y: 0 };
      const m = Math.min(1, len / 60);
      return { x: (dx / len) * m, y: (dy / len) * m };
    }
    if (this.pointer) {
      const screen = this.toScreen(this.hole.x, this.hole.y);
      const dx = this.pointer.x - screen.x;
      const dy = this.pointer.y - screen.y;
      const len = Math.hypot(dx, dy);
      const dead = this.hole.r * this.zoom() * 0.4;
      if (len < dead) return { x: 0, y: 0 };
      const m = Math.min(1, (len - dead) / 140);
      return { x: (dx / len) * m, y: (dy / len) * m };
    }
    return { x: 0, y: 0 };
  }

  // ── Simulation ─────────────────────────────────────────────────────────────

  private readonly frame = (now: number) => {
    this.raf = requestAnimationFrame(this.frame);
    const dt = this.last ? Math.min(0.05, (now - this.last) / 1000) : 0;
    this.last = now;
    this.spin += dt;
    if (this.phase === 'playing') this.update(dt);
    else if (this.phase === 'ready') this.moveTraffic(dt);
    this.cam.span += (this.spanFor(this.hole.r) - this.cam.span) * Math.min(1, dt * 2);
    // Follow the hole, but keep the view inside the city while it fits.
    const z = this.zoom();
    const halfW = this.canvas.clientWidth / 2 / z;
    const halfH = this.canvas.clientHeight / 2 / z;
    const tx = halfW * 2 < WORLD ? clamp(this.hole.x, halfW, WORLD - halfW) : WORLD / 2;
    const ty = halfH * 2 < WORLD ? clamp(this.hole.y, halfH, WORLD - halfH) : WORLD / 2;
    this.cam.x += (tx - this.cam.x) * Math.min(1, dt * 6);
    this.cam.y += (ty - this.cam.y) * Math.min(1, dt * 6);
    this.draw();
  };

  private update(dt: number) {
    const hole = this.hole;
    const dir = this.input();
    const speed = speedFor(hole.r);
    hole.x = clamp(hole.x + dir.x * speed * dt, 0, WORLD);
    hole.y = clamp(hole.y + dir.y * speed * dt, 0, WORLD);
    hole.r += (hole.targetR - hole.r) * Math.min(1, dt * 4);

    this.moveTraffic(dt);

    // Pull in everything small enough that sits over the hole.
    const keep: CityObject[] = [];
    for (const o of this.standing) {
      const dx = o.x - hole.x;
      const dy = o.y - hole.y;
      if (
        Math.abs(dx) < hole.r + o.r &&
        Math.abs(dy) < hole.r + o.r &&
        canSwallow(hole.r, o.r, Math.hypot(dx, dy))
      ) {
        this.falling.push({ obj: o, t: 0, sx: o.x, sy: o.y });
      } else keep.push(o);
    }
    this.standing = keep;

    for (const f of this.falling) {
      f.t += dt * 2.4;
      if (f.t >= 1) {
        hole.targetR = grow(hole.targetR, f.obj.r);
        this.score += f.obj.points;
        this.eaten++;
        if (f.obj.points >= 20) {
          this.popups.push({ x: hole.x, y: hole.y - hole.r, text: `+${f.obj.points}`, t: 0 });
          this.shake = Math.min(1, this.shake + f.obj.points / 200);
        }
      }
    }
    this.falling = this.falling.filter((f) => f.t < 1);
    for (const p of this.popups) p.t += dt;
    this.popups = this.popups.filter((p) => p.t < 1.2);
    this.shake = Math.max(0, this.shake - dt * 2.5);

    this.timeLeft -= dt;
    if (this.timeLeft <= 0) {
      this.timeLeft = 0;
      this.phase = 'over';
      if (this.score > this.best) {
        this.best = this.score;
        this.newBest = true;
        try {
          localStorage.setItem(BEST_KEY, String(this.best));
        } catch {
          // Storage can be unavailable (private mode); the best score just isn't kept.
        }
      }
      this.emit();
      return;
    }
    this.hudClock -= dt;
    if (this.hudClock <= 0) {
      this.hudClock = 0.1;
      this.emit();
    }
  }

  private moveTraffic(dt: number) {
    for (const o of this.standing) {
      if (o.vx === 0 && o.vy === 0) continue;
      o.x += o.vx * dt;
      o.y += o.vy * dt;
      if (o.kind === 'person') {
        // Stay on the block: turn back at the kerb.
        const lx = o.x % CELL;
        const ly = o.y % CELL;
        if (lx < ROAD + 6 || lx > CELL - 6) {
          o.vx = -o.vx;
          o.x += o.vx * dt * 2;
        }
        if (ly < ROAD + 6 || ly > CELL - 6) {
          o.vy = -o.vy;
          o.y += o.vy * dt * 2;
        }
        o.rot = Math.atan2(o.vy, o.vx);
      } else {
        if (o.x > WORLD + 80) o.x = -80;
        else if (o.x < -80) o.x = WORLD + 80;
        if (o.y > WORLD + 80) o.y = -80;
        else if (o.y < -80) o.y = WORLD + 80;
      }
    }
  }

  // ── Rendering ──────────────────────────────────────────────────────────────

  private resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = Math.max(1, Math.round(this.canvas.clientWidth * dpr));
    this.canvas.height = Math.max(1, Math.round(this.canvas.clientHeight * dpr));
  }

  private zoom() {
    return Math.min(this.canvas.clientWidth, this.canvas.clientHeight) / this.cam.span;
  }

  private toScreen(x: number, y: number) {
    const z = this.zoom();
    return {
      x: (x - this.cam.x) * z + this.canvas.clientWidth / 2,
      y: (y - this.cam.y) * z + this.canvas.clientHeight / 2,
    };
  }

  private draw() {
    const { ctx, canvas } = this;
    const dpr = canvas.width / Math.max(1, canvas.clientWidth);
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    const z = this.zoom();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    // Countryside beyond the city limits.
    ctx.fillStyle = '#4f7d45';
    ctx.fillRect(0, 0, w, h);

    const sx = (Math.random() - 0.5) * this.shake * 8;
    const sy = (Math.random() - 0.5) * this.shake * 8;
    ctx.save();
    ctx.translate(w / 2 + sx, h / 2 + sy);
    ctx.scale(z, z);
    ctx.translate(-this.cam.x, -this.cam.y);

    const view = {
      x0: this.cam.x - w / 2 / z - 250,
      y0: this.cam.y - h / 2 / z - 250,
      x1: this.cam.x + w / 2 / z + 250,
      y1: this.cam.y + h / 2 / z + 300,
    };
    this.drawGround(view);
    this.drawHole();

    // Things falling in are clipped to the hole's mouth.
    const hole = this.hole;
    ctx.save();
    ctx.beginPath();
    ctx.arc(hole.x, hole.y, hole.r, 0, Math.PI * 2);
    ctx.clip();
    for (const f of this.falling) {
      const t = f.t;
      ctx.save();
      ctx.globalAlpha = 1 - t * 0.85;
      const x = f.sx + (hole.x - f.sx) * t;
      const y = f.sy + (hole.y - f.sy) * t + t * t * hole.r * 0.4;
      ctx.translate(x, y);
      ctx.rotate(t * 2.5);
      ctx.scale(1 - t * 0.75, 1 - t * 0.75);
      ctx.translate(-f.obj.x, -f.obj.y);
      this.drawObject(f.obj, false);
      ctx.restore();
    }
    ctx.restore();

    const visible = this.standing.filter(
      (o) => o.x > view.x0 && o.x < view.x1 && o.y > view.y0 && o.y < view.y1,
    );
    visible.sort((a, b) => a.y + a.h / 2 - (b.y + b.h / 2));
    for (const o of visible) this.drawObject(o, true);

    for (const p of this.popups) {
      ctx.globalAlpha = 1 - p.t / 1.2;
      ctx.fillStyle = '#ffd76a';
      ctx.font = `bold ${Math.round(18 / z)}px system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.fillText(p.text, p.x, p.y - (p.t * 60) / z);
      ctx.globalAlpha = 1;
    }
    ctx.restore();

    if (this.joystick) {
      ctx.strokeStyle = 'rgba(255,255,255,0.35)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(this.joystick.ox, this.joystick.oy, 60, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = 'rgba(255,255,255,0.35)';
      const dx = this.joystick.x - this.joystick.ox;
      const dy = this.joystick.y - this.joystick.oy;
      const len = Math.hypot(dx, dy);
      const m = len > 60 ? 60 / len : 1;
      ctx.beginPath();
      ctx.arc(this.joystick.ox + dx * m, this.joystick.oy + dy * m, 22, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  private drawGround(view: { x0: number; y0: number; x1: number; y1: number }) {
    const { ctx } = this;
    // Asphalt everywhere inside the city limits.
    ctx.fillStyle = '#3a3f46';
    ctx.fillRect(0, 0, WORLD, WORLD);

    // Lane markings.
    ctx.strokeStyle = 'rgba(240,220,140,0.55)';
    ctx.lineWidth = 3;
    ctx.setLineDash([26, 22]);
    for (let k = 0; k * CELL <= WORLD; k++) {
      const c = k * CELL + ROAD / 2;
      if (c > view.y0 && c < view.y1) {
        ctx.beginPath();
        ctx.moveTo(Math.max(0, view.x0), c);
        ctx.lineTo(Math.min(WORLD, view.x1), c);
        ctx.stroke();
      }
      if (c > view.x0 && c < view.x1) {
        ctx.beginPath();
        ctx.moveTo(c, Math.max(0, view.y0));
        ctx.lineTo(c, Math.min(WORLD, view.y1));
        ctx.stroke();
      }
    }
    ctx.setLineDash([]);

    for (const b of this.blocks) {
      if (b.x > view.x1 || b.y > view.y1 || b.x + b.size < view.x0 || b.y + b.size < view.y0)
        continue;
      ctx.fillStyle = '#b9b4aa';
      ctx.fillRect(b.x, b.y, b.size, b.size);
      const ix = b.x + SIDEWALK;
      const iy = b.y + SIDEWALK;
      const is = b.size - SIDEWALK * 2;
      switch (b.kind) {
        case 'park':
          ctx.fillStyle = '#6fae5a';
          ctx.fillRect(ix, iy, is, is);
          ctx.fillStyle = '#d8c9a3';
          ctx.fillRect(ix, b.y + b.size / 2 - 10, is, 20);
          ctx.fillRect(b.x + b.size / 2 - 10, iy, 20, is);
          break;
        case 'residential':
          ctx.fillStyle = '#86b86a';
          ctx.fillRect(ix, iy, is, is);
          break;
        case 'downtown':
          ctx.fillStyle = '#a19c94';
          ctx.fillRect(ix, iy, is, is);
          break;
        case 'plaza': {
          ctx.fillStyle = '#d6c7aa';
          ctx.fillRect(ix, iy, is, is);
          ctx.strokeStyle = 'rgba(120,100,70,0.18)';
          ctx.lineWidth = 1;
          ctx.beginPath();
          for (let t = 0; t <= is; t += 24) {
            ctx.moveTo(ix + t, iy);
            ctx.lineTo(ix + t, iy + is);
            ctx.moveTo(ix, iy + t);
            ctx.lineTo(ix + is, iy + t);
          }
          ctx.stroke();
          break;
        }
        case 'parking': {
          ctx.fillStyle = '#4a4f57';
          ctx.fillRect(ix, iy, is, is);
          ctx.strokeStyle = 'rgba(255,255,255,0.45)';
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          for (let row = 0; row < 4; row++) {
            const y = b.y + 60 + row * 70;
            for (let col = 0; col <= 6; col++) {
              const x = b.x + 26 + col * 48;
              ctx.moveTo(x, y - 26);
              ctx.lineTo(x, y + 26);
            }
          }
          ctx.stroke();
          break;
        }
      }
    }
  }

  private drawHole() {
    const { ctx } = this;
    const { x, y, r } = this.hole;
    // Gravitational glow.
    const glow = ctx.createRadialGradient(x, y, r * 0.9, x, y, r * 1.9);
    glow.addColorStop(0, 'rgba(155,123,240,0.45)');
    glow.addColorStop(0.5, 'rgba(240,140,70,0.15)');
    glow.addColorStop(1, 'rgba(155,123,240,0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(x, y, r * 1.9, 0, Math.PI * 2);
    ctx.fill();

    // Spinning accretion ring.
    ctx.lineCap = 'round';
    for (let i = 0; i < 3; i++) {
      const a = this.spin * (1.6 + i * 0.5) + (i * Math.PI * 2) / 3;
      ctx.strokeStyle = i === 1 ? 'rgba(255,190,110,0.85)' : 'rgba(190,150,255,0.75)';
      ctx.lineWidth = Math.max(2, r * 0.09);
      ctx.beginPath();
      ctx.arc(x, y, r * (1.1 + i * 0.07), a, a + Math.PI * 0.9);
      ctx.stroke();
    }
    ctx.lineCap = 'butt';

    // Event horizon.
    const core = ctx.createRadialGradient(x, y, 0, x, y, r);
    core.addColorStop(0, '#000');
    core.addColorStop(0.75, '#05020c');
    core.addColorStop(1, '#2a1650');
    ctx.fillStyle = core;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,210,150,0.9)';
    ctx.lineWidth = Math.max(1.5, r * 0.03);
    ctx.stroke();
  }

  private drawObject(o: CityObject, shadow: boolean) {
    const { ctx } = this;
    const quarter = Math.abs(Math.sin(o.rot)) > 0.7;
    const axis = Math.abs(Math.sin(o.rot * 2)) < 0.05;
    const w = quarter ? o.h : o.w;
    const h = quarter ? o.w : o.h;
    const lift = o.height * 0.45;

    if (shadow) {
      ctx.fillStyle = 'rgba(0,0,0,0.22)';
      ctx.beginPath();
      ctx.ellipse(
        o.x + lift * 0.5,
        o.y + lift * 0.15,
        Math.max(w, 6) / 2 + lift * 0.3,
        Math.max(h, 6) / 2,
        0,
        0,
        Math.PI * 2,
      );
      ctx.fill();
    }

    switch (o.kind) {
      case 'person': {
        ctx.fillStyle = o.color;
        ctx.beginPath();
        ctx.arc(o.x, o.y - 3, 4, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#f1c9a5';
        ctx.beginPath();
        ctx.arc(o.x, o.y - 7, 2.6, 0, Math.PI * 2);
        ctx.fill();
        return;
      }
      case 'tree':
      case 'bush': {
        if (o.kind === 'tree') {
          ctx.fillStyle = '#6b4a2b';
          ctx.fillRect(o.x - 2.5, o.y - lift * 0.6, 5, lift * 0.6);
        }
        const cy = o.y - (o.kind === 'tree' ? lift * 0.8 : lift * 0.3);
        ctx.fillStyle = o.color;
        ctx.beginPath();
        ctx.arc(o.x, cy, w / 2, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = 'rgba(255,255,255,0.12)';
        ctx.beginPath();
        ctx.arc(o.x - w * 0.15, cy - w * 0.15, w * 0.25, 0, Math.PI * 2);
        ctx.fill();
        return;
      }
      case 'lamp': {
        ctx.strokeStyle = o.color;
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.moveTo(o.x, o.y);
        ctx.lineTo(o.x, o.y - lift);
        ctx.stroke();
        ctx.fillStyle = '#ffe9a8';
        ctx.beginPath();
        ctx.arc(o.x, o.y - lift, 3.5, 0, Math.PI * 2);
        ctx.fill();
        return;
      }
      case 'cone': {
        ctx.fillStyle = o.color;
        ctx.beginPath();
        ctx.moveTo(o.x, o.y - lift - 4);
        ctx.lineTo(o.x + 4.5, o.y + 3);
        ctx.lineTo(o.x - 4.5, o.y + 3);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = '#fff';
        ctx.fillRect(o.x - 2.5, o.y - 3, 5, 2);
        return;
      }
      case 'hydrant':
      case 'bin': {
        ctx.fillStyle = shade(o.color, -0.25);
        ctx.fillRect(o.x - w / 2, o.y - lift, w, lift + h / 2 - 2);
        ctx.fillStyle = o.color;
        ctx.beginPath();
        ctx.ellipse(o.x, o.y - lift, w / 2, h / 2.5, 0, 0, Math.PI * 2);
        ctx.fill();
        return;
      }
      case 'fountain': {
        ctx.fillStyle = '#c9c3b6';
        ctx.beginPath();
        ctx.arc(o.x, o.y, w / 2, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#5fa8d3';
        ctx.beginPath();
        ctx.arc(o.x, o.y, w / 2 - 6, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = 'rgba(255,255,255,0.7)';
        ctx.beginPath();
        ctx.arc(o.x, o.y - 6, 6 + Math.sin(this.spin * 6) * 1.5, 0, Math.PI * 2);
        ctx.fill();
        return;
      }
    }

    if (BOXY.has(o.kind) && axis) {
      this.drawBox(o, w, h, lift);
      return;
    }
    // Flat, freely rotated things (benches and anything off-axis).
    ctx.save();
    ctx.translate(o.x, o.y - lift * 0.5);
    ctx.rotate(o.rot);
    ctx.fillStyle = o.color;
    ctx.fillRect(-o.w / 2, -o.h / 2, o.w, o.h);
    ctx.fillStyle = 'rgba(0,0,0,0.2)';
    ctx.fillRect(-o.w / 2, o.h / 4, o.w, o.h / 4);
    ctx.restore();
  }

  /** Oblique box: front wall plus a roof lifted by the object's height. */
  private drawBox(o: CityObject, w: number, h: number, lift: number) {
    const { ctx } = this;
    const x0 = o.x - w / 2;
    const y0 = o.y - h / 2;
    const vehicle = o.kind === 'car' || o.kind === 'van' || o.kind === 'bus';
    // Front wall.
    ctx.fillStyle = shade(o.color, -0.3);
    ctx.fillRect(x0, y0 + h - lift, w, lift);
    if (!vehicle && lift > 18) {
      ctx.fillStyle = 'rgba(255,240,190,0.55)';
      const cols = Math.max(2, Math.floor(w / 18));
      const rows = Math.max(1, Math.floor(lift / 16));
      for (let i = 0; i < cols; i++) {
        for (let j = 0; j < rows; j++) {
          if ((i * 7 + j * 3 + o.id) % 5 === 0) continue;
          ctx.fillRect(
            x0 + 5 + (i * (w - 10)) / cols,
            y0 + h - lift + 5 + (j * (lift - 8)) / rows,
            (w - 10) / cols - 4,
            (lift - 8) / rows - 5,
          );
        }
      }
    }
    // Roof.
    ctx.fillStyle = o.color;
    ctx.fillRect(x0, y0 - lift, w, h);
    ctx.strokeStyle = 'rgba(0,0,0,0.18)';
    ctx.lineWidth = 1;
    ctx.strokeRect(x0, y0 - lift, w, h);
    if (vehicle) {
      // Windscreen towards the direction of travel.
      ctx.fillStyle = 'rgba(30,45,60,0.75)';
      const horizontal = w > h;
      const forward = horizontal
        ? Math.sign(Math.cos(o.rot)) || 1
        : Math.sign(Math.sin(o.rot)) || 1;
      if (horizontal)
        ctx.fillRect(o.x + forward * w * 0.18 - w * 0.08, y0 - lift + 3, w * 0.16, h - 6);
      else ctx.fillRect(x0 + 3, o.y - lift + forward * h * 0.18 - h * 0.08, w - 6, h * 0.16);
    } else if (o.kind === 'house') {
      ctx.fillStyle = shade(o.color, -0.15);
      ctx.beginPath();
      ctx.moveTo(x0, y0 - lift + h / 2);
      ctx.lineTo(x0 + w, y0 - lift + h / 2);
      ctx.lineTo(x0 + w, y0 - lift + h);
      ctx.lineTo(x0, y0 - lift + h);
      ctx.fill();
    } else if (o.kind === 'office' || o.kind === 'tower') {
      ctx.fillStyle = shade(o.color, 0.12);
      ctx.fillRect(x0 + w * 0.2, y0 - lift + h * 0.2, w * 0.6, h * 0.6);
      if (o.kind === 'tower') {
        ctx.fillStyle = '#d94a3d';
        ctx.beginPath();
        ctx.arc(o.x, y0 - lift + h / 2, 4, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }
}

function clamp(v: number, lo: number, hi: number) {
  return Math.max(lo, Math.min(hi, v));
}

/** Lightens (amount > 0) or darkens (amount < 0) a #rrggbb colour. */
function shade(hex: string, amount: number): string {
  const n = parseInt(hex.slice(1), 16);
  const f = (c: number) => Math.round(amount < 0 ? c * (1 + amount) : c + (255 - c) * amount);
  return `rgb(${f((n >> 16) & 255)},${f((n >> 8) & 255)},${f(n & 255)})`;
}
