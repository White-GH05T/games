import {
  COSTUMES,
  STARTERS,
  type BoostId,
  type CostumeId,
  weaponStats,
  type Difficulty,
  type ForgeId,
  type StatId,
  type WeaponId,
} from './content';
import {
  buyArmory,
  buyForge,
  loadSave,
  loadout,
  startingStats,
  toggleBench,
  wearCostume,
  writeSave,
  type StickySave,
} from './meta';
import { StickyRenderer, type Quality } from './render';
import { STEP, World, type Choice, type Treasure } from './world';

export type StickyPhase =
  | 'ready'
  | 'playing'
  | 'paused'
  | 'levelup'
  | 'treasure'
  /** The fatal hit, replayed in slow motion before the results. */
  | 'dying'
  | 'over';

/** Real seconds the slow-motion death lasts. */
export const DEATH_TIME = 3;

export interface StickyHud {
  phase: StickyPhase;
  hp: number;
  maxHp: number;
  xp: number;
  xpNeeded: number;
  level: number;
  time: number;
  kills: number;
  /** Gold picked up this run. */
  gold: number;
  weapons: { id: WeaponId; level: number; cooldown: number }[];
  statLevels: Record<StatId, number>;
  choices: Choice[] | null;
  /** Every skill, upgrade, stat and booster on offer at this level-up (null otherwise). */
  allChoices: Choice[] | null;
  /** Boosters taken this run. */
  boosts: Record<BoostId, number>;
  treasure: Treasure | null;
  /** Boss health 0..1, or null when no boss is on the field. */
  boss: number | null;
  /** 0..1, how charged the dash is. */
  dash: number;
  save: StickySave;
  /** Gold banked at the end of the last run. */
  earned: number;
  /** Gold this run would bank if it ended now (mode bonus included). */
  runValue: number;
  newBest: boolean;
  revived: boolean;
  /** The mode of the run on screen (or the last one). */
  difficulty: Difficulty;
  /** Hits the Guardian Barrier can block right now, and at most. */
  barrier: number;
  barrierMax: number;
  enemies: number;
  quality: Quality;
  /** What killed the fighter in the last run, e.g. "Slashed by a Samurai". */
  killer: string | null;
  killerColor: string;
}

const MAX_STEPS_PER_FRAME = 4;

export class StickyGame {
  private world: World;
  private readonly renderer: StickyRenderer;
  private readonly ctx: CanvasRenderingContext2D;
  private phase: StickyPhase = 'ready';
  private save: StickySave = loadSave();
  private earned = 0;
  private newBest = false;
  /** The run's gold, kills and time are already in the save. */
  private banked = false;
  /** Real seconds into the slow-motion death. */
  private dyingT = 0;
  /** The player chose to quit without saving: nothing is banked on the way out. */
  private discarded = false;
  private raf = 0;
  private last = 0;
  private acc = 0;
  private time = 0;
  private camX = 0;
  private camY = 0;
  private zoom = 1;
  private w = 1;
  private h = 1;
  private lastHud = 0;
  private frameMs = 16;
  private slowFrames = 0;
  private fastFrames = 0;
  private readonly keys = new Set<string>();
  private stick: { id: number; ox: number; oy: number; x: number; y: number } | null = null;
  private readonly stickEl: HTMLDivElement;
  private readonly knobEl: HTMLDivElement;
  private readonly resizeObserver: ResizeObserver;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly onHud: (hud: StickyHud) => void,
  ) {
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) throw new Error('Canvas 2D is not available');
    this.ctx = ctx;
    this.renderer = new StickyRenderer(ctx);
    this.renderer.costume = COSTUMES[this.save.costume];
    this.world = this.newWorld();

    // On-screen joystick, shown wherever a finger (or mouse) goes down.
    this.stickEl = document.createElement('div');
    this.stickEl.className = 'sticky-stick';
    this.knobEl = document.createElement('div');
    this.knobEl.className = 'sticky-knob';
    this.stickEl.appendChild(this.knobEl);
    canvas.parentElement?.appendChild(this.stickEl);

    canvas.addEventListener('pointerdown', this.onPointerDown);
    canvas.addEventListener('pointermove', this.onPointerMove);
    canvas.addEventListener('pointerup', this.onPointerUp);
    canvas.addEventListener('pointercancel', this.onPointerUp);
    canvas.addEventListener('contextmenu', this.onContextMenu);
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onBlur);
    window.addEventListener('pagehide', this.onPageHide);
    document.addEventListener('visibilitychange', this.onVisibility);
    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(canvas);
    this.resize();
    this.emit(true);
    this.raf = requestAnimationFrame(this.frame);
  }

  dispose() {
    // Leaving mid-run another way (the browser's Back button): keep what was earned.
    this.onPageHide();
    cancelAnimationFrame(this.raf);
    this.resizeObserver.disconnect();
    this.canvas.removeEventListener('pointerdown', this.onPointerDown);
    this.canvas.removeEventListener('pointermove', this.onPointerMove);
    this.canvas.removeEventListener('pointerup', this.onPointerUp);
    this.canvas.removeEventListener('pointercancel', this.onPointerUp);
    this.canvas.removeEventListener('contextmenu', this.onContextMenu);
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onBlur);
    window.removeEventListener('pagehide', this.onPageHide);
    document.removeEventListener('visibilitychange', this.onVisibility);
    this.stickEl.remove();
  }

  // ── Commands from the screen ───────────────────────────────────────────────

  start() {
    this.world = this.newWorld();
    this.camX = 0;
    this.camY = 0;
    this.acc = 0;
    this.earned = 0;
    this.newBest = false;
    this.banked = false;
    this.discarded = false;
    this.dyingT = 0;
    this.phase = 'playing';
    this.canvas.focus();
    this.emit(true);
  }

  /** Whether a run is under way (fighting, paused or picking a power-up). */
  inRun() {
    return this.phase !== 'ready' && this.phase !== 'over';
  }

  /** Pauses a fight in progress; returns true if it was running. */
  pause(): boolean {
    if (this.phase !== 'playing') return false;
    this.togglePause();
    return true;
  }

  /** Ends the run early and banks its gold, kills and time. */
  saveAndQuit() {
    if (!this.inRun()) return;
    this.bank();
    this.phase = 'over';
    this.emit(true);
  }

  /** Ends the run early without banking anything. */
  discardRun() {
    if (!this.inRun()) return;
    this.discarded = true;
    this.phase = 'over';
    this.emit(true);
  }

  togglePause() {
    if (this.phase === 'playing') this.phase = 'paused';
    else if (this.phase === 'paused') {
      this.phase = 'playing';
      this.last = 0;
    }
    this.emit(true);
  }

  choose(index: number) {
    if (this.phase !== 'levelup') return;
    this.world.choose(index);
    this.afterChoice();
  }

  /** Takes any skill from the full list instead of one of the three cards. */
  chooseAny(choice: Choice) {
    if (this.phase !== 'levelup') return;
    this.world.chooseAny(choice);
    this.afterChoice();
  }

  claimTreasure() {
    if (this.phase !== 'treasure') return;
    this.world.claimTreasure();
    this.afterChoice();
  }

  dash() {
    if (this.phase === 'playing') this.world.dash();
  }

  /** Picks the mode for the next run (only between runs). */
  setDifficulty(difficulty: Difficulty) {
    if (this.phase !== 'ready' && this.phase !== 'over') return;
    this.save.difficulty = difficulty;
    writeSave(this.save);
    this.emit(true);
  }

  /** Picks the melee weapon the next run starts with (only between runs). */
  setStarter(id: WeaponId) {
    if (this.phase !== 'ready' && this.phase !== 'over') return;
    if (!STARTERS.includes(id)) return;
    this.save.starter = id;
    writeSave(this.save);
    this.emit(true);
  }

  buy(id: ForgeId) {
    if (this.phase === 'playing') return;
    if (buyForge(this.save, id)) {
      writeSave(this.save);
      this.emit(true);
    }
  }

  /** Puts on a costume, buying it first if it is new (only between runs). */
  wear(id: CostumeId) {
    if (this.inRun()) return;
    if (wearCostume(this.save, id)) {
      this.renderer.costume = COSTUMES[this.save.costume];
      writeSave(this.save);
      this.emit(true);
    }
  }

  /** Buys a skill in the Armory or raises its starting level (only between runs). */
  upgradeSkill(id: WeaponId) {
    if (this.inRun()) return;
    if (buyArmory(this.save, id)) {
      writeSave(this.save);
      this.emit(true);
    }
  }

  /** Leaves a bought skill out of runs, or takes it again (only between runs). */
  toggleSkill(id: WeaponId) {
    if (this.inRun()) return;
    toggleBench(this.save, id);
    writeSave(this.save);
    this.emit(true);
  }

  // ── Internals ──────────────────────────────────────────────────────────────

  private newWorld() {
    const world = new World({
      seed: (Date.now() ^ Math.floor(Math.random() * 1e9)) >>> 0,
      stats: startingStats(this.save),
      revive: this.save.forge.revive > 0,
      difficulty: this.save.difficulty,
      starter: this.save.starter,
      boosts: this.save.forge.aegis > 0 ? ['barrier'] : [],
      loadout: loadout(this.save),
    });
    this.applyView(world);
    return world;
  }

  private afterChoice() {
    this.last = 0;
    // More level-ups may be queued; the world rolls them on its next step.
    this.world.step(0);
    this.syncPhase();
    this.emit(true);
  }

  private syncPhase() {
    const w = this.world;
    if (w.dead) {
      if (this.phase !== 'over' && this.phase !== 'dying') this.startDying();
      return;
    }
    if (w.treasure) this.phase = 'treasure';
    else if (w.choices) this.phase = 'levelup';
    else if (this.phase === 'levelup' || this.phase === 'treasure') this.phase = 'playing';
  }

  /** The fatal hit: play it out in slow motion so it's clear what happened. */
  private startDying() {
    this.phase = 'dying';
    this.dyingT = 0;
    this.acc = 0;
    this.stick = null;
    this.keys.clear();
    this.stickEl.style.display = 'none';
  }

  private finishRun() {
    this.phase = 'over';
    this.bank();
    this.stick = null;
    this.stickEl.style.display = 'none';
  }

  /** Gold the run pays out: what was picked up, plus time and kills; harder modes pay more. */
  private runValue() {
    const w = this.world;
    return Math.round((w.gold + Math.floor(w.t / 6) + Math.floor(w.kills / 20)) * w.mode.gold);
  }

  /** Puts the run's gold, kills and time into the save (once per run). */
  private bank() {
    if (this.banked) return;
    this.banked = true;
    const w = this.world;
    this.earned = this.runValue();
    this.save.gold += this.earned;
    const best = this.save.best[w.difficulty];
    this.newBest = w.t > best.time;
    best.time = Math.max(best.time, w.t);
    best.kills = Math.max(best.kills, w.kills);
    writeSave(this.save);
  }

  /** The page is closing or the screen is going away mid-run: keep what was earned. */
  private readonly onPageHide = () => {
    if (this.inRun() && !this.discarded && this.world.t > 0) this.bank();
  };

  private readonly frame = (now: number) => {
    this.raf = requestAnimationFrame(this.frame);
    const dt = this.last ? Math.min(0.1, (now - this.last) / 1000) : 0;
    this.last = now;
    this.time += dt;
    const t0 = performance.now();

    const phaseBefore = this.phase;
    if (this.phase === 'playing') {
      this.readInput();
      this.acc += dt;
      let steps = 0;
      while (this.acc >= STEP && steps < MAX_STEPS_PER_FRAME) {
        this.world.step(STEP);
        this.acc -= STEP;
        steps++;
        if (this.world.paused) break;
      }
      // If the device can't keep up, slow the game down instead of piling up work.
      if (steps === MAX_STEPS_PER_FRAME) this.acc = 0;
      this.syncPhase();
    } else if (this.phase === 'dying') {
      this.dyingT += dt;
      // Very slow at first, so the killing blow can be seen, then easing back toward normal.
      const speed = this.dyingT < 1.7 ? 0.14 : 0.14 + (this.dyingT - 1.7) * 0.45;
      this.acc += dt * speed;
      while (this.acc >= STEP) {
        this.world.stepDeath(STEP);
        this.acc -= STEP;
      }
      if (this.dyingT >= DEATH_TIME) this.finishRun();
    }
    const p = this.world.player;
    let fx = p.x;
    let fy = p.y - 20;
    let zoom = this.zoom;
    const k = this.world.killer;
    if (this.phase === 'dying' || (this.phase === 'over' && k)) {
      // Death cam: frame the fighter and the killer together, and move in close.
      if (k && Math.hypot(k.x - p.x, k.y - p.y) < 320) {
        fx = (p.x + k.x) / 2;
        fy = (p.y + k.y) / 2 - 20;
      }
      const u = this.phase === 'over' ? 1 : Math.min(1, this.dyingT / 0.45);
      zoom *= 1 + 0.7 * (1 - (1 - u) * (1 - u));
    }
    const follow = Math.min(1, dt * (this.phase === 'dying' ? 5 : 8));
    this.camX += (fx - this.camX) * follow;
    this.camY += (fy - this.camY) * follow;
    this.renderer.draw(this.world, this.camX, this.camY, zoom, this.time);

    this.trackPerformance(performance.now() - t0, dt);
    if (this.phase !== phaseBefore) this.emit(true);
    else if (now - this.lastHud > 100) this.emit(false);
  };

  /** Drops to a lighter look when frames run long, and comes back when there is room. */
  private trackPerformance(workMs: number, dt: number) {
    const frameMs = Math.max(workMs, dt * 1000);
    this.frameMs = this.frameMs * 0.95 + frameMs * 0.05;
    if (this.renderer.quality === 'high') {
      this.slowFrames = this.frameMs > 24 ? this.slowFrames + 1 : 0;
      if (this.slowFrames > 90) this.setQuality('low');
    } else {
      this.fastFrames = this.frameMs < 13 ? this.fastFrames + 1 : 0;
      if (this.fastFrames > 600) this.setQuality('high');
    }
  }

  private setQuality(q: Quality) {
    this.renderer.quality = q;
    this.slowFrames = 0;
    this.fastFrames = 0;
    this.world.particleScale = q === 'high' ? 1 : 0.4;
    this.resize();
  }

  private resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, this.renderer.quality === 'high' ? 2 : 1);
    this.w = Math.max(1, this.canvas.clientWidth);
    this.h = Math.max(1, this.canvas.clientHeight);
    this.canvas.width = Math.round(this.w * dpr);
    this.canvas.height = Math.round(this.h * dpr);
    // Small screens zoom out a little so the horde is visible coming in.
    this.zoom = Math.max(0.62, Math.min(1.3, Math.min(this.w, this.h) / 640));
    this.renderer.resize(this.w, this.h, dpr);
    this.applyView(this.world);
  }

  private applyView(world: World) {
    world.viewR = Math.hypot(this.w / 2 / this.zoom, this.h / 2 / this.zoom);
    world.particleScale = this.renderer?.quality === 'low' ? 0.4 : 1;
  }

  private emit(force: boolean) {
    this.lastHud = performance.now();
    if (!force && this.phase !== 'playing') return;
    const w = this.world;
    const boss = w.boss && !w.boss.dead ? Math.max(0, w.boss.hp / w.boss.maxHp) : null;
    this.onHud({
      phase: this.phase,
      hp: Math.max(0, w.player.hp),
      maxHp: w.stats.maxHp,
      xp: w.xp,
      xpNeeded: w.xpNeeded,
      level: w.level,
      time: w.t,
      kills: w.kills,
      gold: w.gold,
      weapons: w.weapons.map((x) => ({
        id: x.id,
        level: x.level,
        cooldown: weaponStats(x.id, x.level).cooldown,
      })),
      statLevels: { ...w.statLevels },
      choices: w.choices,
      allChoices: this.phase === 'levelup' && w.choices ? w.allChoices() : null,
      boosts: { ...w.boostLevels },
      treasure: w.treasure,
      boss,
      dash: 1 - w.player.dashCd / 2.2,
      save: {
        ...this.save,
        forge: { ...this.save.forge },
        best: structuredClone(this.save.best),
        costumes: [...this.save.costumes],
        armory: { ...this.save.armory },
        benched: [...this.save.benched],
      },
      difficulty: w.difficulty,
      barrier: w.player.barrier,
      barrierMax: w.stats.barrier,
      earned: this.earned,
      runValue: this.banked ? this.earned : this.runValue(),
      newBest: this.newBest,
      revived: w.revived,
      enemies: w.enemyCount,
      quality: this.renderer.quality,
      killer: w.killer?.cause ?? null,
      killerColor: w.killer?.color ?? '#ff4fa3',
    });
  }

  // ── Input ──────────────────────────────────────────────────────────────────

  private readInput() {
    let x = 0;
    let y = 0;
    if (this.keys.has('a') || this.keys.has('arrowleft')) x -= 1;
    if (this.keys.has('d') || this.keys.has('arrowright')) x += 1;
    if (this.keys.has('w') || this.keys.has('arrowup')) y -= 1;
    if (this.keys.has('s') || this.keys.has('arrowdown')) y += 1;
    if (this.stick) {
      const dx = this.stick.x - this.stick.ox;
      const dy = this.stick.y - this.stick.oy;
      const len = Math.hypot(dx, dy);
      if (len > 6) {
        const k = Math.min(1, len / 55) / len;
        x += dx * k;
        y += dy * k;
      }
    }
    this.world.player.moveX = x;
    this.world.player.moveY = y;
  }

  /** The mouse buttons held at the last pointer event, to spot a right button going down. */
  private mouseButtons = 0;

  private readonly onPointerDown = (e: PointerEvent) => {
    if (this.phase !== 'playing') return;
    // Dash: a second finger on a touch screen, or the right mouse button (alone or with left).
    if (e.pointerType === 'mouse') {
      const pressedRight = (e.buttons & 2) !== 0 && (this.mouseButtons & 2) === 0;
      this.mouseButtons = e.buttons;
      if (pressedRight) {
        this.world.dash();
        if (e.button === 2) return;
      }
    } else if (this.stick && e.pointerId !== this.stick.id) {
      this.world.dash();
      return;
    }
    if (this.stick) return;
    this.canvas.setPointerCapture(e.pointerId);
    const rect = this.canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    this.stick = { id: e.pointerId, ox: x, oy: y, x, y };
    this.stickEl.style.display = 'block';
    this.stickEl.style.transform = `translate(${x}px, ${y}px)`;
    this.knobEl.style.transform = 'translate(0px, 0px)';
  };

  private readonly onPointerMove = (e: PointerEvent) => {
    // A second mouse button pressed during a drag arrives as a move, not a down.
    if (e.pointerType === 'mouse') {
      if (this.phase === 'playing' && (e.buttons & 2) !== 0 && (this.mouseButtons & 2) === 0)
        this.world.dash();
      this.mouseButtons = e.buttons;
    }
    if (!this.stick || e.pointerId !== this.stick.id) return;
    const rect = this.canvas.getBoundingClientRect();
    this.stick.x = e.clientX - rect.left;
    this.stick.y = e.clientY - rect.top;
    const dx = this.stick.x - this.stick.ox;
    const dy = this.stick.y - this.stick.oy;
    const len = Math.hypot(dx, dy);
    const k = len > 55 ? 55 / len : 1;
    this.knobEl.style.transform = `translate(${dx * k}px, ${dy * k}px)`;
  };

  private readonly onPointerUp = (e: PointerEvent) => {
    if (e.pointerType === 'mouse') this.mouseButtons = e.buttons;
    if (!this.stick || e.pointerId !== this.stick.id) return;
    this.stick = null;
    this.stickEl.style.display = 'none';
  };

  /** Right-click dashes, so the browser's menu must not open over the arena. */
  private readonly onContextMenu = (e: Event) => e.preventDefault();

  private readonly onKeyDown = (e: KeyboardEvent) => {
    const k = e.key.toLowerCase();
    if (['w', 'a', 's', 'd', 'arrowleft', 'arrowright', 'arrowup', 'arrowdown'].includes(k)) {
      if (this.phase === 'playing') e.preventDefault();
      this.keys.add(k);
    } else if ((k === ' ' || k === 'shift') && this.phase === 'playing') {
      e.preventDefault();
      this.world.dash();
    } else if (k === 'escape' || k === 'p') {
      this.togglePause();
    }
  };

  private readonly onKeyUp = (e: KeyboardEvent) => {
    this.keys.delete(e.key.toLowerCase());
  };

  private readonly onBlur = () => {
    this.keys.clear();
    this.stick = null;
    this.stickEl.style.display = 'none';
  };

  private readonly onVisibility = () => {
    if (document.hidden && this.phase === 'playing') this.togglePause();
  };
}
