import { Engine } from '@babylonjs/core/Engines/engine';
import {
  mission,
  stepText,
  type JetId,
  type MissileId,
  type Mission,
  type Mode,
  type PaintId,
  type UpgradeId,
} from './content';
import { drawMarks, drawRadar, fitCanvas, type Stick } from './hud';
import {
  buyJet,
  buyMissile,
  buyPaint,
  buyUpgrade,
  loadSave,
  saveLoadout,
  upgradeMissile,
  writeSave,
  type JetSave,
} from './meta';
import { JetScene, type Layout } from './scene';
import { JetSim, STEP, clamp, type Grade, type JetState } from './sim';
import { World } from './world';

export type JetPhase = 'hangar' | 'playing' | 'paused' | 'won' | 'over';

export interface JetHud {
  phase: JetPhase;
  save: JetSave;
  mission: Mission;
  state: JetState;
  hp: number;
  maxHp: number;
  hurt: boolean;
  missiles: number;
  missileCap: number;
  /** 0..1, how far the next missile or flare is loaded. */
  missileLoad: number;
  flares: number;
  flareCap: number;
  flareLoad: number;
  credits: number;
  kills: number;
  step: number;
  steps: string[];
  /** Counted things in this step, such as rings or enemies. */
  count: { done: number; of: number } | null;
  /** Health of the carrier while it is under attack. */
  carrier: number | null;
  message: string;
  locked: boolean;
  threat: boolean;
  seen: boolean;
  landing: boolean;
  autoland: boolean;
  grade: Grade | null;
  stars: number;
  bonus: number;
  /** Credits saved at the end of the flight. */
  earned: number;
  cause: string;
}

/** Held down, or pressed once. */
export type Hold = 'fire' | 'boost' | 'brake';
export type Press = 'missile' | 'flares' | 'autoland' | 'launch';

const MAX_STEPS = 8;
/** How slowly the last seconds of a lost jet play. */
const SLOW = 0.34;
const STICK = 52;
const NEAR = 0.45;

export class JetGame {
  private readonly engine: Engine;
  private readonly view: JetScene;
  private sim: JetSim | null = null;
  private phase: JetPhase = 'hangar';
  private save: JetSave = loadSave();
  private n: number;
  private earned = 0;
  private banked = false;
  private overT = 0;
  private acc = 0;
  private last = 0;
  private time = 0;
  private lastHud = 0;
  private slow = 0;
  private quality = 2;
  private gone = false;
  private radar: HTMLCanvasElement | null = null;
  private readonly keys = new Set<string>();
  private readonly held = new Set<Hold>();
  private readonly mouseHeld = new Set<number>();
  private mouse: { x: number; y: number } | null = null;
  /** The mouse steers once it has been to the middle: the Take off button is in a corner. */
  private mouseReady = false;
  private keysUsed = false;
  private stick: (Stick & { id: number }) | null = null;
  private readonly resizeObserver: ResizeObserver;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly marks: HTMLCanvasElement,
    private readonly onHud: (hud: JetHud) => void,
  ) {
    this.engine = new Engine(
      canvas,
      true,
      { stencil: false, preserveDrawingBuffer: false, powerPreference: 'high-performance' },
      false,
    );
    this.engine.setHardwareScalingLevel(1 / Math.min(window.devicePixelRatio || 1, 2));
    this.n = this.save.unlocked;
    this.view = new JetScene(this.engine);
    this.view.setJet(this.save.jet, this.save.paint);
    this.place();
    this.view.resize(this.layout());

    marks.addEventListener('pointerdown', this.onPointerDown);
    marks.addEventListener('pointermove', this.onPointerMove);
    marks.addEventListener('pointerup', this.onPointerUp);
    marks.addEventListener('pointercancel', this.onPointerUp);
    marks.addEventListener('contextmenu', this.onContextMenu);
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onBlur);
    document.addEventListener('visibilitychange', this.onVisibility);
    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(canvas);
    this.emit();
    this.view.whenReady(() => {
      if (!this.gone) this.engine.runRenderLoop(this.frame);
    });
  }

  dispose() {
    this.gone = true;
    this.engine.stopRenderLoop();
    this.resizeObserver.disconnect();
    this.marks.removeEventListener('pointerdown', this.onPointerDown);
    this.marks.removeEventListener('pointermove', this.onPointerMove);
    this.marks.removeEventListener('pointerup', this.onPointerUp);
    this.marks.removeEventListener('pointercancel', this.onPointerUp);
    this.marks.removeEventListener('contextmenu', this.onContextMenu);
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onBlur);
    document.removeEventListener('visibilitychange', this.onVisibility);
    this.view.dispose();
    this.engine.dispose();
  }

  // ── Commands from the screen ───────────────────────────────────────────────

  /** Rolls the jet to the catapult for a mission (default: the one picked in the hangar). */
  start(n = this.n) {
    this.n = Math.max(1, Math.min(this.save.unlocked, Math.floor(n)));
    this.view.setJet(this.save.jet, this.save.paint);
    this.place();
    this.view.reset();
    this.sim = new JetSim({
      seed: (Date.now() ^ Math.floor(Math.random() * 1e9)) >>> 0,
      mission: this.n,
      mode: this.save.mode,
      loadout: saveLoadout(this.save),
    });
    this.phase = 'playing';
    this.earned = 0;
    this.banked = false;
    this.overT = 0;
    this.acc = 0;
    this.letGo();
    this.mouse = null;
    this.mouseReady = this.keysUsed = false;
    this.canvas.focus();
    this.emit();
  }

  next() {
    this.start(this.n + 1);
  }

  /** Back to the hangar, keeping what was earned so far unless told not to. */
  toHangar(keep = true) {
    if (!keep) this.banked = true;
    this.bank();
    this.phase = 'hangar';
    this.sim = null;
    this.letGo();
    this.place();
    this.clearMarks();
    this.emit();
  }

  /** Picks which mission the Start button flies. */
  pick(n: number) {
    if (this.phase !== 'hangar') return;
    this.n = Math.max(1, Math.min(this.save.unlocked, Math.floor(n)));
    this.place();
    this.emit();
  }

  togglePause() {
    if (this.phase === 'playing') {
      this.phase = 'paused';
      this.letGo();
    } else if (this.phase === 'paused') {
      this.phase = 'playing';
      this.last = 0;
    }
    this.emit();
  }

  hold(what: Hold, on: boolean) {
    if (on) this.held.add(what);
    else this.held.delete(what);
  }

  press(what: Press) {
    if (this.phase !== 'playing' || !this.sim) return;
    if (what === 'launch') this.sim.launch();
    else if (what === 'missile') this.sim.fireMissile();
    else if (what === 'flares') this.sim.dropFlares();
    else this.sim.toggleAutoland();
    this.emit();
  }

  /** The small round map is a canvas of its own, so the screen can place it. */
  setRadar(canvas: HTMLCanvasElement | null) {
    this.radar = canvas;
  }

  setMode(mode: Mode) {
    this.shop(() => ((this.save.mode = mode), true));
  }

  setInvert(on: boolean) {
    this.save.invert = on;
    writeSave(this.save);
    this.emit();
  }

  setAutoGun(on: boolean) {
    this.save.autoGun = on;
    writeSave(this.save);
    this.emit();
  }

  /** Shows a jet or paint on deck before it is bought. */
  preview(jet: JetId, paint: PaintId) {
    if (this.phase === 'hangar') this.view.setJet(jet, paint);
  }

  buyJet(id: JetId) {
    this.shop(() => buyJet(this.save, id));
  }

  buyMissile(id: MissileId) {
    this.shop(() => buyMissile(this.save, id));
  }

  upgradeMissile(id: MissileId) {
    this.shop(() => upgradeMissile(this.save, id));
  }

  buyPaint(id: PaintId) {
    this.shop(() => buyPaint(this.save, id));
  }

  buyUpgrade(id: UpgradeId) {
    this.shop(() => buyUpgrade(this.save, id));
  }

  private shop(buy: () => boolean) {
    if (this.phase === 'playing' || this.phase === 'paused') return;
    if (!buy()) return;
    writeSave(this.save);
    this.view.setJet(this.save.jet, this.save.paint);
    this.emit();
  }

  private place() {
    const m = mission(this.n);
    this.view.setPlace(new World(m.map), m.sky);
  }

  // ── Loop ───────────────────────────────────────────────────────────────────

  private readonly frame = () => {
    const now = performance.now();
    const passed = this.last ? (now - this.last) / 1000 : 0;
    const dt = Math.min(0.14, passed);
    this.last = now;
    const sim = this.sim;
    const before = this.phase;
    let shown = this.phase === 'paused' ? 0 : dt;

    if (sim && this.phase === 'playing') {
      this.steer(sim);
      if (sim.state === 'dead') shown *= SLOW;
      this.acc += shown;
      let steps = 0;
      while (this.acc >= STEP && steps < MAX_STEPS) {
        sim.advanceTime(STEP);
        this.acc -= STEP;
        steps++;
      }
      if (steps === MAX_STEPS) this.acc = 0;
      if (sim.state === 'won') this.finish(true);
      else if (sim.state === 'dead' || sim.state === 'lost') {
        this.overT += dt;
        if (this.overT > 3.6) this.finish(false);
      }
    } else if (sim && this.phase !== 'paused') {
      sim.advanceTime(Math.min(STEP, dt));
    }

    this.time += shown;
    this.view.render(sim, shown, this.time, this.phase === 'paused' ? 0 : this.acc);
    if (sim) this.drawHud(sim);
    this.trackPerformance(passed);

    if (this.phase !== before) this.emit();
    else if (now - this.lastHud > 100 && this.phase === 'playing') this.emit();
  };

  private drawHud(sim: JetSim) {
    const c = fitCanvas(this.marks);
    if (c)
      drawMarks(c, {
        sim,
        project: (x, y, z) => this.view.project(x, y, z),
        width: this.marks.clientWidth,
        height: this.marks.clientHeight,
        time: this.time,
        stick: this.stick,
        mouse: this.steering() === 'mouse' ? this.mouse : null,
        hint:
          !this.mouseReady && !this.keysUsed && window.matchMedia('(pointer: fine)').matches
            ? this.reach() * NEAR
            : 0,
      });
    const r = this.radar && fitCanvas(this.radar);
    if (r) drawRadar(r, this.radar!.clientWidth, sim, this.time);
  }

  private clearMarks() {
    this.marks.getContext('2d')?.clearRect(0, 0, this.marks.width, this.marks.height);
  }

  private finish(won: boolean) {
    const sim = this.sim;
    if (!sim) return;
    this.phase = won ? 'won' : 'over';
    if (won) {
      this.save.unlocked = Math.max(this.save.unlocked, this.n + 1);
      this.save.stars[this.n] = Math.max(this.save.stars[this.n] ?? 0, sim.stars);
      this.save.landings++;
    }
    this.bank();
    this.letGo();
    this.clearMarks();
  }

  /** Puts the credits of this flight into the save. Safe to call more than once. */
  private bank() {
    const sim = this.sim;
    if (!sim || this.banked) return;
    this.banked = true;
    this.earned = Math.round(sim.credits) + (sim.state === 'won' ? sim.bonus : 0);
    this.save.credits += this.earned;
    this.save.kills += sim.kills;
    writeSave(this.save);
  }

  /** A device that can't keep up gets a simpler picture, in two steps. */
  private trackPerformance(passed: number) {
    // A single long gap is a tab that was away, not a slow device.
    if (this.quality === 0 || passed === 0 || passed > 2) return;
    // The slower it is, the sooner: 80 frames at 25 a second, only a handful at 3.
    this.slow = passed > 0.034 ? this.slow + (passed / 0.034) ** 1.2 : Math.max(0, this.slow - 1);
    if (this.slow <= 80) return;
    this.slow = 0;
    this.quality--;
    this.view.simplify();
    this.engine.setHardwareScalingLevel(
      this.quality === 1 ? 1 / Math.min(window.devicePixelRatio || 1, 1) : 1.4,
    );
  }

  private layout(): Layout {
    return this.canvas.clientWidth >= this.canvas.clientHeight * 1.05 ? 'wide' : 'tall';
  }

  private resize() {
    this.engine.resize();
    this.view.resize(this.layout());
  }

  private emit() {
    this.lastHud = performance.now();
    const sim = this.sim;
    const p = sim?.player;
    const lo = sim?.lo ?? saveLoadout(this.save);
    const m = sim?.mission ?? mission(this.n);
    const s = sim?.step;
    const left = sim ? sim.alive.length : 0;
    this.onHud({
      phase: this.phase,
      save: {
        ...this.save,
        jets: [...this.save.jets],
        paints: [...this.save.paints],
        missiles: { ...this.save.missiles },
        upgrades: { ...this.save.upgrades },
        stars: { ...this.save.stars },
      },
      mission: m,
      state: sim?.state ?? 'deck',
      hp: p ? Math.max(0, p.hp) : lo.maxHp,
      maxHp: lo.maxHp,
      hurt: (p?.hurt ?? 0) > 0,
      missiles: p?.missiles ?? lo.missileCap,
      missileCap: lo.missileCap,
      missileLoad: p ? p.missileT / lo.missileReload : 0,
      flares: p?.flares ?? lo.flareCap,
      flareCap: lo.flareCap,
      flareLoad: p ? p.flareT / lo.flareReload : 0,
      credits: Math.round(sim?.credits ?? 0),
      kills: sim?.kills ?? 0,
      step: sim?.stepIndex ?? 0,
      steps: m.steps.map(stepText),
      count:
        !sim || !s
          ? null
          : s.kind === 'rings'
            ? { done: sim.ring, of: s.points.length }
            : s.kind === 'fight' && sim.groupSize > 0
              ? { done: sim.groupSize - left, of: sim.groupSize }
              : null,
      carrier: sim && s?.kind === 'fight' && s.carrier ? sim.carrierHp / 100 : null,
      message: sim && sim.messageT > 0 ? sim.message : '',
      locked: (sim?.lock ?? 0) >= 1,
      threat: (sim?.threat()?.dist ?? Infinity) < 600,
      seen: sim?.seen ?? false,
      landing: sim?.state === 'flying' && s?.kind === 'land',
      autoland: sim?.autoland ?? false,
      grade: sim?.grade ?? null,
      stars: sim?.stars ?? 0,
      bonus: sim?.state === 'won' ? sim.bonus : 0,
      earned: this.earned,
      cause: sim?.cause ?? '',
    });
  }

  // ── Input ──────────────────────────────────────────────────────────────────

  private down(...names: string[]) {
    return names.some((k) => this.keys.has(k));
  }

  /** The device that steers right now: keys win over a thumb, a thumb over the mouse. */
  private steering(): 'keys' | 'stick' | 'mouse' | 'none' {
    if (this.down('w', 'a', 's', 'd', 'arrowup', 'arrowleft', 'arrowdown', 'arrowright'))
      return 'keys';
    return this.stick ? 'stick' : this.mouse ? 'mouse' : 'none';
  }

  /** How far from the middle the mouse gives full stick. */
  private reach() {
    return Math.min(this.marks.clientWidth, this.marks.clientHeight) * 0.36;
  }

  private steer(sim: JetSim) {
    const { input } = sim;
    let x = 0;
    let y = 0;
    const by = this.steering();
    if (by === 'keys') {
      x = Number(this.down('d', 'arrowright')) - Number(this.down('a', 'arrowleft'));
      y = Number(this.down('w', 'arrowup')) - Number(this.down('s', 'arrowdown'));
    } else if (by === 'stick') {
      x = this.stick!.dx / STICK;
      y = -this.stick!.dy / STICK;
    } else if (by === 'mouse') {
      const reach = this.reach();
      x = soft(this.mouse!.x / reach);
      y = soft(-this.mouse!.y / reach);
    }
    input.turn = clamp(x, -1, 1);
    input.climb = clamp(this.save.invert ? -y : y, -1, 1);
    input.fire = this.down(' ') || this.held.has('fire') || this.mouseHeld.has(0);
    input.boost = this.down('shift') || this.held.has('boost');
    input.brake = this.down('x', 'c') || this.held.has('brake');
    input.autoGun = this.save.autoGun;
  }

  private letGo() {
    this.keys.clear();
    this.held.clear();
    this.mouseHeld.clear();
    this.stick = null;
  }

  private at(e: PointerEvent) {
    const r = this.marks.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top, w: r.width, h: r.height };
  }

  private readonly onPointerDown = (e: PointerEvent) => {
    if (this.phase !== 'playing' || !this.sim) return;
    if (this.sim.state === 'deck') {
      this.press('launch');
      return;
    }
    if (e.pointerType === 'mouse') {
      if (e.button === 2) this.press('missile');
      else this.mouseHeld.add(e.button);
      return;
    }
    if (this.stick) return;
    const p = this.at(e);
    this.marks.setPointerCapture(e.pointerId);
    this.stick = { id: e.pointerId, x: p.x, y: p.y, dx: 0, dy: 0 };
  };

  private readonly onPointerMove = (e: PointerEvent) => {
    if (this.phase !== 'playing') return;
    const p = this.at(e);
    if (e.pointerType === 'mouse') {
      const mouse = { x: p.x - p.w / 2, y: p.y - p.h / 2 };
      if (Math.hypot(mouse.x, mouse.y) < this.reach() * NEAR) this.mouseReady = true;
      if (this.mouseReady) this.mouse = mouse;
      return;
    }
    const s = this.stick;
    if (!s || s.id !== e.pointerId) return;
    const dx = p.x - s.x;
    const dy = p.y - s.y;
    const d = Math.hypot(dx, dy);
    const k = d > STICK ? STICK / d : 1;
    s.dx = dx * k;
    s.dy = dy * k;
    // The base follows a thumb that wanders off.
    if (d > STICK * 1.5) {
      s.x = p.x - s.dx * 1.5;
      s.y = p.y - s.dy * 1.5;
    }
  };

  private readonly onPointerUp = (e: PointerEvent) => {
    if (e.pointerType === 'mouse') this.mouseHeld.delete(e.button);
    else if (this.stick?.id === e.pointerId) this.stick = null;
  };

  private readonly onContextMenu = (e: Event) => e.preventDefault();

  private readonly onKeyDown = (e: KeyboardEvent) => {
    const k = e.key.toLowerCase();
    if (k === 'escape' || k === 'p') {
      if (!e.repeat) this.togglePause();
      return;
    }
    if (this.phase !== 'playing' || !this.sim || e.ctrlKey || e.metaKey || e.altKey) return;
    if (k === ' ' || k.startsWith('arrow')) e.preventDefault();
    if ('wasd'.includes(k) || k.startsWith('arrow')) {
      this.mouse = null;
      this.mouseReady = false;
      this.keysUsed = true;
    }
    this.keys.add(k);
    if (e.repeat) return;
    if (this.sim.state === 'deck' && (k === ' ' || k === 'enter')) this.press('launch');
    else if (k === 'f' || k === 'e') this.press('missile');
    else if (k === 'r' || k === 'q') this.press('flares');
    else if (k === 'l') this.press('autoland');
  };

  private readonly onKeyUp = (e: KeyboardEvent) => {
    this.keys.delete(e.key.toLowerCase());
  };

  private readonly onBlur = () => this.letGo();

  private readonly onVisibility = () => {
    if (document.hidden && this.phase === 'playing') this.togglePause();
  };
}

/** A calm middle and a full edge. */
function soft(v: number): number {
  const a = Math.max(0, Math.abs(v) - 0.05) / 0.95;
  return Math.sign(v) * Math.min(1, a ** 1.35);
}
