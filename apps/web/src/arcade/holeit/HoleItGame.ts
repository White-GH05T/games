import { Engine } from '@babylonjs/core/Engines/engine';
import { CityScene } from './CityScene';
import { START_RADIUS, canSwallow, grow, sizeLevel, speedFor } from './hole';
import type { ObjectKind } from './kinds';
import {
  loadProgress,
  missionNeed,
  recordStage,
  saveProgress,
  stage,
  starsFor,
  timeBonus,
  type StageProgress,
} from './stages';
import { themeForStage, type ThemeId } from './themes';
import { CELL, ROAD, WORLD, generateWorld, type CityObject } from './world';
import type { IconName } from '../../ui/components/icons';

/** A gold star for the stage-cleared banner. */
const STAR_SVG =
  '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.5l2.9 6.1 6.6.8-4.9 4.6 1.3 6.6L12 17.3l-5.9 3.3 1.3-6.6-4.9-4.6 6.6-.8z" fill="#ffd84d" stroke="#8a4a00" stroke-width="1.2" stroke-linejoin="round"/></svg>';

export type HolePhase = 'ready' | 'playing' | 'paused' | 'over';

export interface HoleHud {
  phase: HolePhase;
  timeLeft: number;
  score: number;
  level: number;
  eaten: number;
  /** Share of the world's total points eaten, 0–1. */
  devoured: number;
  best: number;
  newBest: boolean;
  /** Current stage number, its time limit and its devour target (0–1). */
  stage: number;
  seconds: number;
  target: number;
  /** The stage's world. */
  theme: { id: ThemeId; name: string; icon: IconName; blurb: string };
  /** The stage's mission and how far along it is. */
  mission: { label: string; icon: IconName; got: number; need: number };
  /** Stars earned when the stage ended (0 = not cleared). */
  stars: number;
  progress: StageProgress;
}

interface Falling {
  obj: CityObject;
  t: number;
  sx: number;
  sy: number;
}

const BEST_KEY = 'holeit.best';
const JOYSTICK_RADIUS = 60;

function readBest(): number {
  try {
    return Number(localStorage.getItem(BEST_KEY)) || 0;
  } catch {
    return 0;
  }
}

/** Camera distance for a hole of radius r: pulls back as the hole grows. */
function cameraDistance(r: number) {
  return 230 + r * 7.5;
}

/**
 * Hole It: game rules, input and the round clock. Drawing is delegated to a 3D
 * {@link CityScene} rendered with Babylon.js.
 */
export class HoleItGame {
  private standing: CityObject[] = [];
  private movers: CityObject[] = [];
  private falling: Falling[] = [];
  private totalPoints = 1;
  private hole = { x: 0, y: 0, r: START_RADIUS, targetR: START_RADIUS };
  private cam = { x: 0, y: 0, dist: cameraDistance(START_RADIUS) };
  private phase: HolePhase = 'ready';
  private progress = loadProgress();
  private stageN = this.progress.unlocked;
  private timeLeft = stage(this.stageN).seconds;
  private stars = 0;
  /** Seconds left of the "city devoured" celebration before the next stage starts. */
  private advanceT = 0;
  private banner: HTMLDivElement | null = null;
  private bannerTimer = 0;
  private missionKinds = new Set<ObjectKind>();
  private missionGot = 0;
  private missionNeed = 1;
  private goalsMet = false;
  private score = 0;
  private eaten = 0;
  private best = readBest();
  private newBest = false;
  private spin = 0;
  private shake = 0;
  private last = 0;
  private hudClock = 0;
  private city: CityScene | null = null;
  private readonly engine: Engine;
  private readonly keys = new Set<string>();
  private pointer: { x: number; y: number } | null = null;
  private joystick: { id: number; ox: number; oy: number; x: number; y: number } | null = null;
  private readonly overlay: HTMLDivElement;
  private readonly stick: HTMLDivElement;
  private readonly knob: HTMLDivElement;
  private readonly resizeObserver: ResizeObserver;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly onHud: (hud: HoleHud) => void,
  ) {
    this.engine = new Engine(
      canvas,
      true,
      { stencil: false, preserveDrawingBuffer: false, powerPreference: 'high-performance' },
      false,
    );
    this.engine.setHardwareScalingLevel(1 / Math.min(window.devicePixelRatio || 1, 2));

    // DOM overlay for the touch joystick and score pop-ups.
    this.overlay = document.createElement('div');
    this.overlay.className = 'pointer-events-none absolute inset-0 overflow-hidden';
    this.stick = document.createElement('div');
    this.stick.className = 'holeit-stick';
    this.knob = document.createElement('div');
    this.knob.className = 'holeit-knob';
    this.stick.appendChild(this.knob);
    this.overlay.appendChild(this.stick);
    canvas.parentElement?.appendChild(this.overlay);

    canvas.addEventListener('pointermove', this.onPointerMove);
    canvas.addEventListener('pointerdown', this.onPointerDown);
    canvas.addEventListener('pointerup', this.onPointerUp);
    canvas.addEventListener('pointercancel', this.onPointerUp);
    canvas.addEventListener('pointerleave', this.onPointerLeave);
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    document.addEventListener('visibilitychange', this.onVisibility);
    this.resizeObserver = new ResizeObserver(() => this.engine.resize());
    this.resizeObserver.observe(canvas);

    this.reset();
    this.engine.runRenderLoop(this.frame);
  }

  dispose() {
    this.engine.stopRenderLoop();
    window.clearTimeout(this.bannerTimer);
    this.resizeObserver.disconnect();
    this.canvas.removeEventListener('pointermove', this.onPointerMove);
    this.canvas.removeEventListener('pointerdown', this.onPointerDown);
    this.canvas.removeEventListener('pointerup', this.onPointerUp);
    this.canvas.removeEventListener('pointercancel', this.onPointerUp);
    this.canvas.removeEventListener('pointerleave', this.onPointerLeave);
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    document.removeEventListener('visibilitychange', this.onVisibility);
    this.city?.dispose();
    this.engine.dispose();
    this.overlay.remove();
  }

  /** Builds a fresh city and waits on the start screen. */
  reset() {
    const st = stage(this.stageN);
    const city = generateWorld(st.theme.id, st.seed);
    this.city?.dispose();
    this.city = new CityScene(this.engine, city);
    this.standing = city.objects.slice();
    this.movers = city.objects.filter((o) => o.vx !== 0 || o.vy !== 0);
    this.falling = [];
    this.totalPoints = city.objects.reduce((sum, o) => sum + o.points, 0) || 1;
    this.missionKinds = new Set(st.mission.kinds);
    this.missionNeed = missionNeed(st.mission, city.objects);
    this.missionGot = 0;
    this.goalsMet = false;
    this.hole = {
      x: city.startPoint.x,
      y: city.startPoint.y,
      r: START_RADIUS,
      targetR: START_RADIUS,
    };
    this.cam = { x: this.hole.x, y: this.hole.y, dist: cameraDistance(START_RADIUS) };
    this.timeLeft = stage(this.stageN).seconds;
    this.stars = 0;
    this.advanceT = 0;
    this.clearBanner();
    this.score = 0;
    this.eaten = 0;
    this.newBest = false;
    this.phase = 'ready';
    this.emit();
  }

  /** Picks a stage on the start or end screen (only stages already unlocked). */
  selectStage(n: number) {
    if (this.phase === 'playing' || this.phase === 'paused') return;
    if (n < 1 || n > this.progress.unlocked) return;
    this.stageN = n;
    this.reset();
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
    const st = stage(this.stageN);
    this.onHud({
      phase: this.phase,
      timeLeft: Math.max(0, this.timeLeft),
      score: this.score,
      level: sizeLevel(this.hole.targetR),
      eaten: this.eaten,
      devoured: this.score / this.totalPoints,
      best: this.best,
      newBest: this.newBest,
      stage: this.stageN,
      seconds: st.seconds,
      target: st.target,
      theme: { id: st.theme.id, name: st.theme.name, icon: st.theme.icon, blurb: st.theme.blurb },
      mission: {
        label: st.mission.label,
        icon: st.mission.icon,
        got: Math.min(this.missionGot, this.missionNeed),
        need: this.missionNeed,
      },
      stars: this.stars,
      progress: this.progress,
    });
  }

  // ── Input ──────────────────────────────────────────────────────────────────

  private readonly onPointerMove = (e: PointerEvent) => {
    if (this.joystick && e.pointerId === this.joystick.id) {
      this.joystick.x = e.offsetX;
      this.joystick.y = e.offsetY;
      this.drawStick();
      return;
    }
    if (e.pointerType === 'mouse') this.pointer = { x: e.offsetX, y: e.offsetY };
  };

  private readonly onPointerDown = (e: PointerEvent) => {
    if (e.pointerType === 'mouse') return;
    this.canvas.setPointerCapture(e.pointerId);
    this.joystick = { id: e.pointerId, ox: e.offsetX, oy: e.offsetY, x: e.offsetX, y: e.offsetY };
    this.drawStick();
  };

  private readonly onPointerUp = (e: PointerEvent) => {
    if (this.joystick && e.pointerId === this.joystick.id) {
      this.joystick = null;
      this.drawStick();
    }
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

  /** Pauses when the tab or app goes to the background (e.g. a phone call). */
  private readonly onVisibility = () => {
    if (document.hidden && this.phase === 'playing') this.togglePause();
    this.last = 0;
    this.joystick = null;
    this.keys.clear();
    this.drawStick();
  };

  private drawStick() {
    const j = this.joystick;
    this.stick.style.display = j ? 'block' : 'none';
    if (!j) return;
    const dx = j.x - j.ox;
    const dy = j.y - j.oy;
    const len = Math.hypot(dx, dy);
    const m = len > JOYSTICK_RADIUS ? JOYSTICK_RADIUS / len : 1;
    this.stick.style.transform = `translate(${j.ox}px, ${j.oy}px)`;
    this.knob.style.transform = `translate(${dx * m}px, ${dy * m}px)`;
  }

  /** Movement intent as a vector of length ≤ 1 (map axes: +x east, +y south). */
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
      const m = Math.min(1, len / JOYSTICK_RADIUS);
      return { x: (dx / len) * m, y: (dy / len) * m };
    }
    if (this.pointer && this.city) {
      // The camera looks north, so screen right/down are map east/south.
      const screen = this.city.project(this.hole.x, this.hole.y);
      const dx = this.pointer.x - screen.x;
      const dy = this.pointer.y - screen.y;
      const len = Math.hypot(dx, dy);
      if (len < 24) return { x: 0, y: 0 };
      const m = Math.min(1, (len - 24) / 140);
      return { x: (dx / len) * m, y: (dy / len) * m };
    }
    return { x: 0, y: 0 };
  }

  // ── Simulation ─────────────────────────────────────────────────────────────

  private readonly frame = () => {
    const now = performance.now();
    const dt = this.last ? Math.min(0.05, (now - this.last) / 1000) : 0;
    this.last = now;
    const city = this.city;
    if (!city) return;
    this.spin += dt;
    if (this.phase === 'playing') this.update(dt);
    else if (this.phase === 'ready') this.moveTraffic(dt);

    const follow = Math.min(1, dt * 5);
    this.cam.x += (this.hole.x - this.cam.x) * follow;
    this.cam.y += (this.hole.y - this.cam.y) * follow;
    this.cam.dist += (cameraDistance(this.hole.r) - this.cam.dist) * Math.min(1, dt * 1.5);
    const shakeX = (Math.random() - 0.5) * this.shake * 10;
    const shakeY = (Math.random() - 0.5) * this.shake * 10;
    city.setCamera(this.cam.x + shakeX, this.cam.y + shakeY, this.cam.dist);
    city.setHole(this.hole.x, this.hole.y, this.hole.r, this.spin);
    city.render();
  };

  private update(dt: number) {
    if (this.advanceT > 0) {
      this.advanceT -= dt;
      if (this.advanceT <= 0) this.nextStage();
      return;
    }
    const city = this.city!;
    const hole = this.hole;
    const dir = this.input();
    const speed = speedFor(hole.r);
    hole.x = clamp(hole.x + dir.x * speed * dt, 0, WORLD);
    hole.y = clamp(hole.y + dir.y * speed * dt, 0, WORLD);
    hole.r += (hole.targetR - hole.r) * Math.min(1, dt * 4);

    this.moveTraffic(dt);

    // Pull in everything small enough that sits over the hole.
    const keep: CityObject[] = [];
    const caught = new Set<CityObject>();
    for (const o of this.standing) {
      const dx = o.x - hole.x;
      const dy = o.y - hole.y;
      if (
        Math.abs(dx) < hole.r + o.r &&
        Math.abs(dy) < hole.r + o.r &&
        canSwallow(hole.r, o.r, Math.hypot(dx, dy))
      ) {
        this.falling.push({ obj: o, t: 0, sx: o.x, sy: o.y });
        caught.add(o);
      } else keep.push(o);
    }
    if (caught.size) {
      this.standing = keep;
      this.movers = this.movers.filter((o) => !caught.has(o));
    }

    for (const f of this.falling) {
      f.t += dt * 1.9;
      if (f.t >= 1) {
        city.hideObject(f.obj);
        hole.targetR = grow(hole.targetR, f.obj.r);
        this.score += f.obj.points;
        this.eaten++;
        if (this.missionKinds.has(f.obj.kind)) this.missionGot++;
        const bonus = timeBonus(f.obj.points);
        this.timeLeft += bonus;
        if (f.obj.points >= 20) {
          this.popup(bonus > 0 ? `+${f.obj.points} · +${bonus}s` : `+${f.obj.points}`);
          this.shake = Math.min(1, this.shake + f.obj.points / 250);
        }
      } else city.fallObject(f.obj, f.t, f.sx, f.sy, hole.x, hole.y, hole.r);
    }
    this.falling = this.falling.filter((f) => f.t < 1);
    this.shake = Math.max(0, this.shake - dt * 2.5);

    // The whole world is gone: celebrate, then move straight on to the next stage.
    if (this.standing.length === 0 && this.falling.length === 0) {
      this.finishStage(3);
      this.advanceT = 2.4;
      const next = themeForStage(this.stageN + 1);
      this.showBanner(
        `100%! Stage ${this.stageN} cleared`,
        `Next: stage ${this.stageN + 1} · ${next.name}`,
        0,
        3,
      );
      this.emit();
      return;
    }

    if (
      !this.goalsMet &&
      this.missionGot >= this.missionNeed &&
      this.score / this.totalPoints >= stage(this.stageN).target
    ) {
      this.goalsMet = true;
      this.showBanner('Goals complete!', 'Keep devouring for more stars', 2.2);
    }

    this.timeLeft -= dt;
    if (this.timeLeft <= 0) {
      this.timeLeft = 0;
      this.phase = 'over';
      this.finishStage(
        starsFor(
          stage(this.stageN),
          this.score / this.totalPoints,
          this.missionGot >= this.missionNeed,
        ),
      );
      this.emit();
      return;
    }
    this.hudClock -= dt;
    if (this.hudClock <= 0) {
      this.hudClock = 0.1;
      this.emit();
    }
  }

  /** Records stars and the best score for the stage that just ended. */
  private finishStage(stars: number) {
    this.stars = stars;
    this.progress = recordStage(this.progress, this.stageN, stars);
    saveProgress(this.progress);
    if (this.score > this.best) {
      this.best = this.score;
      this.newBest = true;
      try {
        localStorage.setItem(BEST_KEY, String(this.best));
      } catch {
        // Storage can be unavailable (private mode); the best score just isn't kept.
      }
    }
  }

  private nextStage() {
    this.stageN++;
    this.reset();
    this.start();
  }

  private clearBanner() {
    window.clearTimeout(this.bannerTimer);
    this.banner?.remove();
    this.banner = null;
  }

  /** A short celebration card over the map; it hides itself after `seconds` if given. */
  private showBanner(title: string, subtitle: string, seconds = 0, stars = 0) {
    this.clearBanner();
    const el = document.createElement('div');
    el.className = 'holeit-banner';
    el.setAttribute('role', 'status');
    el.innerHTML = `${stars ? `<div class="holeit-banner-stars" aria-label="${stars} stars">${STAR_SVG.repeat(stars)}</div>` : ''}<strong></strong><span></span>`;
    el.querySelector('strong')!.textContent = title;
    el.querySelector('span')!.textContent = subtitle;
    this.overlay.appendChild(el);
    this.banner = el;
    if (seconds > 0) this.bannerTimer = window.setTimeout(() => this.clearBanner(), seconds * 1000);
  }

  private moveTraffic(dt: number) {
    const city = this.city!;
    for (const o of this.movers) {
      o.x += o.vx * dt;
      o.y += o.vy * dt;
      if (o.wander) {
        // Stay on the block: turn back at its edge.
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
      city.moveObject(o);
    }
  }

  private popup(text: string) {
    if (!this.city) return;
    const p = this.city.project(this.hole.x, this.hole.y);
    const el = document.createElement('div');
    el.className = 'holeit-popup';
    el.textContent = text;
    el.style.left = `${p.x}px`;
    el.style.top = `${p.y - 30}px`;
    this.overlay.appendChild(el);
    window.setTimeout(() => el.remove(), 1000);
  }
}

function clamp(v: number, lo: number, hi: number) {
  return Math.max(lo, Math.min(hi, v));
}
