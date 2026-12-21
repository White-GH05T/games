/**
 * Nova Strike simulation: pure game logic with no rendering. The field is the x/z plane;
 * enemies arrive from +z and the player flies near z = 0 shooting toward +z.
 *
 * Every moving thing lives in a fixed-size pool, so a crowded screen never allocates and
 * never grows past its cap.
 */

import {
  ABILITIES,
  ENEMIES,
  FIELD,
  damageScale,
  fireScale,
  hpScale,
  levelBonus,
  powerDamage,
  volley,
  wavesFor,
  type EnemyKind,
  type Loadout,
  type WeaponId,
} from './content';

export const STEP = 1 / 60;
export const MAX_ENEMIES = 120;
export const MAX_SHOTS = 700;
export const MAX_ENEMY_SHOTS = 500;
export const MAX_PICKUPS = 260;

export type ShotKind = WeaponId | 'swarm';
export type PickupKind = 'coin' | 'power' | 'heal' | 'shield';
type Pattern = 'sine' | 'dive' | 'hold' | 'drift';

export interface Shot {
  kind: ShotKind;
  x: number;
  z: number;
  vx: number;
  vz: number;
  speed: number;
  damage: number;
  pierce: number;
  radius: number;
  homing: boolean;
  life: number;
  target: Enemy | null;
  targetId: number;
  hits: number[];
}

export interface EnemyShot {
  x: number;
  z: number;
  vx: number;
  vz: number;
  damage: number;
  radius: number;
}

export interface Enemy {
  id: number;
  kind: EnemyKind;
  alive: boolean;
  x: number;
  z: number;
  vx: number;
  vz: number;
  hp: number;
  maxHp: number;
  radius: number;
  pattern: Pattern;
  mode: 'enter' | 'hold' | 'leave';
  baseX: number;
  amp: number;
  phase: number;
  holdZ: number;
  holdTime: number;
  t: number;
  fire: number;
  /** Seconds left of the white hit flash. */
  flash: number;
  /** Spin around the vertical axis, for spinners and mines. */
  spin: number;
  /** Boss attack phase. */
  attack: number;
  attackT: number;
  angle: number;
}

export interface Pickup {
  kind: PickupKind;
  x: number;
  z: number;
  vx: number;
  vz: number;
  value: number;
  t: number;
}

/** Something for the renderer to show once: an explosion, a spark or a pickup flash. */
export interface Blast {
  kind: 'explode' | 'hit' | 'nova' | 'pickup' | 'player';
  x: number;
  z: number;
  size: number;
}

export interface Player {
  x: number;
  z: number;
  vx: number;
  hp: number;
  shield: number;
  shieldWait: number;
  /** Power gathered this level; adds to the weapon's own level. Never capped. */
  power: number;
  fireCd: number;
  invuln: number;
  abilityCd: number;
  /** Seconds left on the active ability, 0 when none. */
  abilityT: number;
  swarmCd: number;
  /** Seconds since the last hit, for the shield bubble flash. */
  hitT: number;
  /** Desired movement this step, -1..1 on each axis. */
  moveX: number;
  moveZ: number;
  /** A position to fly toward (mouse or finger), or NaN for none. */
  targetX: number;
  targetZ: number;
}

class Pool<T> {
  readonly items: T[];
  n = 0;
  constructor(
    readonly cap: number,
    make: () => T,
  ) {
    this.items = Array.from({ length: cap }, make);
  }
  spawn(): T | null {
    return this.n < this.cap ? this.items[this.n++]! : null;
  }
  removeAt(i: number) {
    const last = this.n - 1;
    if (i !== last) {
      const tmp = this.items[i]!;
      this.items[i] = this.items[last]!;
      this.items[last] = tmp;
    }
    this.n--;
  }
  clear() {
    this.n = 0;
  }
}

interface Spawn {
  at: number;
  kind: EnemyKind;
  x: number;
  pattern: Pattern;
  amp: number;
  phase: number;
  holdZ: number;
}

type WaveType = 'row' | 'snake' | 'vee' | 'gunships' | 'spinners' | 'mines' | 'carrier';

const WAVE_FROM: Record<WaveType, number> = {
  row: 1,
  snake: 1,
  vee: 1,
  gunships: 2,
  spinners: 3,
  mines: 4,
  carrier: 5,
};

export type NovaState = 'waves' | 'warning' | 'boss' | 'cleared' | 'dead';

export interface NovaOptions {
  seed: number;
  level: number;
  loadout: Loadout;
  /** Half the width of the playable strip. Narrow screens use a narrower field. */
  halfWidth?: number;
}

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const BUCKET = 4;

export class Nova {
  readonly level: number;
  readonly lo: Loadout;
  halfW: number;
  readonly player: Player;
  readonly enemies = new Pool<Enemy>(MAX_ENEMIES, newEnemy);
  readonly shots = new Pool<Shot>(MAX_SHOTS, newShot);
  readonly enemyShots = new Pool<EnemyShot>(MAX_ENEMY_SHOTS, newEnemyShot);
  readonly pickups = new Pool<Pickup>(MAX_PICKUPS, newPickup);
  /** Effects since the renderer last looked; it empties this. */
  readonly blasts: Blast[] = [];
  state: NovaState = 'waves';
  t = 0;
  kills = 0;
  /** Coins collected this level. */
  coins = 0;
  /** Bonus coins for clearing the level, set on clear. */
  bonus = 0;
  wave = 0;
  readonly waves: number;
  boss: Enemy | null = null;
  bossMaxHp = 1;
  /** Seconds the camera should shake for. */
  shake = 0;
  private readonly rand: () => number;
  private nextId = 1;
  private spawns: Spawn[] = [];
  private waveT = 0;
  private stateT = 0;
  private killsSincePower = 0;
  private buckets: Enemy[][] = [];

  constructor(opts: NovaOptions) {
    this.rand = mulberry32(opts.seed);
    this.level = Math.max(1, Math.floor(opts.level));
    this.lo = opts.loadout;
    this.halfW = opts.halfWidth ?? FIELD.halfWidth;
    this.waves = wavesFor(this.level);
    this.player = {
      x: 0,
      z: 2,
      vx: 0,
      hp: this.lo.maxHp,
      shield: this.lo.maxShield,
      shieldWait: 0,
      power: 1,
      fireCd: 0.3,
      invuln: 1.5,
      abilityCd: 3,
      abilityT: 0,
      swarmCd: 0,
      hitT: 99,
      moveX: 0,
      moveZ: 0,
      targetX: NaN,
      targetZ: NaN,
    };
    this.waveT = 1.2;
  }

  /** The power level that decides the weapon's barrels and damage. */
  get firepower(): number {
    return this.lo.weaponLevel + this.player.power - 1;
  }

  get ability() {
    return this.lo.ship.ability;
  }

  get done(): boolean {
    return this.state === 'cleared' || this.state === 'dead';
  }

  /** Waves cleared so far as 0..1, with the boss as the last stretch. */
  get progress(): number {
    if (this.state === 'cleared') return 1;
    if (this.state === 'boss' || this.state === 'warning') return this.waves / (this.waves + 1);
    return Math.min(this.waves, Math.max(0, this.wave - 1)) / (this.waves + 1);
  }

  setHalfWidth(w: number) {
    this.halfW = w;
    this.player.x = Math.max(-w + 1, Math.min(w - 1, this.player.x));
  }

  // ── Player commands ──────────────────────────────────────────────────────────

  useAbility(): boolean {
    const p = this.player;
    if (this.done || p.abilityCd > 0 || p.abilityT > 0) return false;
    const def = ABILITIES[this.ability];
    p.abilityCd = this.lo.cooldown;
    p.abilityT = def.seconds * Math.min(2, this.lo.abilityPower);
    if (this.ability === 'nova') {
      p.abilityT = 0.6;
      const dmg = (150 + 70 * this.level) * this.lo.abilityPower * this.lo.damageMult;
      const es = this.enemies;
      for (let i = 0; i < es.n; i++) this.damageEnemy(es.items[i]!, dmg);
      for (let i = 0; i < this.enemyShots.n; i++) {
        const s = this.enemyShots.items[i]!;
        if (i % 4 === 0) this.blast('hit', s.x, s.z, 0.6);
      }
      this.enemyShots.clear();
      this.blast('nova', p.x, p.z, 40);
      this.shake = Math.max(this.shake, 0.5);
    }
    if (this.ability === 'swarm') p.swarmCd = 0;
    return true;
  }

  // ── Step ─────────────────────────────────────────────────────────────────────

  step(dt: number) {
    this.t += dt;
    this.shake = Math.max(0, this.shake - dt);
    this.updateFlow(dt);
    this.updatePlayer(dt);
    this.updateEnemies(dt);
    this.updateShots(dt);
    this.updateEnemyShots(dt);
    this.updatePickups(dt);
    if (this.blasts.length > 400) this.blasts.splice(0, this.blasts.length - 400);
  }

  private updateFlow(dt: number) {
    this.stateT += dt;
    if (this.state === 'waves') {
      // Release queued spawns whose time has come.
      for (let i = this.spawns.length - 1; i >= 0; i--) {
        const s = this.spawns[i]!;
        if (s.at <= this.t) {
          this.spawnEnemy(s);
          this.spawns.splice(i, 1);
        }
      }
      this.waveT -= dt;
      const quiet = this.spawns.length === 0 && this.enemies.n === 0;
      if (this.wave === 0 || quiet || this.waveT <= 0) {
        if (this.wave >= this.waves) {
          if (quiet) {
            this.state = 'warning';
            this.stateT = 0;
          }
        } else if (quiet || this.waveT <= 0) {
          this.startWave();
        }
      }
    } else if (this.state === 'warning') {
      if (this.stateT > 2.2) {
        this.spawnBoss();
        this.state = 'boss';
        this.stateT = 0;
      }
    } else if (this.state === 'boss') {
      if (!this.boss) {
        // Boss down: sweep up the loot, then finish.
        if (this.stateT > 2.5) this.finish();
      } else {
        this.stateT = 0;
      }
    }
  }

  private finish() {
    this.state = 'cleared';
    this.bonus = Math.round(levelBonus(this.level) * this.lo.coinMult);
    for (let i = 0; i < this.pickups.n; i++) {
      const k = this.pickups.items[i]!;
      if (k.kind === 'coin') this.coins += k.value;
    }
    this.pickups.clear();
    this.enemyShots.clear();
  }

  // ── Waves ────────────────────────────────────────────────────────────────────

  private startWave() {
    this.wave++;
    const L = this.level;
    const types = (Object.keys(WAVE_FROM) as WaveType[]).filter((w) => WAVE_FROM[w] <= L);
    // Early waves of a level stay light; the heavy hitters come later.
    let type = types[Math.floor(this.rand() * types.length)]!;
    if (this.wave === 1) type = this.rand() < 0.5 ? 'row' : 'snake';
    const more = 1.3 + Math.min(1.7, (L - 1) * 0.08);
    const w = this.halfW;
    const t0 = this.t;
    const add = (s: Omit<Spawn, 'at'> & { delay: number }) => {
      this.spawns.push({ ...s, at: t0 + s.delay });
    };
    switch (type) {
      case 'row': {
        const rows = L >= 6 ? 2 : 1;
        for (let r = 0; r < rows; r++) {
          const n = Math.min(11, Math.round((5 + this.rand() * 3) * Math.sqrt(more)));
          for (let i = 0; i < n; i++) {
            const x = -w + 2 + ((2 * w - 4) * i) / Math.max(1, n - 1);
            add({
              delay: r * 1.6 + i * 0.05,
              kind: 'drone',
              x,
              pattern: 'sine',
              amp: 1.5,
              phase: i * 0.6,
              holdZ: 0,
            });
          }
        }
        break;
      }
      case 'snake': {
        const n = Math.min(18, Math.round((8 + this.rand() * 4) * more));
        const side = this.rand() < 0.5 ? -1 : 1;
        for (let i = 0; i < n; i++)
          add({
            delay: i * 0.32,
            kind: 'drone',
            x: side * w * 0.25,
            pattern: 'sine',
            amp: w * 0.6,
            phase: 0,
            holdZ: 0,
          });
        break;
      }
      case 'vee': {
        const n = Math.min(13, Math.round((5 + this.rand() * 3) * more)) | 1;
        const cx = (this.rand() - 0.5) * w;
        for (let i = 0; i < n; i++) {
          const k = i - (n - 1) / 2;
          add({
            delay: Math.abs(k) * 0.18,
            kind: 'dart',
            x: cx + k * 1.8,
            pattern: 'dive',
            amp: 0,
            phase: 0,
            holdZ: 0,
          });
        }
        break;
      }
      case 'gunships': {
        const n = Math.min(5, Math.round((2 + this.rand() * 1.5) * Math.sqrt(more)));
        for (let i = 0; i < n; i++) {
          const x = -w * 0.7 + (1.4 * w * (i + 0.5)) / n;
          add({
            delay: i * 0.5,
            kind: 'gunship',
            x,
            pattern: 'hold',
            amp: 3 + this.rand() * 3,
            phase: i,
            holdZ: 28 + this.rand() * 10,
          });
        }
        for (let i = 0; i < 4; i++)
          add({
            delay: 2 + i * 0.4,
            kind: 'drone',
            x: (this.rand() - 0.5) * w * 1.6,
            pattern: 'sine',
            amp: 2,
            phase: i,
            holdZ: 0,
          });
        break;
      }
      case 'spinners': {
        const n = Math.min(4, Math.round((1 + this.rand() * 1.5) * Math.sqrt(more)));
        for (let i = 0; i < n; i++)
          add({
            delay: i * 1.2,
            kind: 'spinner',
            x: -w * 0.6 + (1.2 * w * (i + 0.5)) / n,
            pattern: 'hold',
            amp: 4,
            phase: i * 2,
            holdZ: 26 + this.rand() * 12,
          });
        for (let i = 0; i < 6; i++)
          add({
            delay: 1 + i * 0.3,
            kind: 'dart',
            x: (this.rand() - 0.5) * w * 1.6,
            pattern: 'dive',
            amp: 0,
            phase: 0,
            holdZ: 0,
          });
        break;
      }
      case 'mines': {
        const n = Math.min(10, Math.round((4 + this.rand() * 3) * Math.sqrt(more)));
        for (let i = 0; i < n; i++)
          add({
            delay: i * 0.6,
            kind: 'mine',
            x: (this.rand() - 0.5) * w * 1.7,
            pattern: 'drift',
            amp: 0,
            phase: this.rand() * 6,
            holdZ: 0,
          });
        for (let i = 0; i < 5; i++)
          add({
            delay: 1.5 + i * 0.25,
            kind: 'dart',
            x: (this.rand() - 0.5) * w * 1.6,
            pattern: 'dive',
            amp: 0,
            phase: 0,
            holdZ: 0,
          });
        break;
      }
      case 'carrier': {
        add({
          delay: 0,
          kind: 'carrier',
          x: (this.rand() - 0.5) * w * 0.6,
          pattern: 'hold',
          amp: w * 0.45,
          phase: 0,
          holdZ: 36,
        });
        for (let i = 0; i < 6; i++)
          add({
            delay: 1 + i * 0.35,
            kind: 'drone',
            x: (this.rand() - 0.5) * w * 1.6,
            pattern: 'sine',
            amp: 2,
            phase: i,
            holdZ: 0,
          });
        break;
      }
    }
    this.waveT = 16 + Math.min(10, L * 0.3);
  }

  private spawnEnemy(s: Spawn) {
    const e = this.enemies.spawn();
    if (!e) return;
    const def = ENEMIES[s.kind];
    e.id = this.nextId++;
    e.kind = s.kind;
    e.alive = true;
    e.x = s.x;
    e.z = FIELD.spawnZ;
    e.baseX = s.x;
    e.amp = s.amp;
    e.phase = s.phase;
    e.pattern = s.pattern;
    e.holdZ = s.holdZ;
    e.holdTime = s.kind === 'carrier' ? 22 : 12 + this.rand() * 4;
    e.mode = 'enter';
    e.radius = def.radius;
    e.maxHp = e.hp = def.hp * hpScale(this.level);
    e.t = 0;
    e.flash = 0;
    e.spin = this.rand() * 6;
    e.attack = 0;
    e.attackT = 0;
    e.angle = 0;
    e.fire = 1 + this.rand() * 2;
    const speed = def.speed * (1 + Math.min(0.5, (this.level - 1) * 0.02));
    e.vx = 0;
    e.vz = -speed;
    if (s.pattern === 'dive') {
      // Aim at where the player is now, with a little spread.
      const p = this.player;
      const dx = p.x + (this.rand() - 0.5) * 6 - e.x;
      const dz = p.z - e.z;
      const len = Math.hypot(dx, dz) || 1;
      e.vx = (dx / len) * speed;
      e.vz = (dz / len) * speed;
    }
  }

  private spawnBoss() {
    // The field is quiet by now, but make sure there is room.
    if (this.enemies.n >= MAX_ENEMIES) {
      this.enemies.items[0]!.alive = false;
      this.enemies.removeAt(0);
    }
    this.spawnEnemy({
      at: 0,
      kind: 'boss',
      x: 0,
      pattern: 'hold',
      amp: this.halfW * 0.5,
      phase: 0,
      holdZ: 33,
    });
    const boss = this.enemies.items[this.enemies.n - 1]!;
    boss.maxHp = boss.hp = ENEMIES.boss.hp * hpScale(this.level) * (1 + 0.04 * (this.level - 1));
    boss.holdTime = Infinity;
    boss.fire = 1.5;
    this.boss = boss;
    this.bossMaxHp = boss.maxHp;
  }

  // ── Player ───────────────────────────────────────────────────────────────────

  private updatePlayer(dt: number) {
    const p = this.player;
    if (this.state === 'dead') return;
    const phase = this.ability === 'phase' && p.abilityT > 0;
    const speed = this.lo.speed * (phase ? 1.6 : 1);
    let vx = p.moveX * speed;
    let vz = p.moveZ * speed;
    if (!Number.isNaN(p.targetX)) {
      // Fly toward the pointer quickly, but not instantly.
      const dx = p.targetX - p.x;
      const dz = p.targetZ - p.z;
      const max = speed * 2.2;
      const k = Math.min(1, dt * 14);
      vx = Math.max(-max, Math.min(max, (dx * k) / dt));
      vz = Math.max(-max, Math.min(max, (dz * k) / dt));
    }
    p.x = Math.max(-this.halfW + 1, Math.min(this.halfW - 1, p.x + vx * dt));
    p.z = Math.max(FIELD.minZ, Math.min(FIELD.maxZ, p.z + vz * dt));
    p.vx += (vx - p.vx) * Math.min(1, dt * 10);
    p.invuln = Math.max(0, p.invuln - dt);
    p.hitT += dt;
    p.abilityCd = Math.max(0, p.abilityCd - dt);
    if (p.abilityT > 0) {
      p.abilityT = Math.max(0, p.abilityT - dt);
      if (this.ability === 'swarm') {
        p.swarmCd -= dt;
        while (p.swarmCd <= 0) {
          p.swarmCd += 0.07;
          const side = this.rand() < 0.5 ? -1 : 1;
          const dmg =
            this.lo.weapon.damage *
            2.4 *
            this.lo.damageMult *
            this.lo.abilityPower *
            powerDamage(this.firepower);
          this.fire(
            'swarm',
            p.x + side * 1.2,
            p.z,
            side * (0.6 + this.rand() * 0.8),
            38,
            dmg,
            1,
            0.5,
            true,
          );
        }
      }
    }
    if (p.shieldWait > 0) p.shieldWait -= dt;
    else p.shield = Math.min(this.lo.maxShield, p.shield + this.lo.shieldRegen * dt);

    if (this.state === 'cleared') return;
    // Guns fire on their own.
    const over = this.ability === 'overdrive' && p.abilityT > 0;
    p.fireCd -= dt;
    if (p.fireCd <= 0) {
      const interval = this.lo.interval / (over ? 3 : 1);
      p.fireCd = Math.max(p.fireCd + interval, -interval);
      const w = this.lo.weapon;
      const fp = this.firepower;
      const dmg = w.damage * this.lo.damageMult * powerDamage(fp) * (over ? 1.5 : 1);
      for (const s of volley(w.id, fp)) {
        this.fire(w.id, p.x + s.dx, p.z + 1.6, s.angle, w.speed, dmg, w.pierce, w.radius, w.homing);
      }
    }
  }

  private fire(
    kind: ShotKind,
    x: number,
    z: number,
    angle: number,
    speed: number,
    damage: number,
    pierce: number,
    radius: number,
    homing: boolean,
  ) {
    const s = this.shots.spawn();
    if (!s) return;
    s.kind = kind;
    s.x = x;
    s.z = z;
    s.vx = Math.sin(angle) * speed;
    s.vz = Math.cos(angle) * speed;
    s.speed = speed;
    s.damage = damage;
    s.pierce = pierce;
    s.radius = radius;
    s.homing = homing;
    s.life = homing ? 3.2 : 2;
    s.target = null;
    s.targetId = 0;
    s.hits.length = 0;
  }

  /** Hurts the player. Shields soak damage first. */
  private hurt(amount: number) {
    const p = this.player;
    if (this.state === 'dead' || this.state === 'cleared') return;
    if (p.invuln > 0) return;
    if (p.abilityT > 0 && (this.ability === 'phase' || this.ability === 'bulwark')) return;
    p.hitT = 0;
    p.shieldWait = 2.6;
    p.invuln = 0.28;
    if (p.shield > 0) {
      p.shield -= amount;
      if (p.shield >= 0) return;
      amount = -p.shield;
      p.shield = 0;
    }
    p.hp -= amount;
    this.shake = Math.max(this.shake, 0.25);
    if (p.hp <= 0) {
      p.hp = 0;
      this.state = 'dead';
      this.blast('player', p.x, p.z, 6);
      this.shake = 0.8;
    }
  }

  // ── Enemies ──────────────────────────────────────────────────────────────────

  private updateEnemies(dt: number) {
    const es = this.enemies;
    const p = this.player;
    const L = this.level;
    const fs = fireScale(L);
    const canFire = this.state === 'waves' || this.state === 'boss' || this.state === 'warning';
    for (let i = es.n - 1; i >= 0; i--) {
      const e = es.items[i]!;
      if (!e.alive) {
        es.removeAt(i);
        continue;
      }
      e.t += dt;
      e.flash = Math.max(0, e.flash - dt);
      e.spin += dt * (e.kind === 'spinner' ? 2.5 : e.kind === 'mine' ? 1 : 0);
      switch (e.pattern) {
        case 'sine':
          e.z += e.vz * dt;
          e.x = e.baseX + Math.sin(e.t * 1.3 + e.phase) * e.amp;
          break;
        case 'dive':
          e.x += e.vx * dt;
          e.z += e.vz * dt;
          break;
        case 'drift':
          e.z += e.vz * dt;
          e.x += Math.sin(e.t * 0.8 + e.phase) * 1.2 * dt;
          break;
        case 'hold':
          if (e.mode === 'enter') {
            e.z += e.vz * dt * Math.min(1, Math.max(0.15, (e.z - e.holdZ) / 8));
            if (e.z <= e.holdZ + 0.05) {
              e.mode = 'hold';
              e.t = 0;
            }
          } else if (e.mode === 'hold') {
            e.x = e.baseX + Math.sin(e.t * 0.55 + e.phase) * e.amp;
            if (e.t > e.holdTime) e.mode = 'leave';
          } else {
            e.z += e.vz * 1.6 * dt;
          }
          break;
      }
      const limit = this.halfW + 6;
      if (e.z < FIELD.despawnZ || e.x < -limit || e.x > limit) {
        if (e === this.boss) this.boss = null;
        e.alive = false;
        es.removeAt(i);
        continue;
      }
      // Body contact with the player.
      if (this.state !== 'dead') {
        const dx = e.x - p.x;
        const dz = e.z - p.z;
        const r = e.radius + 1;
        if (dx * dx + dz * dz < r * r) {
          this.hurt((e.kind === 'boss' ? 40 : 22) * damageScale(L));
          if (e.kind !== 'boss') this.damageEnemy(e, 80 + e.maxHp * 0.5);
          if (!e.alive) continue;
        }
      }
      if (!canFire || this.state === 'dead') continue;
      const onScreen = e.z < FIELD.spawnZ - 3 && e.z > p.z + 5;
      if (!onScreen) continue;
      e.fire -= dt * fs;
      if (e.fire > 0) continue;
      this.enemyFire(e);
    }
  }

  private enemyFire(e: Enemy) {
    const L = this.level;
    const p = this.player;
    const aim = Math.atan2(p.x - e.x, p.z - e.z);
    const sp = Math.min(1.4, 1 + 0.012 * (L - 1));
    switch (e.kind) {
      case 'drone':
        if (L < 2 && this.rand() < 0.6) {
          e.fire = 3 + this.rand() * 2;
          return;
        }
        this.enemyShot(e.x, e.z - 1, aim, 15 * sp, 9, 0.5);
        e.fire = 2.6 + this.rand() * 2;
        break;
      case 'dart':
        e.fire = 99;
        break;
      case 'gunship':
        for (let k = -1; k <= 1; k++)
          this.enemyShot(e.x, e.z - 1.5, aim + k * 0.16, 19 * sp, 10, 0.55);
        e.fire = 1.8 + this.rand() * 0.6;
        break;
      case 'spinner': {
        const n = Math.min(16, 8 + Math.floor(L / 4));
        for (let k = 0; k < n; k++)
          this.enemyShot(e.x, e.z, e.spin + (k / n) * Math.PI * 2, 12 * sp, 9, 0.55);
        e.fire = 1.5;
        break;
      }
      case 'mine':
        e.fire = 99;
        break;
      case 'carrier':
        e.attack++;
        if (e.attack % 2 === 0) {
          for (let k = -2; k <= 2; k++)
            this.enemyShot(e.x, e.z - 3, aim + k * 0.2, 15 * sp, 11, 0.6);
        } else {
          for (const side of [-1, 1])
            this.spawnEnemy({
              at: 0,
              kind: 'dart',
              x: e.x + side * 3,
              pattern: 'dive',
              amp: 0,
              phase: 0,
              holdZ: 0,
            });
          // Launched darts start at the carrier, not the top of the field.
          for (let k = 1; k <= 2; k++) {
            const d = this.enemies.items[this.enemies.n - k];
            if (d && d.kind === 'dart' && d.t === 0) d.z = e.z - 2;
          }
        }
        e.fire = 1.6;
        break;
      case 'boss':
        this.bossFire(e, aim, sp);
        break;
    }
  }

  private bossFire(e: Enemy, aim: number, sp: number) {
    const L = this.level;
    e.attackT += 1;
    const cycle = Math.floor(e.t / 6) % 3;
    if (e.mode === 'enter') {
      e.fire = 0.5;
      return;
    }
    if (cycle === 0) {
      // Twin spiral.
      e.angle += 0.32;
      const arms = L >= 8 ? 3 : 2;
      for (let k = 0; k < arms; k++)
        this.enemyShot(e.x, e.z - 2, e.angle + (k * Math.PI * 2) / arms, 13 * sp, 12, 0.6);
      e.fire = 0.11;
    } else if (cycle === 1) {
      // Aimed fans.
      const n = Math.min(11, 5 + Math.floor(L / 3)) | 1;
      for (let k = 0; k < n; k++) {
        const a = aim + (k - (n - 1) / 2) * 0.14;
        this.enemyShot(e.x - 3, e.z - 3, a, 18 * sp, 12, 0.65);
        this.enemyShot(e.x + 3, e.z - 3, a, 18 * sp, 12, 0.65);
      }
      e.fire = 1.1;
    } else {
      // Rings, and a few escorts.
      const n = Math.min(26, 14 + L);
      for (let k = 0; k < n; k++)
        this.enemyShot(e.x, e.z, e.angle + (k / n) * Math.PI * 2, 11 * sp, 12, 0.7);
      e.angle += 0.2;
      if (e.attackT % 3 === 0 && this.enemies.n < MAX_ENEMIES - 10)
        for (const side of [-1, 1])
          this.spawnEnemy({
            at: 0,
            kind: 'drone',
            x: e.x + side * 6,
            pattern: 'sine',
            amp: 2,
            phase: side,
            holdZ: 0,
          });
      e.fire = 1.3;
    }
  }

  private enemyShot(
    x: number,
    z: number,
    angle: number,
    speed: number,
    damage: number,
    radius: number,
  ) {
    const s = this.enemyShots.spawn();
    if (!s) return;
    s.x = x;
    s.z = z;
    s.vx = Math.sin(angle) * speed;
    s.vz = Math.cos(angle) * speed;
    s.damage = damage * damageScale(this.level);
    s.radius = radius;
  }

  private damageEnemy(e: Enemy, amount: number) {
    if (!e.alive) return;
    e.hp -= amount;
    e.flash = 0.08;
    if (e.hp > 0) return;
    e.alive = false;
    this.kills++;
    this.killsSincePower++;
    const def = ENEMIES[e.kind];
    const big = e.kind === 'boss' ? 9 : e.radius * 1.4;
    this.blast('explode', e.x, e.z, big);
    if (e.kind === 'boss' || e.kind === 'carrier')
      this.shake = Math.max(this.shake, e.kind === 'boss' ? 1.2 : 0.4);
    if (e === this.boss) {
      this.boss = null;
      // The boss goes out with a chain of blasts.
      for (let k = 0; k < 6; k++)
        this.blast('explode', e.x + (this.rand() - 0.5) * 10, e.z + (this.rand() - 0.5) * 6, 5);
    }
    if (e.kind === 'mine') {
      for (let k = 0; k < 10; k++)
        this.enemyShot(e.x, e.z, (k / 10) * Math.PI * 2 + e.spin, 10, 9, 0.55);
    }
    // Loot.
    const total = Math.max(
      1,
      Math.round(def.coins * (1 + 0.15 * (this.level - 1)) * this.lo.coinMult),
    );
    const pieces = Math.min(e.kind === 'boss' ? 14 : 5, Math.ceil(total / 6));
    let left = total;
    for (let k = 0; k < pieces; k++) {
      const v = k === pieces - 1 ? left : Math.floor(total / pieces);
      left -= v;
      this.drop('coin', e.x, e.z, v, e.radius);
    }
    const bigOne = e.kind === 'gunship' || e.kind === 'spinner' || e.kind === 'mine';
    let powerChance = e.kind === 'carrier' ? 0.7 : bigOne ? 0.22 : 0.05;
    if (this.killsSincePower >= 28) powerChance = 1;
    if (e.kind === 'boss') {
      for (let k = 0; k < 3; k++) this.drop('power', e.x, e.z, 1, 4);
      this.drop('heal', e.x, e.z, 1, 4);
    } else if (this.rand() < powerChance) {
      this.killsSincePower = 0;
      this.drop('power', e.x, e.z, 1, 0);
    } else if (this.rand() < (bigOne || e.kind === 'carrier' ? 0.12 : 0.02)) {
      this.drop(this.rand() < 0.5 ? 'heal' : 'shield', e.x, e.z, 1, 0);
    }
  }

  private drop(kind: PickupKind, x: number, z: number, value: number, spread: number) {
    const k = this.pickups.spawn();
    if (!k) {
      if (kind === 'coin') this.coins += value;
      return;
    }
    const a = this.rand() * Math.PI * 2;
    const r = this.rand() * (spread + 1);
    k.kind = kind;
    k.x = x + Math.cos(a) * r * 0.5;
    k.z = z + Math.sin(a) * r * 0.5;
    k.vx = Math.cos(a) * (3 + r * 2);
    k.vz = Math.sin(a) * (3 + r * 2) + 4;
    k.value = value;
    k.t = 0;
  }

  private blast(kind: Blast['kind'], x: number, z: number, size: number) {
    this.blasts.push({ kind, x, z, size });
  }

  // ── Shots ────────────────────────────────────────────────────────────────────

  private fillBuckets() {
    const span = this.halfW + 8;
    const count = Math.ceil((span * 2) / BUCKET) + 1;
    if (this.buckets.length !== count) this.buckets = Array.from({ length: count }, () => []);
    for (const b of this.buckets) b.length = 0;
    const es = this.enemies;
    for (let i = 0; i < es.n; i++) {
      const e = es.items[i]!;
      if (!e.alive) continue;
      const a = Math.max(0, Math.floor((e.x - e.radius - 1.2 + span) / BUCKET));
      const b = Math.min(count - 1, Math.floor((e.x + e.radius + 1.2 + span) / BUCKET));
      for (let k = a; k <= b; k++) this.buckets[k]!.push(e);
    }
    return span;
  }

  private updateShots(dt: number) {
    const ss = this.shots;
    const span = this.fillBuckets();
    const top = FIELD.spawnZ + 6;
    const limit = this.halfW + 8;
    for (let i = ss.n - 1; i >= 0; i--) {
      const s = ss.items[i]!;
      s.life -= dt;
      if (s.homing) this.steer(s, dt);
      s.x += s.vx * dt;
      s.z += s.vz * dt;
      if (s.life <= 0 || s.z > top || s.z < FIELD.despawnZ || s.x < -limit || s.x > limit) {
        ss.removeAt(i);
        continue;
      }
      const bucket = this.buckets[Math.floor((s.x + span) / BUCKET)];
      if (!bucket) continue;
      let spent = false;
      for (const e of bucket) {
        if (!e.alive) continue;
        const dx = e.x - s.x;
        const dz = e.z - s.z;
        const r = e.radius + s.radius;
        if (dx * dx + dz * dz > r * r) continue;
        if (s.hits.includes(e.id)) continue;
        s.hits.push(e.id);
        this.damageEnemy(e, s.damage);
        if (this.blasts.length < 300) this.blast('hit', s.x, s.z, s.radius);
        if (--s.pierce <= 0) {
          spent = true;
          break;
        }
      }
      if (spent) ss.removeAt(i);
    }
  }

  private steer(s: Shot, dt: number) {
    let target = s.target;
    if (!target || !target.alive || target.id !== s.targetId) {
      target = null;
      let best = Infinity;
      const es = this.enemies;
      for (let i = 0; i < es.n; i++) {
        const e = es.items[i]!;
        if (!e.alive || e.z < s.z - 2 || e.z > FIELD.spawnZ) continue;
        const d = (e.x - s.x) ** 2 + (e.z - s.z) ** 2;
        if (d < best) {
          best = d;
          target = e;
        }
      }
      s.target = target;
      s.targetId = target?.id ?? 0;
    }
    if (!target) return;
    const want = Math.atan2(target.x - s.x, target.z - s.z);
    const have = Math.atan2(s.vx, s.vz);
    let d = want - have;
    while (d > Math.PI) d -= Math.PI * 2;
    while (d < -Math.PI) d += Math.PI * 2;
    const turn = 6 * dt;
    const a = have + Math.max(-turn, Math.min(turn, d));
    s.vx = Math.sin(a) * s.speed;
    s.vz = Math.cos(a) * s.speed;
  }

  private updateEnemyShots(dt: number) {
    const ss = this.enemyShots;
    const p = this.player;
    const limit = this.halfW + 6;
    const bulwark = this.ability === 'bulwark' && p.abilityT > 0;
    const bubble = bulwark ? 4.2 * Math.min(1.5, Math.sqrt(this.lo.abilityPower)) : 0;
    for (let i = ss.n - 1; i >= 0; i--) {
      const s = ss.items[i]!;
      s.x += s.vx * dt;
      s.z += s.vz * dt;
      if (s.z < FIELD.despawnZ || s.z > FIELD.spawnZ + 8 || s.x < -limit || s.x > limit) {
        ss.removeAt(i);
        continue;
      }
      if (this.state === 'dead') continue;
      const dx = s.x - p.x;
      const dz = s.z - p.z;
      const d2 = dx * dx + dz * dz;
      if (bulwark && d2 < bubble * bubble) {
        this.blast('hit', s.x, s.z, 0.5);
        ss.removeAt(i);
        continue;
      }
      const r = s.radius + 0.75;
      if (d2 < r * r) {
        this.hurt(s.damage);
        this.blast('hit', s.x, s.z, 0.7);
        ss.removeAt(i);
      }
    }
  }

  // ── Pickups ──────────────────────────────────────────────────────────────────

  private updatePickups(dt: number) {
    const ks = this.pickups;
    const p = this.player;
    const magnet = this.lo.magnet;
    const vacuum = this.state === 'boss' && !this.boss;
    for (let i = ks.n - 1; i >= 0; i--) {
      const k = ks.items[i]!;
      k.t += dt;
      const dx = p.x - k.x;
      const dz = p.z - k.z;
      const d = Math.hypot(dx, dz);
      const pull =
        vacuum ||
        (this.state !== 'dead' && (d < magnet || (k.kind !== 'coin' && d < magnet * 0.6)));
      if (pull && d > 0.01) {
        const speed = 34 + (vacuum ? 30 : 0);
        k.vx += ((dx / d) * speed - k.vx) * Math.min(1, dt * 8);
        k.vz += ((dz / d) * speed - k.vz) * Math.min(1, dt * 8);
      } else {
        // Drift down the screen like scenery, after the burst settles.
        k.vx *= Math.max(0, 1 - dt * 3);
        k.vz += (-7 - k.vz) * Math.min(1, dt * 2);
      }
      k.x += k.vx * dt;
      k.z += k.vz * dt;
      if (this.state !== 'dead' && d < 1.8) {
        this.collect(k);
        ks.removeAt(i);
        continue;
      }
      if (k.z < FIELD.despawnZ) ks.removeAt(i);
    }
  }

  private collect(k: Pickup) {
    const p = this.player;
    switch (k.kind) {
      case 'coin':
        this.coins += k.value;
        break;
      case 'power':
        p.power += 1;
        this.blast('pickup', p.x, p.z, 2);
        break;
      case 'heal':
        p.hp = Math.min(this.lo.maxHp, p.hp + this.lo.maxHp * 0.3);
        this.blast('pickup', p.x, p.z, 2);
        break;
      case 'shield':
        p.shield = this.lo.maxShield;
        p.shieldWait = 0;
        this.blast('pickup', p.x, p.z, 2);
        break;
    }
  }
}

function newEnemy(): Enemy {
  return {
    id: 0,
    kind: 'drone',
    alive: false,
    x: 0,
    z: 0,
    vx: 0,
    vz: 0,
    hp: 0,
    maxHp: 1,
    radius: 1,
    pattern: 'sine',
    mode: 'enter',
    baseX: 0,
    amp: 0,
    phase: 0,
    holdZ: 0,
    holdTime: 0,
    t: 0,
    fire: 0,
    flash: 0,
    spin: 0,
    attack: 0,
    attackT: 0,
    angle: 0,
  };
}

function newShot(): Shot {
  return {
    kind: 'blaster',
    x: 0,
    z: 0,
    vx: 0,
    vz: 0,
    speed: 0,
    damage: 0,
    pierce: 1,
    radius: 0.4,
    homing: false,
    life: 0,
    target: null,
    targetId: 0,
    hits: [],
  };
}

function newEnemyShot(): EnemyShot {
  return { x: 0, z: 0, vx: 0, vz: 0, damage: 0, radius: 0.5 };
}

function newPickup(): Pickup {
  return { kind: 'coin', x: 0, z: 0, vx: 0, vz: 0, value: 0, t: 0 };
}
