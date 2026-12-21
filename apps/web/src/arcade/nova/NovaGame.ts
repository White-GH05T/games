import { Engine } from '@babylonjs/core/Engines/engine';
import { sectorFor, type AbilityId, type ShipId, type UpgradeId, type WeaponId } from './content';
import {
  buyShip,
  buyUpgrade,
  buyWeapon,
  loadSave,
  saveLoadout,
  upgradeWeapon,
  writeSave,
  type NovaSave,
} from './meta';
import { NovaScene } from './scene';
import { Nova, STEP } from './sim';

export type NovaPhase = 'hangar' | 'playing' | 'paused' | 'cleared' | 'over';

export interface NovaHud {
  phase: NovaPhase;
  save: NovaSave;
  /** The level being flown, or picked in the hangar. */
  level: number;
  sector: string;
  hp: number;
  maxHp: number;
  shield: number;
  maxShield: number;
  power: number;
  firepower: number;
  coins: number;
  kills: number;
  wave: number;
  waves: number;
  progress: number;
  /** Boss health 0..1, or null when there is no boss. */
  boss: number | null;
  warning: boolean;
  ability: AbilityId;
  /** 0..1, how charged the ability is. */
  charge: number;
  abilityActive: boolean;
  /** Coins banked at the end of the flight, bonus included. */
  earned: number;
  bonus: number;
}

const MAX_STEPS = 4;

export class NovaGame {
  private readonly engine: Engine;
  private readonly view: NovaScene;
  private sim: Nova | null = null;
  private phase: NovaPhase = 'hangar';
  private save: NovaSave = loadSave();
  private level: number;
  private earned = 0;
  private banked = false;
  private overT = 0;
  private acc = 0;
  private last = 0;
  private time = 0;
  private lastHud = 0;
  private slow = 0;
  private lowQuality = false;
  private readonly keys = new Set<string>();
  private drag: { id: number; sx: number; sz: number; px: number; pz: number } | null = null;
  private mouse: { x: number; z: number } | null = null;
  private readonly resizeObserver: ResizeObserver;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly onHud: (hud: NovaHud) => void,
  ) {
    this.engine = new Engine(
      canvas,
      true,
      { stencil: false, preserveDrawingBuffer: false, powerPreference: 'high-performance' },
      false,
    );
    this.engine.setHardwareScalingLevel(1 / Math.min(window.devicePixelRatio || 1, 2));
    this.level = this.save.unlocked;
    this.view = new NovaScene(this.engine, this.save.ship, this.level);
    this.view.fit(this.halfWidth());

    canvas.addEventListener('pointerdown', this.onPointerDown);
    canvas.addEventListener('pointermove', this.onPointerMove);
    canvas.addEventListener('pointerup', this.onPointerUp);
    canvas.addEventListener('pointercancel', this.onPointerUp);
    canvas.addEventListener('pointerleave', this.onPointerLeave);
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onBlur);
    document.addEventListener('visibilitychange', this.onVisibility);
    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(canvas);
    this.emit();
    this.engine.runRenderLoop(this.frame);
  }

  dispose() {
    this.engine.stopRenderLoop();
    this.resizeObserver.disconnect();
    this.canvas.removeEventListener('pointerdown', this.onPointerDown);
    this.canvas.removeEventListener('pointermove', this.onPointerMove);
    this.canvas.removeEventListener('pointerup', this.onPointerUp);
    this.canvas.removeEventListener('pointercancel', this.onPointerUp);
    this.canvas.removeEventListener('pointerleave', this.onPointerLeave);
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onBlur);
    document.removeEventListener('visibilitychange', this.onVisibility);
    this.view.dispose();
    this.engine.dispose();
  }

  // ── Commands from the screen ───────────────────────────────────────────────

  /** Launches a level (default: the one picked in the hangar). */
  launch(level = this.level) {
    this.level = Math.max(1, Math.min(this.save.unlocked, Math.floor(level)));
    this.view.setSector(this.level);
    this.view.setShip(this.save.ship);
    this.view.clearEffects();
    this.sim = new Nova({
      seed: (Date.now() ^ Math.floor(Math.random() * 1e9)) >>> 0,
      level: this.level,
      loadout: saveLoadout(this.save),
      halfWidth: this.halfWidth(),
    });
    this.phase = 'playing';
    this.earned = 0;
    this.banked = false;
    this.overT = 0;
    this.acc = 0;
    this.drag = null;
    this.canvas.focus();
    this.emit();
  }

  /** Flies the next level straight away. */
  next() {
    this.launch(this.level + 1);
  }

  toHangar() {
    if (this.phase === 'playing' || this.phase === 'paused') this.bank();
    this.phase = 'hangar';
    this.sim = null;
    this.view.setSector(this.level);
    this.emit();
  }

  /** Picks which level the Launch button flies. */
  pickLevel(level: number) {
    if (this.phase !== 'hangar') return;
    this.level = Math.max(1, Math.min(this.save.unlocked, Math.floor(level)));
    this.view.setSector(this.level);
    this.emit();
  }

  togglePause() {
    if (this.phase === 'playing') this.phase = 'paused';
    else if (this.phase === 'paused') {
      this.phase = 'playing';
      this.last = 0;
    }
    this.emit();
  }

  useAbility() {
    if (this.phase === 'playing') this.sim?.useAbility();
  }

  buyShip(id: ShipId) {
    this.shop(() => buyShip(this.save, id));
    this.view.setShip(this.save.ship);
  }

  buyWeapon(id: WeaponId) {
    this.shop(() => buyWeapon(this.save, id));
  }

  upgradeWeapon(id: WeaponId) {
    this.shop(() => upgradeWeapon(this.save, id));
  }

  buyUpgrade(id: UpgradeId) {
    this.shop(() => buyUpgrade(this.save, id));
  }

  private shop(buy: () => boolean) {
    if (this.phase === 'playing' || this.phase === 'paused') return;
    if (buy()) {
      writeSave(this.save);
      this.emit();
    }
  }

  // ── Loop ───────────────────────────────────────────────────────────────────

  private readonly frame = () => {
    const now = performance.now();
    const dt = this.last ? Math.min(0.1, (now - this.last) / 1000) : 0;
    this.last = now;
    this.time += dt;
    const sim = this.sim;
    const before = this.phase;

    if (sim && this.phase === 'playing') {
      this.readInput(sim);
      this.acc += dt;
      let steps = 0;
      while (this.acc >= STEP && steps < MAX_STEPS) {
        sim.step(STEP);
        this.acc -= STEP;
        steps++;
      }
      if (steps === MAX_STEPS) this.acc = 0;
      if (sim.state === 'cleared') this.finish(true);
      else if (sim.state === 'dead') {
        this.overT += dt;
        if (this.overT > 1.8) this.finish(false);
      }
    } else if (sim && (this.phase === 'cleared' || this.phase === 'over')) {
      // Let explosions and drifting pickups play out behind the results.
      sim.step(dt * 0.5);
    }

    const flying = sim !== null && this.phase !== 'hangar';
    this.view.render(
      flying ? sim : null,
      flying ? 'flight' : 'hangar',
      this.phase === 'paused' ? 0 : dt,
      this.time,
      this.layout(),
    );
    this.trackPerformance(dt);

    if (this.phase !== before) this.emit();
    else if (now - this.lastHud > 100 && this.phase === 'playing') this.emit();
  };

  private finish(cleared: boolean) {
    const sim = this.sim;
    if (!sim) return;
    this.phase = cleared ? 'cleared' : 'over';
    this.bank();
    if (cleared) {
      this.save.unlocked = Math.max(this.save.unlocked, this.level + 1);
      this.save.best = Math.max(this.save.best, this.level);
      writeSave(this.save);
    }
    this.drag = null;
  }

  /** Banks the coins from the current flight. Safe to call more than once. */
  private bank() {
    const sim = this.sim;
    if (!sim || this.banked) return;
    this.banked = true;
    this.earned = sim.coins + (sim.state === 'cleared' ? sim.bonus : 0);
    this.save.coins += this.earned;
    this.save.kills += sim.kills;
    writeSave(this.save);
  }

  private trackPerformance(dt: number) {
    if (this.lowQuality || dt === 0) return;
    this.slow = dt > 0.034 ? this.slow + 1 : Math.max(0, this.slow - 1);
    if (this.slow > 90) {
      // A struggling device drops to native resolution without bloom.
      this.lowQuality = true;
      this.view.glow = false;
      this.engine.setHardwareScalingLevel(1 / Math.min(window.devicePixelRatio || 1, 1));
    }
  }

  private layout(): 'wide' | 'tall' {
    return this.canvas.clientWidth >= this.canvas.clientHeight * 1.05 ? 'wide' : 'tall';
  }

  private halfWidth(): number {
    const aspect = this.canvas.clientWidth / Math.max(1, this.canvas.clientHeight);
    return aspect < 0.8 ? 11 : aspect < 1.25 ? 14 : 18;
  }

  private resize() {
    this.engine.resize();
    const w = this.halfWidth();
    this.sim?.setHalfWidth(w);
    this.view.fit(w);
  }

  private emit() {
    this.lastHud = performance.now();
    const sim = this.sim;
    const p = sim?.player;
    const lo = sim?.lo ?? saveLoadout(this.save);
    this.onHud({
      phase: this.phase,
      save: {
        ...this.save,
        ships: [...this.save.ships],
        weapons: { ...this.save.weapons },
        upgrades: { ...this.save.upgrades },
      },
      level: this.level,
      sector: sectorFor(this.level).name,
      hp: p ? Math.max(0, p.hp) : lo.maxHp,
      maxHp: lo.maxHp,
      shield: p ? Math.max(0, p.shield) : lo.maxShield,
      maxShield: lo.maxShield,
      power: p?.power ?? 1,
      firepower: sim?.firepower ?? lo.weaponLevel,
      coins: sim?.coins ?? 0,
      kills: sim?.kills ?? 0,
      wave: sim ? Math.min(sim.wave, sim.waves) : 0,
      waves: sim?.waves ?? 0,
      progress: sim?.progress ?? 0,
      boss: sim?.boss ? Math.max(0, sim.boss.hp / sim.bossMaxHp) : null,
      warning: sim?.state === 'warning',
      ability: lo.ship.ability,
      charge: p ? (p.abilityT > 0 ? 0 : 1 - p.abilityCd / lo.cooldown) : 1,
      abilityActive: (p?.abilityT ?? 0) > 0,
      earned: this.earned,
      bonus: sim?.state === 'cleared' ? sim.bonus : 0,
    });
  }

  // ── Input ──────────────────────────────────────────────────────────────────

  private readInput(sim: Nova) {
    const p = sim.player;
    let x = 0;
    let z = 0;
    if (this.keys.has('a') || this.keys.has('arrowleft')) x -= 1;
    if (this.keys.has('d') || this.keys.has('arrowright')) x += 1;
    if (this.keys.has('w') || this.keys.has('arrowup')) z += 1;
    if (this.keys.has('s') || this.keys.has('arrowdown')) z -= 1;
    p.moveX = x;
    p.moveZ = z;
    if (x !== 0 || z !== 0) {
      // Keys take over from the mouse until it moves again.
      this.mouse = null;
      p.targetX = NaN;
      p.targetZ = NaN;
      return;
    }
    if (this.drag) return;
    if (this.mouse) {
      p.targetX = this.mouse.x;
      p.targetZ = this.mouse.z;
    } else {
      p.targetX = NaN;
      p.targetZ = NaN;
    }
  }

  private point(e: PointerEvent) {
    const rect = this.canvas.getBoundingClientRect();
    return this.view.toField(e.clientX - rect.left, e.clientY - rect.top);
  }

  private readonly onPointerDown = (e: PointerEvent) => {
    if (this.phase !== 'playing' || !this.sim) return;
    if (e.pointerType === 'mouse') {
      this.mouse = this.point(e);
      return;
    }
    if (this.drag) return;
    const at = this.point(e);
    if (!at) return;
    this.canvas.setPointerCapture(e.pointerId);
    const p = this.sim.player;
    this.drag = { id: e.pointerId, sx: at.x, sz: at.z, px: p.x, pz: p.z };
  };

  private readonly onPointerMove = (e: PointerEvent) => {
    if (this.phase !== 'playing' || !this.sim) return;
    if (e.pointerType === 'mouse') {
      this.mouse = this.point(e);
      return;
    }
    if (!this.drag || e.pointerId !== this.drag.id) return;
    const at = this.point(e);
    if (!at) return;
    // The ship follows the finger's movement, not its position, so it stays visible.
    const p = this.sim.player;
    p.targetX = this.drag.px + (at.x - this.drag.sx) * 1.25;
    p.targetZ = this.drag.pz + (at.z - this.drag.sz) * 1.25;
  };

  private readonly onPointerUp = (e: PointerEvent) => {
    if (!this.drag || e.pointerId !== this.drag.id) return;
    this.drag = null;
    if (this.sim) {
      this.sim.player.targetX = NaN;
      this.sim.player.targetZ = NaN;
    }
  };

  private readonly onPointerLeave = (e: PointerEvent) => {
    if (e.pointerType === 'mouse') this.mouse = null;
  };

  private readonly onKeyDown = (e: KeyboardEvent) => {
    const k = e.key.toLowerCase();
    if (['w', 'a', 's', 'd', 'arrowleft', 'arrowright', 'arrowup', 'arrowdown'].includes(k)) {
      if (this.phase === 'playing') e.preventDefault();
      this.keys.add(k);
    } else if ((k === ' ' || k === 'e' || k === 'shift') && this.phase === 'playing') {
      e.preventDefault();
      this.useAbility();
    } else if (k === 'escape' || k === 'p') {
      this.togglePause();
    }
  };

  private readonly onKeyUp = (e: KeyboardEvent) => {
    this.keys.delete(e.key.toLowerCase());
  };

  private readonly onBlur = () => {
    this.keys.clear();
    this.drag = null;
  };

  private readonly onVisibility = () => {
    if (document.hidden && this.phase === 'playing') this.togglePause();
  };
}
