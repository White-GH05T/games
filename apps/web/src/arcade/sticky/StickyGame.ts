import {
  PLAYER_COLORS,
  STARTERS,
  costumeLook,
  type CostumeId,
  weaponStats,
  type Difficulty,
  type ForgeId,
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
import { REVIVE_TIME, STEP, World, type Choice, type Treasure } from './world';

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

/** What the screen shows about one fighter. */
export interface FighterHud {
  hp: number;
  maxHp: number;
  /** Knocked out, waiting for the partner (co-op). */
  down: boolean;
  /** 0..1, how far along the partner is with helping them up. */
  revive: number;
  weapons: { id: WeaponId; level: number; cooldown: number }[];
  /** 0..1, how charged the dash is. */
  dash: number;
  /** Hits the Guardian Barrier can block right now, and at most. */
  barrier: number;
  barrierMax: number;
}

export interface StickyHud {
  phase: StickyPhase;
  /** One entry when playing alone, two in co-op. */
  fighters: FighterHud[];
  xp: number;
  xpNeeded: number;
  level: number;
  time: number;
  kills: number;
  /** Gold picked up this run. */
  gold: number;
  choices: Choice[] | null;
  /** Whose turn it is to pick a card (0 or 1). */
  choosing: number;
  /** Every skill, upgrade, stat and booster on offer at this level-up (null otherwise). */
  allChoices: Choice[] | null;
  treasure: Treasure | null;
  /** Boss health 0..1, or null when no boss is on the field. */
  boss: number | null;
  save: StickySave;
  /** Gold banked at the end of the last run. */
  earned: number;
  /** Gold this run would bank if it ended now (mode bonus included). */
  runValue: number;
  newBest: boolean;
  revived: boolean;
  /** The mode of the run on screen (or the last one). */
  difficulty: Difficulty;
  enemies: number;
  quality: Quality;
  /** What killed the fighter in the last run, e.g. "Slashed by a Samurai". */
  killer: string | null;
  killerColor: string;
}

const MAX_STEPS_PER_FRAME = 4;
/** Co-op: screen pixels kept clear around the two fighters (more above, for the bars). */
const EDGE_X = 150;
const EDGE_Y = 240;

/** An on-screen joystick: where the finger went down, and where it is now. */
interface Stick {
  id: number;
  ox: number;
  oy: number;
  x: number;
  y: number;
}

/** One player's joystick and the elements that show it. */
class StickView {
  touch: Stick | null = null;
  private readonly ring = document.createElement('div');
  private readonly knob = document.createElement('div');

  constructor(parent: HTMLElement | null) {
    this.ring.className = 'sticky-stick';
    this.knob.className = 'sticky-knob';
    this.ring.appendChild(this.knob);
    parent?.appendChild(this.ring);
  }

  /** Shows it in a player's colour, or the usual look for null. */
  tint(color: string | null) {
    this.ring.style.borderColor = color ? `${color}aa` : '';
    this.ring.style.background = color ? `${color}26` : '';
    this.ring.style.boxShadow = color ? `0 0 24px ${color}66` : '';
    this.knob.style.background = color ?? '';
    this.knob.style.boxShadow = color ? `0 0 16px ${color}` : '';
  }

  press(id: number, x: number, y: number) {
    this.touch = { id, ox: x, oy: y, x, y };
    this.ring.style.display = 'block';
    this.ring.style.transform = `translate(${x}px, ${y}px)`;
    this.knob.style.transform = 'translate(0px, 0px)';
  }

  move(x: number, y: number) {
    const t = this.touch;
    if (!t) return;
    t.x = x;
    t.y = y;
    const dx = x - t.ox;
    const dy = y - t.oy;
    const len = Math.hypot(dx, dy);
    const k = len > 55 ? 55 / len : 1;
    this.knob.style.transform = `translate(${dx * k}px, ${dy * k}px)`;
  }

  release() {
    this.touch = null;
    this.ring.style.display = 'none';
  }

  /** Which way it is pushed, up to 1 in length. */
  direction(): { x: number; y: number } {
    const t = this.touch;
    if (!t) return { x: 0, y: 0 };
    const dx = t.x - t.ox;
    const dy = t.y - t.oy;
    const len = Math.hypot(dx, dy);
    if (len <= 6) return { x: 0, y: 0 };
    const k = Math.min(1, len / 55) / len;
    return { x: dx * k, y: dy * k };
  }

  remove() {
    this.ring.remove();
  }
}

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
  /** When a level-up card was last picked. */
  private lastPick = 0;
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
  /** The usual zoom for this screen, and the one in use: co-op pulls back to fit both. */
  private zoom = 1;
  private viewZoom = 1;
  private w = 1;
  private h = 1;
  private lastHud = 0;
  private frameMs = 16;
  private slowFrames = 0;
  private fastFrames = 0;
  private readonly keys = new Set<string>();
  private readonly sticks: StickView[];
  private readonly resizeObserver: ResizeObserver;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly onHud: (hud: StickyHud) => void,
  ) {
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) throw new Error('Canvas 2D is not available');
    this.ctx = ctx;
    this.renderer = new StickyRenderer(ctx);
    this.dress();
    this.world = this.newWorld();

    // On-screen joysticks, shown wherever a finger (or mouse) goes down.
    this.sticks = [new StickView(canvas.parentElement), new StickView(canvas.parentElement)];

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
    for (const s of this.sticks) s.remove();
  }

  // ── Commands from the screen ───────────────────────────────────────────────

  start() {
    this.world = this.newWorld();
    this.camX = 0;
    this.camY = 0;
    this.viewZoom = this.zoom;
    for (const [i, s] of this.sticks.entries())
      s.tint(this.world.coop ? (PLAYER_COLORS[i] ?? null) : null);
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
    if (this.phase !== 'levelup' || this.tooSoon()) return;
    this.world.choose(index);
    this.afterChoice();
  }

  /** Co-op: a double tap on one player's card must not also pick for the other. */
  private tooSoon() {
    const now = performance.now();
    if (this.world.coop && now - this.lastPick < 300) return true;
    this.lastPick = now;
    return false;
  }

  /** Takes any skill from the full list instead of one of the three cards. */
  chooseAny(choice: Choice) {
    if (this.phase !== 'levelup' || this.tooSoon()) return;
    this.world.chooseAny(choice);
    this.afterChoice();
  }

  claimTreasure() {
    if (this.phase !== 'treasure') return;
    this.world.claimTreasure();
    this.afterChoice();
  }

  dash(player = 0) {
    if (this.phase === 'playing') this.world.dash(player);
  }

  /** One fighter, or two on this device (only between runs). */
  setPlayers(players: 1 | 2) {
    if (this.inRun()) return;
    this.save.players = players;
    writeSave(this.save);
    this.emit(true);
  }

  /** Picks the mode for the next run (only between runs). */
  setDifficulty(difficulty: Difficulty) {
    if (this.phase !== 'ready' && this.phase !== 'over') return;
    this.save.difficulty = difficulty;
    writeSave(this.save);
    this.emit(true);
  }

  /** Picks the melee weapon the next run starts with (only between runs). */
  setStarter(id: WeaponId, player = 0) {
    if (this.phase !== 'ready' && this.phase !== 'over') return;
    if (!STARTERS.includes(id)) return;
    if (player === 1) this.save.starter2 = id;
    else this.save.starter = id;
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
  wear(id: CostumeId, player = 0) {
    if (this.inRun()) return;
    if (wearCostume(this.save, id, player)) {
      this.dress();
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

  private dress() {
    this.renderer.costumes = [
      costumeLook(this.save.costume, 0),
      costumeLook(this.save.costume2, 1),
    ];
  }

  private newWorld() {
    const world = new World({
      seed: (Date.now() ^ Math.floor(Math.random() * 1e9)) >>> 0,
      stats: startingStats(this.save),
      revive: this.save.forge.revive > 0,
      difficulty: this.save.difficulty,
      starter: this.save.starter,
      boosts: this.save.forge.aegis > 0 ? ['barrier'] : [],
      loadout: loadout(this.save),
      partner: this.save.players === 2 ? { starter: this.save.starter2 } : undefined,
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
    this.letGo();
  }

  private finishRun() {
    this.phase = 'over';
    this.bank();
    this.letGo();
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
    const best = (w.coop ? this.save.bestCoop : this.save.best)[w.difficulty];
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
    // Alone the camera is on the fighter; in co-op it is between the two, pulled back to fit.
    const c = this.world.centre();
    let fx = c.x;
    // The co-op bars are taller, so the two are framed a little lower on the screen.
    let fy = c.y - 20 - (this.world.coop ? 35 / this.viewZoom : 0);
    this.viewZoom += (this.wantedZoom() - this.viewZoom) * Math.min(1, dt * 4);
    let zoom = this.viewZoom;
    const p = this.world.player;
    const k = this.world.killer;
    if (this.phase === 'dying' || (this.phase === 'over' && k)) {
      // Death cam: frame the fighter and the killer together, and move in close.
      fx = p.x;
      fy = p.y - 20;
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

  /** The furthest co-op may zoom out. */
  private minZoom() {
    return Math.min(this.zoom, Math.max(0.5, this.zoom * 0.7));
  }

  /** How far to zoom so that everyone who can still move is on screen. */
  private wantedZoom() {
    const up = this.world.fighters.filter((f) => !f.down).map((f) => f.player);
    const [a, b] = up;
    if (!a || !b) return this.zoom;
    const fit = Math.min(
      (this.w - EDGE_X) / Math.max(1, Math.abs(a.x - b.x)),
      (this.h - EDGE_Y) / Math.max(1, Math.abs(a.y - b.y)),
    );
    return Math.max(this.minZoom(), Math.min(this.zoom, fit));
  }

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
    if (!this.world?.coop) this.viewZoom = this.zoom;
    this.renderer.resize(this.w, this.h, dpr);
    this.applyView(this.world);
  }

  private applyView(world: World) {
    // Co-op can pull back, so the horde must appear beyond the widest view.
    const zoom = world.coop ? this.minZoom() : this.zoom;
    world.viewR = Math.hypot(this.w / 2 / zoom, this.h / 2 / zoom);
    world.leashX = Math.max(180, (this.w - EDGE_X) / zoom);
    world.leashY = Math.max(180, (this.h - EDGE_Y) / zoom);
    world.particleScale = this.renderer?.quality === 'low' ? 0.4 : 1;
  }

  private emit(force: boolean) {
    this.lastHud = performance.now();
    if (!force && this.phase !== 'playing') return;
    const w = this.world;
    const boss = w.boss && !w.boss.dead ? Math.max(0, w.boss.hp / w.boss.maxHp) : null;
    this.onHud({
      phase: this.phase,
      fighters: w.fighters.map((f) => ({
        hp: Math.max(0, f.player.hp),
        maxHp: f.stats.maxHp,
        down: f.down,
        revive: Math.min(1, f.reviveT / REVIVE_TIME),
        weapons: f.weapons.map((x) => ({
          id: x.id,
          level: x.level,
          cooldown: weaponStats(x.id, x.level).cooldown,
        })),
        dash: 1 - f.player.dashCd / 2.2,
        barrier: f.player.barrier,
        barrierMax: f.stats.barrier,
      })),
      xp: w.xp,
      xpNeeded: w.xpNeeded,
      level: w.level,
      time: w.t,
      kills: w.kills,
      gold: w.gold,
      choices: w.choices,
      choosing: w.choosing,
      allChoices: this.phase === 'levelup' && w.choices ? w.allChoices() : null,
      treasure: w.treasure,
      boss,
      save: {
        ...this.save,
        forge: { ...this.save.forge },
        best: structuredClone(this.save.best),
        bestCoop: structuredClone(this.save.bestCoop),
        costumes: [...this.save.costumes],
        armory: { ...this.save.armory },
        benched: [...this.save.benched],
      },
      difficulty: w.difficulty,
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

  /** Alone, WASD and the arrows both steer; in co-op the arrows are player 2's. */
  private readInput() {
    const axis = (minus: string[], plus: string[]) =>
      Number(plus.some((k) => this.keys.has(k))) - Number(minus.some((k) => this.keys.has(k)));
    const { coop, fighters } = this.world;
    for (const { index, player } of fighters) {
      const wasd = !coop || index === 0;
      const arrows = !coop || index === 1;
      const pick = (letter: string, arrow: string) => [
        ...(wasd ? [letter] : []),
        ...(arrows ? [arrow] : []),
      ];
      const stick = this.sticks[index]!.direction();
      player.moveX = axis(pick('a', 'arrowleft'), pick('d', 'arrowright')) + stick.x;
      player.moveY = axis(pick('w', 'arrowup'), pick('s', 'arrowdown')) + stick.y;
    }
  }

  /** Lets go of every key and joystick. */
  private letGo() {
    this.keys.clear();
    for (const s of this.sticks) s.release();
  }

  /** The mouse buttons held at the last pointer event, to spot a right button going down. */
  private mouseButtons = 0;

  private localPoint(e: PointerEvent) {
    const rect = this.canvas.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  }

  private readonly onPointerDown = (e: PointerEvent) => {
    if (this.phase !== 'playing') return;
    const { x, y } = this.localPoint(e);
    // In co-op each half of a touch screen is one player's; a mouse is always player 1's.
    const player = this.world.coop && e.pointerType !== 'mouse' && x >= this.w / 2 ? 1 : 0;
    const stick = this.sticks[player]!;
    // Dash: a second finger on a touch screen, or the right mouse button (alone or with left).
    if (e.pointerType === 'mouse') {
      const pressedRight = (e.buttons & 2) !== 0 && (this.mouseButtons & 2) === 0;
      this.mouseButtons = e.buttons;
      if (pressedRight) {
        this.world.dash();
        if (e.button === 2) return;
      }
    } else if (stick.touch && e.pointerId !== stick.touch.id) {
      this.world.dash(player);
      return;
    }
    if (stick.touch) return;
    this.canvas.setPointerCapture(e.pointerId);
    stick.press(e.pointerId, x, y);
  };

  private readonly onPointerMove = (e: PointerEvent) => {
    // A second mouse button pressed during a drag arrives as a move, not a down.
    if (e.pointerType === 'mouse') {
      if (this.phase === 'playing' && (e.buttons & 2) !== 0 && (this.mouseButtons & 2) === 0)
        this.world.dash();
      this.mouseButtons = e.buttons;
    }
    const { x, y } = this.localPoint(e);
    this.sticks.find((s) => s.touch?.id === e.pointerId)?.move(x, y);
  };

  private readonly onPointerUp = (e: PointerEvent) => {
    if (e.pointerType === 'mouse') this.mouseButtons = e.buttons;
    this.sticks.find((s) => s.touch?.id === e.pointerId)?.release();
  };

  /** Right-click dashes, so the browser's menu must not open over the arena. */
  private readonly onContextMenu = (e: Event) => e.preventDefault();

  /** Which player a key dashes for, or null. Player 2 has Enter and the right Shift. */
  private dashKey(e: KeyboardEvent): number | null {
    if (this.world.coop && (e.key === 'Enter' || e.code === 'ShiftRight')) return 1;
    return e.key === ' ' || e.key === 'Shift' ? 0 : null;
  }

  private readonly onKeyDown = (e: KeyboardEvent) => {
    const k = e.key.toLowerCase();
    if (['w', 'a', 's', 'd', 'arrowleft', 'arrowright', 'arrowup', 'arrowdown'].includes(k)) {
      if (this.phase === 'playing') e.preventDefault();
      this.keys.add(k);
    } else if (this.dashKey(e) !== null && this.phase === 'playing') {
      e.preventDefault();
      this.world.dash(this.dashKey(e)!);
    } else if (k === 'escape' || k === 'p') {
      this.togglePause();
    }
  };

  private readonly onKeyUp = (e: KeyboardEvent) => {
    this.keys.delete(e.key.toLowerCase());
  };

  private readonly onBlur = () => this.letGo();

  private readonly onVisibility = () => {
    if (document.hidden && this.phase === 'playing') this.togglePause();
  };
}
