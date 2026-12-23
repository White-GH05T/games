/**
 * Sticky Fight simulation: one stick fighter on an endless field, surrounded by an
 * ever-growing horde. Pure logic with no DOM, so it can be tested and stress-tested.
 *
 * Performance rules that keep it smooth with a thousand-plus enemies on screen:
 * - every entity lives in a fixed, preallocated pool with a hard cap (nothing grows forever);
 * - enemies are bucketed in a spatial hash grid each step, so collisions and area attacks
 *   only look at nearby enemies;
 * - kills are flagged and swept once at the end of a step, so indices stay stable;
 * - when the horde is at its cap, new spawns stop and far-away enemies are recycled
 *   around the player instead, so the pressure never lets up.
 */

import {
  BOOSTERS,
  BOOSTER_LEVEL,
  BOOST_IDS,
  ENEMIES,
  ENEMY_KINDS,
  MAX_WEAPONS,
  DIFFICULTY_INFO,
  MAX_WEAPON_LEVEL,
  STARTERS,
  bossChunk,
  RARITIES,
  RARITY_INFO,
  STAT_BOOSTS,
  STAT_IDS,
  WEAPONS,
  WEAPON_IDS,
  enemyDamageScale,
  enemyHpScale,
  enemyLevelDamage,
  enemyLevelHp,
  spawnRate,
  weaponStats,
  xpForLevel,
  type BoostId,
  type Category,
  type Difficulty,
  type DifficultyDef,
  type EnemyDef,
  type Rarity,
  type EnemyKind,
  type PlayerStats,
  type StatId,
  type WeaponId,
} from './content';

export const MAX_ENEMIES = 1400;
export const MAX_PROJECTILES = 900;
export const MAX_DROPS = 700;
export const MAX_PARTICLES = 2400;
export const MAX_TEXTS = 80;
export const MAX_FX = 160;
export const PLAYER_R = 12;
export const STEP = 1 / 60;

const CELL = 64;
const GRID_SIZE = 8192; // power of two
const GRID_MASK = GRID_SIZE - 1;

// ── Entity shapes ────────────────────────────────────────────────────────────

/** Whose skill made something (an index into `World.fighters`), so their stats apply to it. */
type Owner = number;

export interface Enemy {
  uid: number;
  kind: EnemyKind;
  def: EnemyDef;
  x: number;
  y: number;
  /** Knockback velocity, decays quickly. */
  kx: number;
  ky: number;
  hp: number;
  maxHp: number;
  radius: number;
  scale: number;
  speed: number;
  damage: number;
  elite: boolean;
  slow: number;
  /** Seconds stunned or frozen: no moving, hitting or shooting. */
  stun: number;
  /** Frozen in ice (Ice Prison) rather than dazed (Earthshaker). */
  frozen: boolean;
  /** Seconds left inside a Time Warp field. */
  warp: number;
  flash: number;
  atk: number;
  orbCd: number;
  shootCd: number;
  charge: number;
  phase: number;
  spawnT: number;
  dead: boolean;
  stamp: number;
}

export type ProjectileKind =
  | 'arrow'
  | 'bullet'
  | 'pellet'
  | 'rocket'
  | 'fireball'
  | 'phantom'
  | 'glaive'
  | 'spit'
  | 'shot'
  | 'shell';

/** Shots fired by enemies (they hurt the player, not the horde). */
export function isEnemyShot(kind: ProjectileKind): boolean {
  return kind === 'spit' || kind === 'shot' || kind === 'shell';
}

export interface Projectile {
  kind: ProjectileKind;
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  damage: number;
  pierce: number;
  radius: number;
  blast: number;
  hits: number[];
  hitN: number;
  color: string;
  /** A glaive on its way back to the player. */
  turned: boolean;
  by: Owner;
}

export type DropKind = 'gem' | 'coin' | 'heart' | 'magnet';

export interface Drop {
  kind: DropKind;
  x: number;
  y: number;
  value: number;
  pulled: boolean;
}

export interface Chest {
  x: number;
  y: number;
  boss: boolean;
  t: number;
}

export interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  max: number;
  color: string;
  size: number;
}

export interface DamageText {
  x: number;
  y: number;
  value: number;
  life: number;
  crit: boolean;
  /** Shown instead of the number, e.g. "Blocked". */
  label: string;
  color: string;
}

export type FxKind =
  | 'slash'
  | 'thrust'
  | 'bolt'
  | 'nova'
  | 'blast'
  | 'ring'
  | 'quake'
  | 'ice'
  | 'cleave'
  | 'iai'
  | 'reap'
  | 'nuke'
  | 'voidcut'
  | 'breath'
  | 'splash'
  | 'magnet';

export interface Fx {
  kind: FxKind;
  x: number;
  y: number;
  angle: number;
  radius: number;
  life: number;
  max: number;
  color: string;
  points: number[];
}

export interface Vortex {
  x: number;
  y: number;
  radius: number;
  life: number;
  max: number;
  damage: number;
  pull: number;
  tick: number;
  by: Owner;
}

/** A meteor on its way down: it lands when `t` reaches 0. */
export interface Meteor {
  x: number;
  y: number;
  t: number;
  max: number;
  radius: number;
  damage: number;
  burn: number;
  by: Owner;
}

/** An instant kill on its way: a nuke falling or a void cut opening. Lands when `t` hits 0. */
export interface Strike {
  kind: 'nuke' | 'voidcut';
  x: number;
  y: number;
  angle: number;
  /** Blast radius, or the cut's width. */
  size: number;
  /** Length of the cut. */
  length: number;
  t: number;
  max: number;
  level: number;
  by: Owner;
}

/** A Tsunami rolling across the field. */
export interface Wave {
  /** Where the wave front started, its direction and how far it has rolled. */
  x: number;
  y: number;
  dx: number;
  dy: number;
  rolled: number;
  distance: number;
  halfWidth: number;
  speed: number;
  level: number;
  hit: Set<number>;
  by: Owner;
}

/** Burning ground left by a meteor, or a Toxic Flask's poison cloud. */
export interface BurnZone {
  x: number;
  y: number;
  radius: number;
  life: number;
  max: number;
  damage: number;
  tick: number;
  color: string;
  /** Seconds of slow put on enemies inside (0 = none). */
  slow: number;
  by: Owner;
}

/** A Land Mine on the ground: goes off when an enemy steps on it. */
export interface Mine {
  x: number;
  y: number;
  /** Seconds until it is armed, and until it fizzles out. */
  arm: number;
  life: number;
  radius: number;
  damage: number;
  by: Owner;
}

/** A Shadow Clone fighting beside the player. */
export interface Clone {
  x: number;
  y: number;
  life: number;
  max: number;
  timer: number;
  facing: number;
  swing: number;
  walk: number;
  damage: number;
  reach: number;
  speed: number;
  by: Owner;
}

/** An Orbital Laser sweeping across the field. */
export interface Laser {
  x: number;
  y: number;
  dx: number;
  dy: number;
  speed: number;
  life: number;
  max: number;
  width: number;
  damage: number;
  tick: number;
  by: Owner;
}

export interface OwnedWeapon {
  id: WeaponId;
  level: number;
  timer: number;
  alt: number;
}

export type Choice =
  | { type: 'weapon'; id: WeaponId; level: number; isNew: boolean }
  | { type: 'stat'; id: StatId; level: number }
  | { type: 'boost'; id: BoostId; level: number }
  | { type: 'heal'; amount: number }
  | { type: 'gold'; amount: number };

export interface Treasure {
  boss: boolean;
  rewards: Choice[];
  /** Which fighter each reward is for, in step with `rewards`. */
  owners: Owner[];
  gold: number;
}

export interface Player {
  x: number;
  y: number;
  hp: number;
  moveX: number;
  moveY: number;
  facing: number;
  aim: number;
  swing: number;
  dashT: number;
  dashCd: number;
  dashX: number;
  dashY: number;
  inv: number;
  flash: number;
  walk: number;
  moving: boolean;
  /** The melee weapon in hand, drawn on the fighter. */
  held: WeaponId;
  /** Hits the Guardian Barrier can still block, and seconds until it regains one. */
  barrier: number;
  barrierT: number;
  /** Seconds until the Deflector can zap another shot. */
  deflectT: number;
}

/** One player: the body, the stats, the skills, and what those skills have spinning around. */
export interface Fighter {
  /** 0 for player 1, 1 for player 2. */
  readonly index: Owner;
  readonly player: Player;
  readonly stats: PlayerStats;
  readonly statLevels: Record<StatId, number>;
  /** How many of each booster this fighter has taken (they stack without end). */
  readonly boostLevels: Record<BoostId, number>;
  weapons: OwnedWeapon[];
  /** World positions of the Arcane Orbs this step, for drawing. */
  orbs: number[];
  orbSpin: number;
  /** Morning Star balls this step, as x, y pairs, for drawing the chains. */
  flails: number[];
  flailSpin: number;
  /** Prism Beam: the angle of each beam this step, and their length. */
  beams: number[];
  beamLength: number;
  beamSpin: number;
  auraRadius: number;
  /** Time Warp field radius this step (0 = none). */
  warpRadius: number;
  /** Knocked out: lying on the ground until a partner helps them up (co-op). */
  down: boolean;
  /** Seconds since going down, and which way the body fell: away from the killer. */
  downT: number;
  downDir: number;
  /** Seconds a partner has spent helping them up. */
  reviveT: number;
}

/** What landed the killing blow, for the slow-motion death and the game-over screen. */
export interface Killer {
  /** e.g. "Slashed by a Samurai". */
  cause: string;
  color: string;
  x: number;
  y: number;
  /** The enemy that did it, while it is still standing. */
  enemy: Enemy | null;
}

/** How each enemy kind finishes the fighter off, up close and from range. */
const DEATH_CAUSE: Record<EnemyKind, { melee: string; shot?: string }> = {
  grunt: { melee: 'Beaten by a Grunt' },
  runner: { melee: 'Caught by a Runner' },
  brute: { melee: 'Crushed by a Brute' },
  spitter: { melee: 'Mauled by a Spitter', shot: 'Spat on by a Spitter' },
  bomber: { melee: 'Blown up by a Bomber' },
  zombie: { melee: 'Bitten by a Zombie' },
  soldier: { melee: 'Beaten by a Soldier', shot: 'Shot by a Soldier' },
  samurai: { melee: 'Slashed by a Samurai' },
  tank: { melee: 'Run over by a Tank', shot: 'Blown up by a Tank shell' },
  boss: { melee: 'Crushed by the Boss' },
};

/** The enemy kind behind each kind of enemy shot. */
const SHOOTER: Partial<Record<ProjectileKind, EnemyKind>> = {
  spit: 'spitter',
  shot: 'soldier',
  shell: 'tank',
};

// ── Random numbers ───────────────────────────────────────────────────────────

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function angleDiff(a: number, b: number) {
  let d = a - b;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

export interface WorldOptions {
  seed?: number;
  stats: PlayerStats;
  revive?: boolean;
  /** Mode: scales the horde, the gold paid and the loot. Normal if left out. */
  difficulty?: Difficulty;
  /** The melee weapon the run starts with. The Ancient Blade if left out. */
  starter?: WeaponId;
  /** Level-up boosts the run starts with, e.g. a barrier from the Forge's Aegis. */
  boosts?: StatId[];
  /** Skills bought in the Armory: the run starts with each, at its level. */
  loadout?: { id: WeaponId; level: number }[];
  /** Co-op: a second fighter joins, with the same stats and skills but their own weapon. */
  partner?: { starter?: WeaponId };
}

/** Co-op: the horde is this much bigger and tougher, as there are two to fight it. */
export const COOP_HORDE = { spawn: 1.4, hp: 1.5 };
/** Co-op: stand this close to a fallen partner for this many seconds to help them up. */
export const REVIVE_RANGE = 75;
export const REVIVE_TIME = 2.5;

export class World {
  readonly rng: () => number;
  t = 0;
  /** One fighter, or two in co-op. */
  readonly fighters: Fighter[] = [];
  /**
   * The fighter being worked on: `player`, `stats` and the skills below are theirs. Between
   * steps it is player 1, whoever is picking a card, or whoever fell last.
   */
  private f!: Fighter;
  private fallen: Fighter | null = null;
  readonly difficulty: Difficulty;
  readonly mode: DifficultyDef;
  level = 1;
  xp = 0;
  kills = 0;
  gold = 0;
  dead = false;
  /** What killed the fighter (set on the fatal hit). */
  killer: Killer | null = null;
  /** Seconds of the slow-motion fall since the fatal hit (world time, not real time). */
  deathT = 0;
  reviveAvailable: boolean;
  revived = false;
  choices: Choice[] | null = null;
  /** Whose turn it is to pick from `choices`. */
  choosing: Owner = 0;
  treasure: Treasure | null = null;
  pendingLevels = 0;
  boss: Enemy | null = null;
  /** Half the diagonal of the visible area, in world pixels; spawns happen just beyond it. */
  viewR = 700;
  /** Co-op: how far apart the two may get, so both always fit on the shared screen. */
  leashX = Infinity;
  leashY = Infinity;
  /** 0..1, lets the renderer ask for fewer particles when the frame rate drops. */
  particleScale = 1;

  readonly enemies: Enemy[] = [];
  enemyCount = 0;
  readonly projectiles: Projectile[] = [];
  projectileCount = 0;
  readonly drops: Drop[] = [];
  dropCount = 0;
  readonly particles: Particle[] = [];
  private particleCursor = 0;
  readonly texts: DamageText[] = [];
  private textCursor = 0;
  fx: Fx[] = [];
  vortices: Vortex[] = [];
  chests: Chest[] = [];
  meteors: Meteor[] = [];
  burns: BurnZone[] = [];
  mines: Mine[] = [];
  clones: Clone[] = [];
  lasers: Laser[] = [];
  /** Late enemy kinds whose arrival has been announced. */
  private readonly arrived = new Set<EnemyKind>();
  strikes: Strike[] = [];
  waves: Wave[] = [];
  /** A full-screen flash after a nuke: 0..1, fading out. */
  flash = 0;
  /** Time Warp: speed of enemies and their shots inside a field. */
  private warpSpeed = 1;

  private uid = 1;
  private stamp = 1;
  private spawnAcc = 0;
  private nextHorde = 30;
  private nextElite = 38;
  private nextBoss = 180;
  private mergeCursor = 0;
  private readonly gridHead = new Int32Array(GRID_SIZE);
  private readonly gridNext = new Int32Array(MAX_ENEMIES);
  private readonly query = new Int32Array(MAX_ENEMIES);

  constructor(options: WorldOptions) {
    this.rng = mulberry32(options.seed ?? Date.now());
    this.reviveAvailable = options.revive ?? false;
    this.difficulty = options.difficulty ?? 'normal';
    this.mode = DIFFICULTY_INFO[this.difficulty];
    for (let i = 0; i < MAX_ENEMIES; i++) this.enemies.push(blankEnemy());
    for (let i = 0; i < MAX_PROJECTILES; i++) this.projectiles.push(blankProjectile());
    for (let i = 0; i < MAX_DROPS; i++)
      this.drops.push({ kind: 'gem', x: 0, y: 0, value: 0, pulled: false });
    for (let i = 0; i < MAX_PARTICLES; i++)
      this.particles.push({ x: 0, y: 0, vx: 0, vy: 0, life: 0, max: 1, color: '#fff', size: 2 });
    for (let i = 0; i < MAX_TEXTS; i++)
      this.texts.push({ x: 0, y: 0, value: 0, life: 0, crit: false, label: '', color: '#fff' });
    this.addFighter(options, options.starter);
    if (options.partner) {
      this.addFighter(options, options.partner.starter);
      this.fighters[0]!.player.x = -45;
      this.fighters[1]!.player.x = 45;
    }
    this.f = this.fighters[0]!;
    this.gridHead.fill(-1);
  }

  private addFighter(options: WorldOptions, starter: WeaponId | undefined) {
    const stats = { ...options.stats };
    const statLevels = {} as Record<StatId, number>;
    const boostLevels = {} as Record<BoostId, number>;
    for (const id of STAT_IDS) statLevels[id] = 0;
    for (const id of BOOST_IDS) boostLevels[id] = 0;
    for (const id of options.boosts ?? []) {
      STAT_BOOSTS[id].apply(stats);
      statLevels[id]++;
    }
    const first = starter && STARTERS.includes(starter) ? starter : 'blade';
    const weapons: OwnedWeapon[] = [{ id: first, level: 1, timer: 0.4, alt: 0 }];
    for (const [i, { id, level }] of (options.loadout ?? []).entries()) {
      if (!WEAPONS[id]) continue;
      const lv = Math.max(1, Math.min(MAX_WEAPON_LEVEL, Math.floor(level)));
      const have = weapons.find((x) => x.id === id);
      if (have) have.level = Math.max(have.level, lv);
      // Staggered so a big loadout doesn't all fire on the first frame.
      else weapons.push({ id, level: lv, timer: 0.6 + i * 0.2, alt: 0 });
    }
    const player: Player = {
      x: 0,
      y: 0,
      hp: stats.maxHp,
      moveX: 0,
      moveY: 0,
      facing: 0,
      aim: 0,
      swing: 0,
      dashT: 0,
      dashCd: 0,
      dashX: 0,
      dashY: 0,
      inv: 0,
      flash: 0,
      walk: 0,
      moving: false,
      held: first,
      barrier: stats.barrier,
      barrierT: 0,
      deflectT: 0,
    };
    this.fighters.push({
      index: this.fighters.length,
      player,
      stats,
      statLevels,
      boostLevels,
      weapons,
      orbs: [],
      orbSpin: 0,
      flails: [],
      flailSpin: 0,
      beams: [],
      beamLength: 0,
      beamSpin: 0,
      auraRadius: 0,
      warpRadius: 0,
      down: false,
      downT: 0,
      downDir: 1,
      reviveT: 0,
    });
  }

  get player(): Player {
    return this.f.player;
  }
  get stats(): PlayerStats {
    return this.f.stats;
  }
  get statLevels(): Record<StatId, number> {
    return this.f.statLevels;
  }
  get boostLevels(): Record<BoostId, number> {
    return this.f.boostLevels;
  }
  get weapons(): OwnedWeapon[] {
    return this.f.weapons;
  }
  set weapons(list: OwnedWeapon[]) {
    this.f.weapons = list;
  }

  get coop(): boolean {
    return this.fighters.length > 1;
  }

  /** Works on behalf of this fighter from here on: hits and heals use their stats. */
  private use(index: Owner) {
    this.f = this.fighters[index]!;
  }

  /** The fighter an enemy at (x, y) goes for: the closest one still standing. */
  target(x: number, y: number): Fighter {
    let best = this.fighters[0]!;
    let bestD = Infinity;
    for (const f of this.fighters) {
      if (f.down && !this.dead) continue;
      const d = (f.player.x - x) ** 2 + (f.player.y - y) ** 2;
      if (d < bestD) {
        bestD = d;
        best = f;
      }
    }
    return best;
  }

  /** The middle of everyone still standing: the horde closes in around it. */
  centre(): { x: number; y: number } {
    let x = 0;
    let y = 0;
    let n = 0;
    for (const f of this.fighters) {
      if (f.down && !this.dead) continue;
      x += f.player.x;
      y += f.player.y;
      n++;
    }
    return { x: x / n, y: y / n };
  }

  /** Whether (x, y) is inside anyone's Time Warp field. */
  private inWarp(x: number, y: number): boolean {
    for (const f of this.fighters)
      if (f.warpRadius > 0 && Math.hypot(x - f.player.x, y - f.player.y) < f.warpRadius)
        return true;
    return false;
  }

  /** Limits on how much can be on the field at once, shared out per fighter. */
  private room(perFighter: number): number {
    return perFighter * this.fighters.length;
  }

  get paused(): boolean {
    return this.dead || this.choices !== null || this.treasure !== null;
  }

  get xpNeeded(): number {
    return xpForLevel(this.level);
  }

  /** Advances the fight by one fixed step. */
  step(dt = STEP): void {
    if (this.paused) return;
    this.t += dt;
    this.buildGrid();
    for (const f of this.fighters) {
      if (f.down) continue;
      this.f = f;
      this.updatePlayer(dt);
      this.updateDefence(dt);
    }
    if (this.coop) this.updateRevives(dt);
    this.spawn(dt);
    this.updateEnemies(dt);
    this.updateWeapons(dt);
    this.updateProjectiles(dt);
    this.updateVortices(dt);
    this.updateMeteors(dt);
    this.updateStrikes(dt);
    this.updateMines(dt);
    this.updateClones(dt);
    this.updateLasers(dt);
    this.updateDrops(dt);
    this.updateChests(dt);
    this.sweepDead();
    this.updateEffects(dt);
    if (this.pendingLevels > 0 && !this.choices && !this.treasure && !this.dead) {
      this.pendingLevels--;
      this.offerCards(0);
    }
    this.settle();
  }

  /** Between steps `player` and `stats` must mean someone in particular: see `f`. */
  private settle() {
    if (this.dead && this.fallen) this.f = this.fallen;
    else this.use(this.choices ? this.choosing : 0);
  }

  // ── Player ─────────────────────────────────────────────────────────────────

  dash(index: Owner = 0): boolean {
    const f = this.fighters[index];
    if (!f || f.down) return false;
    const p = f.player;
    if (this.paused || p.dashCd > 0) return false;
    let dx = p.moveX;
    let dy = p.moveY;
    if (dx === 0 && dy === 0) {
      dx = Math.cos(p.facing);
      dy = Math.sin(p.facing);
    }
    const len = Math.hypot(dx, dy) || 1;
    p.dashX = dx / len;
    p.dashY = dy / len;
    p.dashT = 0.2;
    p.dashCd = 2.2;
    p.inv = Math.max(p.inv, 0.4);
    return true;
  }

  private updatePlayer(dt: number) {
    const p = this.player;
    const s = this.stats;
    p.dashCd = Math.max(0, p.dashCd - dt);
    p.inv = Math.max(0, p.inv - dt);
    p.flash = Math.max(0, p.flash - dt);
    p.swing = Math.max(0, p.swing - dt);
    let mx = p.moveX;
    let my = p.moveY;
    const len = Math.hypot(mx, my);
    if (len > 1) {
      mx /= len;
      my /= len;
    }
    if (p.dashT > 0) {
      p.dashT -= dt;
      p.x += p.dashX * s.speed * 3.4 * dt;
      p.y += p.dashY * s.speed * 3.4 * dt;
      if (this.rng() < 0.9 * this.particleScale)
        this.particle(p.x, p.y - 18, 0, 0, 0.35, '#7fe9ff', 5);
    } else {
      p.x += mx * s.speed * dt;
      p.y += my * s.speed * dt;
    }
    if (this.coop) this.leash(p);
    p.moving = len > 0.05;
    if (p.moving) {
      p.facing = Math.atan2(my, mx);
      p.walk += dt * 11 * Math.min(1, len);
    }
    if (s.regen > 0) p.hp = Math.min(s.maxHp, p.hp + s.regen * dt);
  }

  /** Stops a fighter at the edge of the shared screen while their partner is up. */
  private leash(p: Player) {
    const mate = this.fighters.find((f) => f !== this.f && !f.down)?.player;
    if (!mate) return;
    p.x = Math.max(mate.x - this.leashX, Math.min(mate.x + this.leashX, p.x));
    p.y = Math.max(mate.y - this.leashY, Math.min(mate.y + this.leashY, p.y));
  }

  /** Co-op: a fighter standing by a fallen partner gets them back on their feet. */
  private updateRevives(dt: number) {
    for (const f of this.fighters) {
      if (!f.down) continue;
      f.downT += dt;
      const p = f.player;
      const helped = this.fighters.some(
        (o) => !o.down && Math.hypot(o.player.x - p.x, o.player.y - p.y) < REVIVE_RANGE,
      );
      f.reviveT = helped ? f.reviveT + dt : Math.max(0, f.reviveT - dt * 0.5);
      if (f.reviveT < REVIVE_TIME) continue;
      f.down = false;
      f.reviveT = 0;
      p.hp = f.stats.maxHp * 0.5;
      p.inv = 2;
      // A shove clears some room to stand up in.
      const n = this.queryCircle(p.x, p.y, 160);
      for (let i = 0; i < n; i++) {
        const e = this.enemies[this.query[i]!]!;
        const d = Math.hypot(e.x - p.x, e.y - p.y) || 1;
        e.kx += ((e.x - p.x) / d) * 700;
        e.ky += ((e.y - p.y) / d) * 700;
      }
      this.addFx('nova', p.x, p.y, 0, 160, 0.6, '#7dffb2');
      this.addLabel(p.x, p.y - 60, 'BACK UP!', '#7dffb2', true);
    }
  }

  /** Heals a fighter who is on their feet. */
  private heal(f: Fighter, amount: number) {
    if (!f.down) f.player.hp = Math.min(f.stats.maxHp, f.player.hp + amount);
  }

  /** Barrier recharge and the Deflector zapping enemy shots that come close. */
  private updateDefence(dt: number) {
    const p = this.player;
    const s = this.stats;
    if (p.barrier < s.barrier) {
      p.barrierT -= dt;
      if (p.barrierT <= 0) {
        p.barrier++;
        p.barrierT = s.barrierCd;
        this.addFx('ring', p.x, p.y - 16, 0, 40, 0.35, '#7fe9ff');
      }
    }
    if (s.deflect <= 0) return;
    p.deflectT -= dt;
    if (p.deflectT > 0) return;
    const cy = p.y - 16;
    let best: Projectile | null = null;
    let bestD = s.deflectR;
    for (let i = 0; i < this.projectileCount; i++) {
      const q = this.projectiles[i]!;
      if (!isEnemyShot(q.kind) || q.life <= 0) continue;
      const d = Math.hypot(q.x - p.x, q.y - cy);
      if (d < bestD) {
        bestD = d;
        best = q;
      }
    }
    if (!best) return;
    p.deflectT = s.deflect;
    this.addFx('bolt', p.x, cy, 0, 0, 0.16, '#7fe9ff', [p.x, cy, best.x, best.y]);
    if (this.rng() < s.reflect) this.reflectShot(best);
    else {
      this.burst(best.x, best.y, '#7fe9ff', 6);
      best.life = 0;
    }
  }

  /** Turns an enemy shot around into one of yours (Mirror Ward). */
  private reflectShot(q: Projectile) {
    q.kind = 'bullet';
    q.vx *= -1.4;
    q.vy *= -1.4;
    q.life = 1.4;
    q.damage = 30 * this.stats.might * Math.sqrt(enemyHpScale(this.t) * this.mode.enemyHp);
    q.pierce = 3;
    q.radius = 6;
    q.blast = 0;
    q.color = '#bff6ff';
    q.hits.fill(0);
    q.hitN = 0;
    q.by = this.f.index;
    this.addLabel(q.x, q.y - 10, 'Reflect', '#bff6ff');
  }

  /**
   * Damages the current fighter. `by` is the enemy that hit (in melee, or the source of a shot), and
   * `shot` the kind of shot, so a fatal hit can say what killed them.
   */
  hurtPlayer(
    amount: number,
    by?: { kind: EnemyKind; x: number; y: number; enemy?: Enemy | null },
    shot = false,
  ) {
    const f = this.f;
    const p = f.player;
    if (p.inv > 0 || f.down) return;
    if (this.stats.dodge > 0 && this.rng() < this.stats.dodge) {
      p.inv = 0.15;
      this.addLabel(p.x, p.y - 46, 'Dodge', '#c3f7ff');
      return;
    }
    if (p.barrier > 0) {
      if (p.barrier === this.stats.barrier) p.barrierT = this.stats.barrierCd;
      p.barrier--;
      p.inv = 0.3;
      this.addFx('ring', p.x, p.y - 16, 0, 60, 0.35, '#7fe9ff');
      this.addLabel(p.x, p.y - 46, 'Blocked', '#7fe9ff');
      return;
    }
    const dmg = Math.max(
      1,
      amount * enemyDamageScale(this.t) * this.mode.enemyDamage - this.stats.armor,
    );
    p.hp -= dmg;
    p.flash = 0.25;
    p.inv = 0.3;
    if (p.hp > 0) return;
    // The Forge's second life is kept for when it would otherwise be over.
    const last = this.fighters.every((o) => o === f || o.down);
    if (last && this.reviveAvailable) {
      this.reviveAvailable = false;
      this.revived = true;
      p.hp = this.stats.maxHp * 0.6;
      p.inv = 2.5;
      const n = this.queryCircle(p.x, p.y, 300);
      for (let i = 0; i < n; i++) {
        const e = this.enemies[this.query[i]!]!;
        if (e.kind !== 'boss') this.hitEnemy(e, 99999, p.x, p.y, 0, false);
      }
      this.addFx('nova', p.x, p.y, 0, 300, 0.8, '#fff6a8');
      return;
    }
    p.hp = 0;
    p.moving = false;
    p.dashT = 0;
    f.down = true;
    f.downT = 0;
    f.downDir = by && p.x < by.x ? -1 : 1;
    f.reviveT = 0;
    if (!last) {
      this.burst(p.x, p.y - 18, '#ffffff', 40);
      this.addLabel(p.x, p.y - 60, `P${f.index + 1} IS DOWN!`, '#ff5a7a', true);
      return;
    }
    this.dead = true;
    this.fallen = f;
    this.deathT = 0;
    if (by) {
      const def = DEATH_CAUSE[by.kind];
      this.killer = {
        cause: (shot ? def.shot : undefined) ?? def.melee,
        color: ENEMIES[by.kind].color,
        x: by.x,
        y: by.y,
        enemy: by.enemy ?? null,
      };
    } else {
      this.killer = {
        cause: 'Overwhelmed by the horde',
        color: '#ff4fa3',
        x: p.x,
        y: p.y,
        enemy: null,
      };
    }
    this.burst(p.x, p.y - 18, '#ffffff', 40);
  }

  /**
   * After the fatal hit the fight plays on in slow motion (the caller passes a small `dt`):
   * the killer's blow finishes, the horde closes in and the body falls. Nothing new spawns
   * and the fighter's skills stop.
   */
  stepDeath(dt = STEP): void {
    if (!this.dead) return;
    this.deathT += dt;
    for (const f of this.fighters) f.downT += dt;
    this.buildGrid();
    this.updateEnemies(dt);
    this.updateProjectiles(dt);
    this.sweepDead();
    this.updateEffects(dt);
    const k = this.killer;
    if (k?.enemy) {
      if (k.enemy.dead) k.enemy = null;
      else {
        k.x = k.enemy.x;
        k.y = k.enemy.y;
      }
    }
    this.settle();
  }

  // ── Spatial grid ───────────────────────────────────────────────────────────

  private cellKey(cx: number, cy: number) {
    return (Math.imul(cx, 73856093) ^ Math.imul(cy, 19349663)) & GRID_MASK;
  }

  private buildGrid() {
    this.gridHead.fill(-1);
    for (let i = 0; i < this.enemyCount; i++) {
      const e = this.enemies[i]!;
      const h = this.cellKey(Math.floor(e.x / CELL), Math.floor(e.y / CELL));
      this.gridNext[i] = this.gridHead[h]!;
      this.gridHead[h] = i;
    }
  }

  /**
   * Collects living enemies whose body overlaps the circle into `this.query`
   * and returns how many there are. Only enemies present when the grid was built are seen.
   */
  queryCircle(x: number, y: number, r: number): number {
    const stamp = ++this.stamp;
    const reach = r + 40;
    const x0 = Math.floor((x - reach) / CELL);
    const x1 = Math.floor((x + reach) / CELL);
    const y0 = Math.floor((y - reach) / CELL);
    const y1 = Math.floor((y + reach) / CELL);
    let n = 0;
    for (let cy = y0; cy <= y1; cy++) {
      for (let cx = x0; cx <= x1; cx++) {
        let i = this.gridHead[this.cellKey(cx, cy)]!;
        while (i !== -1) {
          const e = this.enemies[i]!;
          if (e.stamp !== stamp && !e.dead && i < this.enemyCount) {
            e.stamp = stamp;
            const dx = e.x - x;
            const dy = e.y - y;
            const rr = r + e.radius;
            if (dx * dx + dy * dy < rr * rr) this.query[n++] = i;
          }
          i = this.gridNext[i]!;
        }
      }
    }
    return n;
  }

  private nearestEnemy(x: number, y: number, maxR: number, skip?: Set<number>): Enemy | null {
    let best: Enemy | null = null;
    let bestD = maxR * maxR;
    for (let i = 0; i < this.enemyCount; i++) {
      const e = this.enemies[i]!;
      if (e.dead || e.spawnT > 0.25 || (skip && skip.has(e.uid))) continue;
      const dx = e.x - x;
      const dy = e.y - y;
      const d = dx * dx + dy * dy;
      if (d < bestD) {
        bestD = d;
        best = e;
      }
    }
    return best;
  }

  private randomEnemyNear(x: number, y: number, maxR: number): Enemy | null {
    if (this.enemyCount === 0) return null;
    for (let tries = 0; tries < 12; tries++) {
      const e = this.enemies[Math.floor(this.rng() * this.enemyCount)]!;
      if (!e.dead && Math.hypot(e.x - x, e.y - y) < maxR) return e;
    }
    return this.nearestEnemy(x, y, maxR);
  }

  // ── Spawning ───────────────────────────────────────────────────────────────

  /** Whether `kind` has joined the horde yet: by time into the run and by player level. */
  private unlocked(kind: EnemyKind): boolean {
    const def = ENEMIES[kind];
    return def.from <= this.t && (def.level ?? 0) <= this.level;
  }

  private spawn(dt: number) {
    this.announceArrivals();
    const crowd = this.coop ? COOP_HORDE.spawn : 1;
    this.spawnAcc += spawnRate(this.t) * this.mode.spawn * crowd * dt;
    while (this.spawnAcc >= 1) {
      this.spawnAcc -= 1;
      const pos = this.ringPoint(0);
      this.spawnEnemy(this.pickKind(), pos.x, pos.y);
    }
    if (this.t >= this.nextHorde) {
      // A full ring closes in from every side.
      this.nextHorde += 45;
      const count = Math.min(140, 26 + Math.floor(this.t / 4));
      const kind: EnemyKind = this.t > 160 && this.rng() < 0.5 ? 'runner' : 'grunt';
      const r = this.viewR + 30;
      const c = this.centre();
      for (let i = 0; i < count; i++) {
        const a = (i / count) * Math.PI * 2;
        this.spawnEnemy(kind, c.x + Math.cos(a) * r, c.y + Math.sin(a) * r);
      }
    }
    if (this.t >= this.nextElite) {
      this.nextElite += 40;
      const pos = this.ringPoint(0);
      const kinds = (
        ['grunt', 'runner', 'brute', 'spitter', 'zombie', 'soldier', 'samurai'] as const
      ).filter((k) => this.unlocked(k));
      const kind = kinds[Math.floor(this.rng() * kinds.length)] ?? 'grunt';
      const e = this.spawnEnemy(kind, pos.x, pos.y, true);
      if (!e) {
        const c = this.centre();
        this.dropChest(c.x + 120, c.y, false);
      }
    }
    if (this.t >= this.nextBoss) {
      this.nextBoss += 180;
      const pos = this.ringPoint(0);
      const boss = this.spawnEnemy('boss', pos.x, pos.y, false, true);
      if (boss) this.boss = boss;
    }
  }

  private pickKind(): EnemyKind {
    let total = 0;
    for (const k of ENEMY_KINDS) if (k !== 'boss' && this.unlocked(k)) total += ENEMIES[k].weight;
    let roll = this.rng() * total;
    for (const k of ENEMY_KINDS) {
      if (k === 'boss' || !this.unlocked(k)) continue;
      roll -= ENEMIES[k].weight;
      if (roll <= 0) return k;
    }
    return 'grunt';
  }

  /** Late enemy kinds arrive with a banner and a squad, the first time the player is ready. */
  private announceArrivals() {
    let row = 0;
    for (const kind of ENEMY_KINDS) {
      const def = ENEMIES[kind];
      if (!def.level || this.arrived.has(kind) || !this.unlocked(kind)) continue;
      this.arrived.add(kind);
      const p = this.centre();
      // Several kinds at once (a big level jump) stack their banners instead of overlapping.
      this.addLabel(p.x, p.y - 90 - row * 30, `${def.name ?? kind} incoming!`, def.color, true);
      row++;
      const squad = kind === 'tank' ? 1 : 6;
      for (let i = 0; i < squad; i++) {
        const pos = this.ringPoint(0);
        this.spawnEnemy(kind, pos.x, pos.y, false, kind === 'tank');
      }
    }
  }

  /** A point just outside the view, biased toward where the players are heading. */
  private ringPoint(extra: number) {
    const c = this.centre();
    let a = this.rng() * Math.PI * 2;
    const up = this.fighters.filter((f) => !f.down);
    const p = (up.length > 1 ? up[Math.floor(this.rng() * up.length)]! : (up[0] ?? this.f)).player;
    if (p.moving && this.rng() < 0.45) a = p.facing + (this.rng() - 0.5) * 1.6;
    const r = this.viewR + 30 + extra + this.rng() * 90;
    return { x: c.x + Math.cos(a) * r, y: c.y + Math.sin(a) * r };
  }

  spawnEnemy(kind: EnemyKind, x: number, y: number, elite = false, force = false): Enemy | null {
    // Bosses may push past the cap by recycling the oldest enemy's slot.
    if (this.enemyCount >= MAX_ENEMIES && !force) return null;
    const e =
      this.enemyCount < MAX_ENEMIES
        ? this.enemies[this.enemyCount++]!
        : this.enemies[Math.floor(this.rng() * this.enemyCount)]!;
    const def = ENEMIES[kind];
    // Tougher the longer the run goes, and the higher the player's level.
    const hpScale =
      enemyHpScale(this.t) *
      this.mode.enemyHp *
      enemyLevelHp(this.level) *
      (this.coop ? COOP_HORDE.hp : 1);
    e.uid = this.uid++;
    e.kind = kind;
    e.def = def;
    e.x = x;
    e.y = y;
    e.kx = 0;
    e.ky = 0;
    e.elite = elite;
    e.maxHp = def.hp * hpScale * (elite ? 6 : 1);
    e.hp = e.maxHp;
    e.radius = def.radius * (elite ? 1.3 : 1);
    e.scale = def.scale * (elite ? 1.35 : 1);
    e.speed = def.speed * (elite ? 1.08 : 1) * (0.92 + this.rng() * 0.16);
    e.damage = def.damage * (elite ? 1.5 : 1) * enemyLevelDamage(this.level);
    e.slow = 0;
    e.flash = 0;
    e.atk = 0.5;
    e.orbCd = 0;
    e.stun = 0;
    e.frozen = false;
    e.warp = 0;
    e.shootCd = 1 + this.rng() * 2;
    e.charge = kind === 'boss' ? 4 : kind === 'samurai' ? 1.5 + this.rng() * 1.5 : 0;
    e.phase = this.rng() * 10;
    e.spawnT = 0.35;
    e.dead = false;
    return e;
  }

  // ── Enemies ────────────────────────────────────────────────────────────────

  private updateEnemies(dt: number) {
    const recycle = this.viewR * 1.7 + 220;
    const knockDecay = Math.exp(-9 * dt);
    for (let i = 0; i < this.enemyCount; i++) {
      const e = this.enemies[i]!;
      if (e.dead) continue;
      e.flash = Math.max(0, e.flash - dt);
      e.atk -= dt;
      e.orbCd -= dt;
      e.slow -= dt;
      e.warp -= dt;
      if (e.stun > 0) {
        e.stun -= dt;
        if (e.stun <= 0) e.frozen = false;
      }
      const stunned = e.stun > 0;
      const warped = e.warp > 0;
      e.spawnT = Math.max(0, e.spawnT - dt);
      this.f = this.target(e.x, e.y);
      const p = this.f.player;
      let dx = p.x - e.x;
      let dy = p.y - e.y;
      const d = Math.hypot(dx, dy) || 1;
      dx /= d;
      dy /= d;
      if (d > recycle) {
        // Too far behind to matter: bring it back around the player.
        const pos = this.ringPoint(0);
        e.x = pos.x;
        e.y = pos.y;
        e.spawnT = 0.35;
        continue;
      }
      let speed = e.speed * (e.slow > 0 ? 0.45 : 1) * (warped ? this.warpSpeed : 1);
      let vx = dx;
      let vy = dy;
      if (stunned) {
        speed = 0;
      } else if (e.kind === 'spitter') {
        e.shootCd -= warped ? dt * this.warpSpeed : dt;
        if (d < 190) {
          vx = -dx * 0.7;
          vy = -dy * 0.7;
        } else if (d < 280) {
          vx = -dy;
          vy = dx;
          speed *= 0.6;
        }
        if (e.shootCd <= 0 && d < 420) {
          e.shootCd = 2.4 + this.rng();
          this.fireProjectile(
            'spit',
            e.x,
            e.y - 20 * e.scale,
            dx * 260,
            dy * 260,
            2.2,
            e.damage,
            1,
            7,
            0,
            '#2ee6a6',
          );
        }
      } else if (e.kind === 'soldier') {
        // Holds a firing distance and shoots three-round bursts.
        const edt = warped ? dt * this.warpSpeed : dt;
        e.shootCd -= edt;
        if (d < 230) {
          vx = -dx * 0.8;
          vy = -dy * 0.8;
        } else if (d < 330) {
          vx = -dy;
          vy = dx;
          speed *= 0.5;
        }
        if (e.shootCd <= 0 && d < 520) {
          if (e.charge <= 0) e.charge = 3;
          e.charge--;
          e.shootCd = e.charge > 0 ? 0.14 : 2.2 + this.rng() * 0.8;
          const spread = (this.rng() - 0.5) * 0.12;
          const a = Math.atan2(dy, dx) + spread;
          this.fireProjectile(
            'shot',
            e.x + Math.cos(a) * 16,
            e.y - 22 * e.scale,
            Math.cos(a) * 430,
            Math.sin(a) * 430,
            1.6,
            e.damage,
            1,
            4,
            0,
            '#ffe08a',
          );
        }
      } else if (e.kind === 'samurai') {
        // Closes in, then lunges with a slash.
        e.charge -= warped ? dt * this.warpSpeed : dt;
        if (e.charge < 0) {
          if (e.charge + dt >= 0)
            this.addFx('slash', e.x, e.y - 14, Math.atan2(dy, dx), 60, 0.25, '#ff4040');
          speed *= 4.2;
          if (e.charge < -0.32) e.charge = 2 + this.rng() * 1.5;
        } else if (d > 190) {
          speed *= 1.1;
        }
      } else if (e.kind === 'tank') {
        // Rolls in slowly and lobs shells that burst where the player stood.
        e.shootCd -= warped ? dt * this.warpSpeed : dt;
        if (d < 260) speed *= 0.3;
        if (e.shootCd <= 0 && d < 620) {
          e.shootCd = 3.2 + this.rng() * 1.2;
          const flight = Math.max(0.5, d / 300);
          this.fireProjectile(
            'shell',
            e.x + dx * 40,
            e.y - 30,
            (p.x - e.x) / flight,
            (p.y - 16 - e.y + 30) / flight,
            flight,
            e.damage,
            1,
            8,
            75,
            '#ffb347',
          );
          this.addFx('blast', e.x + dx * 52, e.y - 30, 0, 26, 0.25, '#ffd27a');
        }
      } else if (e.kind === 'boss') {
        e.charge -= warped ? dt * this.warpSpeed : dt;
        if (e.charge < 0) {
          speed *= 3.2;
          if (e.charge < -0.7) e.charge = 4 + this.rng() * 2;
        }
      }
      // Gentle separation so the horde spreads into a crowd instead of one blob.
      let sx = 0;
      let sy = 0;
      let seen = 0;
      const cx = Math.floor(e.x / CELL);
      const cy = Math.floor(e.y / CELL);
      for (let oy = -1; oy <= 1 && seen < 10; oy++) {
        for (let ox = -1; ox <= 1 && seen < 10; ox++) {
          let j = this.gridHead[this.cellKey(cx + ox, cy + oy)]!;
          while (j !== -1 && seen < 10) {
            if (j !== i) {
              const o = this.enemies[j]!;
              const ddx = e.x - o.x;
              const ddy = e.y - o.y;
              const min = e.radius + o.radius;
              const dd = ddx * ddx + ddy * ddy;
              if (dd < min * min && dd > 0.0001) {
                const dist = Math.sqrt(dd);
                const push = (min - dist) / dist;
                sx += ddx * push;
                sy += ddy * push;
                seen++;
              }
            }
            j = this.gridNext[j]!;
          }
        }
      }
      e.x += (vx * speed + e.kx) * dt + sx * 0.35;
      e.y += (vy * speed + e.ky) * dt + sy * 0.35;
      e.kx *= knockDecay;
      e.ky *= knockDecay;
      if (!stunned) e.phase += dt * (4 + speed * 0.05);
      // Touching the player.
      if (d < e.radius + PLAYER_R && e.atk <= 0 && e.spawnT <= 0 && !stunned) {
        e.atk = 0.8;
        if (e.kind === 'bomber') {
          this.hurtPlayer(e.damage, { kind: e.kind, x: e.x, y: e.y });
          this.addFx('blast', e.x, e.y, 0, 70, 0.4, '#ff7a1a');
          this.burst(e.x, e.y - 10, '#ffb347', 16);
          e.hp = 0;
          e.dead = true;
          this.kills++;
          this.dropGem(e.x, e.y, e.def.xp);
        } else {
          this.hurtPlayer(e.damage, { kind: e.kind, x: e.x, y: e.y, enemy: e });
        }
      }
    }
  }

  /** Damages an enemy. Returns true if this hit killed it. */
  hitEnemy(e: Enemy, amount: number, fromX: number, fromY: number, knock: number, text = true) {
    if (e.dead) return false;
    const crit = this.rng() < this.stats.crit;
    const dmg = amount * this.stats.might * (crit ? 2 : 1);
    e.hp -= dmg;
    e.flash = 0.12;
    if (knock > 0) {
      const dx = e.x - fromX;
      const dy = e.y - fromY;
      const d = Math.hypot(dx, dy) || 1;
      const k = knock / (e.scale * e.scale * (e.elite ? 2 : 1));
      e.kx += (dx / d) * k;
      e.ky += (dy / d) * k;
    }
    if (text) this.addText(e.x, e.y - 40 * e.scale, dmg, crit);
    if (e.hp > 0) return false;
    if (e.kind === 'zombie' && e.charge === 0 && this.rng() < 0.35) {
      // Some zombies climb back up once, at half health.
      e.charge = 1;
      e.hp = e.maxHp * 0.5;
      e.spawnT = 0.35;
      e.stun = Math.max(e.stun, 0.6);
      this.addLabel(e.x, e.y - 50 * e.scale, 'Rises!', '#8fe05a');
      return false;
    }
    e.dead = true;
    this.onKill(e);
    return true;
  }

  private onKill(e: Enemy) {
    this.kills++;
    this.burst(e.x, e.y - 18 * e.scale, e.def.color, e.kind === 'boss' ? 60 : e.elite ? 26 : 7);
    if (e.kind === 'boss') {
      if (this.boss === e) this.boss = null;
      this.dropChest(e.x, e.y, true);
      for (let i = 0; i < 14; i++)
        this.dropGem(e.x + (this.rng() - 0.5) * 120, e.y + (this.rng() - 0.5) * 120, 6);
      this.addFx('ring', e.x, e.y, 0, 220, 0.7, '#ff2e97');
      return;
    }
    if (e.elite) this.dropChest(e.x, e.y, false);
    this.dropGem(e.x, e.y, e.def.xp * (e.elite ? 5 : 1));
    const roll = this.rng();
    if (roll < 0.045) this.addDrop('coin', e.x + 8, e.y, 1 + Math.floor(this.rng() * 3));
    else if (roll < 0.052) this.addDrop('heart', e.x, e.y + 6, 30);
    else if (roll < 0.0535) this.addDrop('magnet', e.x, e.y + 6, 0);
  }

  private sweepDead() {
    for (let i = 0; i < this.enemyCount;) {
      if (this.enemies[i]!.dead) {
        const last = this.enemyCount - 1;
        const tmp = this.enemies[i]!;
        this.enemies[i] = this.enemies[last]!;
        this.enemies[last] = tmp;
        this.enemyCount--;
      } else i++;
    }
  }

  // ── Weapons ────────────────────────────────────────────────────────────────

  private updateWeapons(dt: number) {
    let warp = 1;
    for (const f of this.fighters) {
      this.f = f;
      f.orbs.length = 0;
      f.auraRadius = 0;
      f.beams.length = 0;
      f.warpRadius = 0;
      f.flails.length = 0;
      if (f.down) continue;
      const clock = f.weapons.find((w) => w.id === 'timewarp');
      // Two fields don't add up: the stronger one sets the pace.
      if (clock) warp = Math.min(warp, weaponStats('timewarp', clock.level).speed);
      this.runWeapons(f, dt);
    }
    if (warp < 1) this.warpSpeed = warp;
  }

  private runWeapons(f: Fighter, dt: number) {
    const p = f.player;
    const s = f.stats;
    for (const w of f.weapons) {
      const st = weaponStats(w.id, w.level);
      const count = WEAPONS[w.id].tags.includes('kill')
        ? st.count + Math.min(1, s.amount)
        : st.count + s.amount;
      if (w.id === 'flail') {
        f.flailSpin += st.speed * dt;
        const r = st.area * s.area;
        for (let k = 0; k < count; k++) {
          const a = f.flailSpin + (k / count) * Math.PI * 2;
          const bx = p.x + Math.cos(a) * r;
          const by = p.y - 16 + Math.sin(a) * r * 0.8;
          f.flails.push(bx, by);
          const m = this.queryCircle(bx, by + 14, 24);
          for (let q = 0; q < m; q++) {
            const e = this.enemies[this.query[q]!]!;
            if (e.orbCd > 0) continue;
            e.orbCd = st.cooldown * s.haste;
            this.hitEnemy(e, st.damage, p.x, p.y, 480);
            this.particle(bx, by, 0, -40, 0.25, '#ffffff', 5);
          }
        }
        continue;
      }
      if (w.id === 'prism') {
        f.beamSpin += st.speed * dt;
        f.beamLength = st.area * s.area;
        for (let k = 0; k < count; k++) f.beams.push(f.beamSpin + (k / count) * Math.PI * 2);
      } else if (w.id === 'timewarp') {
        f.warpRadius = st.area * s.area;
      }
      if (w.id === 'orbs') {
        f.orbSpin += st.speed * dt;
        const n = count;
        const r = st.area * s.area;
        for (let k = 0; k < n; k++) {
          const a = f.orbSpin + (k / n) * Math.PI * 2;
          const ox = p.x + Math.cos(a) * r;
          const oy = p.y - 16 + Math.sin(a) * r * 0.8;
          f.orbs.push(ox, oy);
          const m = this.queryCircle(ox, oy + 12, 14);
          for (let q = 0; q < m; q++) {
            const e = this.enemies[this.query[q]!]!;
            if (e.orbCd > 0) continue;
            e.orbCd = st.cooldown * s.haste;
            this.hitEnemy(e, st.damage, p.x, p.y, 160);
          }
        }
        continue;
      }
      if (w.id === 'aura') f.auraRadius = st.area * s.area;
      w.timer -= dt;
      if (w.timer > 0) continue;
      w.timer = Math.max(0.08, st.cooldown * s.haste);
      this.fire(w, st, count);
    }
  }

  private fire(w: OwnedWeapon, st: ReturnType<typeof weaponStats>, count: number) {
    const p = this.player;
    const s = this.stats;
    const px = p.x;
    const py = p.y;
    switch (w.id) {
      case 'blade': {
        const reach = st.area * s.area;
        const target = this.nearestEnemy(px, py, reach * 1.8);
        const base = target ? Math.atan2(target.y - py, target.x - px) : p.facing;
        p.aim = base;
        p.swing = 0.25;
        p.held = 'blade';
        for (let k = 0; k < count; k++) {
          const a = base + (k % 2 === 1 ? Math.PI : 0) + Math.floor(k / 2) * 0.9;
          this.addFx('slash', px, py - 14, a, reach, st.duration, WEAPONS.blade.color);
          const n = this.queryCircle(px, py, reach);
          for (let q = 0; q < n; q++) {
            const e = this.enemies[this.query[q]!]!;
            if (Math.abs(angleDiff(Math.atan2(e.y - py, e.x - px), a)) < 1.25)
              this.hitEnemy(e, st.damage, px, py, 260);
          }
        }
        return;
      }
      case 'spear': {
        const len = st.area * s.area;
        const skip = new Set<number>();
        for (let k = 0; k < count; k++) {
          const target = this.nearestEnemy(px, py, len * 1.4, skip);
          if (target) skip.add(target.uid);
          const a = target
            ? Math.atan2(target.y - py, target.x - px)
            : p.facing + (k * Math.PI * 2) / count;
          if (k === 0) {
            p.aim = a;
            p.swing = 0.25;
            p.held = 'spear';
          }
          const ux = Math.cos(a);
          const uy = Math.sin(a);
          this.addFx('thrust', px, py - 14, a, len, st.duration, WEAPONS.spear.color);
          const n = this.queryCircle(px + (ux * len) / 2, py + (uy * len) / 2, len / 2 + 10);
          for (let q = 0; q < n; q++) {
            const e = this.enemies[this.query[q]!]!;
            const rx = e.x - px;
            const ry = e.y - py;
            const along = rx * ux + ry * uy;
            const across = Math.abs(rx * uy - ry * ux);
            if (along > -10 && along < len && across < 16 + e.radius)
              this.hitEnemy(e, st.damage, px, py, 200);
          }
        }
        return;
      }
      case 'bow':
      case 'pistol':
      case 'shotgun': {
        const range = w.id === 'shotgun' ? 300 : 700;
        const target = this.nearestEnemy(px, py, range);
        const base = target ? Math.atan2(target.y - py, target.x - px) : p.facing;
        p.aim = base;
        const n = w.id === 'shotgun' ? st.count + s.amount * 2 : count;
        const spread = w.id === 'shotgun' ? 0.65 : w.id === 'bow' ? 0.16 : 0.08;
        const kind = w.id === 'bow' ? 'arrow' : w.id === 'pistol' ? 'bullet' : 'pellet';
        w.alt++;
        for (let k = 0; k < n; k++) {
          const off = n === 1 ? 0 : (k / (n - 1) - 0.5) * spread * (w.id === 'shotgun' ? 1 : n);
          const a = base + off + (w.id === 'shotgun' ? (this.rng() - 0.5) * 0.08 : 0);
          const hand = w.id === 'pistol' ? (w.alt % 2 === 0 ? 6 : -6) : 0;
          const sp = st.speed * (w.id === 'shotgun' ? 0.85 + this.rng() * 0.3 : 1);
          this.fireProjectile(
            kind,
            px + Math.cos(a + 1.57) * hand,
            py - 16 + Math.sin(a + 1.57) * hand,
            Math.cos(a) * sp,
            Math.sin(a) * sp,
            st.duration,
            st.damage,
            st.pierce,
            st.area,
            0,
            WEAPONS[w.id].color,
          );
        }
        return;
      }
      case 'rocket':
      case 'fireball': {
        for (let k = 0; k < count; k++) {
          const target =
            k === 0 ? this.nearestEnemy(px, py, 650) : this.randomEnemyNear(px, py, 650);
          const a = target
            ? Math.atan2(target.y - py, target.x - px)
            : p.facing + (this.rng() - 0.5) * 2;
          if (k === 0) p.aim = a;
          this.fireProjectile(
            w.id,
            px,
            py - 18,
            Math.cos(a) * st.speed,
            Math.sin(a) * st.speed,
            st.duration,
            st.damage,
            1,
            w.id === 'rocket' ? 7 : 10,
            st.area * s.area,
            WEAPONS[w.id].color,
          );
        }
        return;
      }
      case 'lightning': {
        const range = st.area * s.area;
        for (let k = 0; k < count; k++) {
          const first =
            k === 0 ? this.nearestEnemy(px, py, 480) : this.randomEnemyNear(px, py, 480);
          if (!first) return;
          const hit = new Set<number>();
          const points = [px, py - 30];
          let cur: Enemy | null = first;
          for (let j = 0; j < st.pierce + 1 && cur; j++) {
            hit.add(cur.uid);
            points.push(cur.x, cur.y - 18 * cur.scale);
            this.hitEnemy(cur, st.damage, cur.x, cur.y - 1, 40);
            this.particle(cur.x, cur.y - 18, 0, -20, 0.3, '#c9ecff', 6);
            const n = this.queryCircle(cur.x, cur.y, range);
            let next: Enemy | null = null;
            let best = Infinity;
            for (let q = 0; q < n; q++) {
              const e = this.enemies[this.query[q]!]!;
              if (hit.has(e.uid) || e.dead) continue;
              const d = Math.hypot(e.x - cur.x, e.y - cur.y);
              if (d < best) {
                best = d;
                next = e;
              }
            }
            cur = next;
          }
          this.addFx('bolt', px, py, 0, 0, st.duration, WEAPONS.lightning.color, points);
        }
        return;
      }
      case 'nova': {
        const r = st.area * s.area;
        this.addFx('nova', px, py, 0, r, 0.55, WEAPONS.nova.color);
        const n = this.queryCircle(px, py, r);
        for (let q = 0; q < n; q++) {
          const e = this.enemies[this.query[q]!]!;
          e.slow = st.duration;
          this.hitEnemy(e, st.damage, px, py, 320);
        }
        return;
      }
      case 'vortex': {
        for (let k = 0; k < count && this.vortices.length < this.room(8); k++) {
          const target = this.randomEnemyNear(px, py, 480);
          const a = this.rng() * Math.PI * 2;
          const x = target ? target.x : px + Math.cos(a) * 200;
          const y = target ? target.y : py + Math.sin(a) * 200;
          this.vortices.push({
            by: this.f.index,
            x,
            y,
            radius: st.area * s.area,
            life: st.duration,
            max: st.duration,
            damage: st.damage,
            pull: st.speed,
            tick: 0,
          });
        }
        return;
      }
      case 'aura': {
        const r = st.area * s.area;
        const n = this.queryCircle(px, py, r);
        for (let q = 0; q < n; q++) {
          const e = this.enemies[this.query[q]!]!;
          this.hitEnemy(e, st.damage, px, py, 60, n < 60);
        }
        return;
      }
      case 'quake': {
        const r = st.area * s.area;
        p.swing = 0.25;
        this.addFx('quake', px, py, this.rng() * Math.PI, r, 0.6, WEAPONS.quake.color);
        this.burst(px, py, '#c9a26b', 14);
        const n = this.queryCircle(px, py, r);
        for (let q = 0; q < n; q++) {
          const e = this.enemies[this.query[q]!]!;
          this.stunEnemy(e, st.duration, false);
          this.hitEnemy(e, st.damage, px, py, 520, n < 40);
        }
        return;
      }
      case 'iceprison': {
        const r = st.area * s.area;
        for (let k = 0; k < count; k++) {
          const target = this.crowdedEnemy(px, py, 460);
          if (!target) return;
          const tx = target.x;
          const ty = target.y;
          this.addFx('ice', tx, ty, this.rng() * Math.PI, r, 0.7, WEAPONS.iceprison.color);
          this.burst(tx, ty - 16, '#dff8ff', 12);
          const n = this.queryCircle(tx, ty, r);
          for (let q = 0; q < n; q++) {
            const e = this.enemies[this.query[q]!]!;
            this.stunEnemy(e, st.duration, true);
            this.hitEnemy(e, st.damage, tx, ty, 0, n < 30);
          }
        }
        return;
      }
      case 'magnetpulse': {
        this.pullPoints();
        this.addFx('magnet', px, py, 0, st.area, st.duration, WEAPONS.magnetpulse.color, [
          this.f.index,
        ]);
        return;
      }
      case 'glaive': {
        for (let k = 0; k < count; k++) {
          const target =
            k === 0 ? this.nearestEnemy(px, py, 520) : this.randomEnemyNear(px, py, 520);
          const a = target
            ? Math.atan2(target.y - py, target.x - px)
            : p.facing + (k - (count - 1) / 2) * 0.9;
          // Thrown hard enough to reach `area` before it turns back.
          const sp = Math.sqrt(2 * 1150 * st.area * s.area);
          this.fireProjectile(
            'glaive',
            px,
            py - 18,
            Math.cos(a) * sp,
            Math.sin(a) * sp,
            st.duration,
            st.damage,
            st.pierce,
            16,
            0,
            WEAPONS.glaive.color,
          );
        }
        return;
      }
      case 'mines': {
        for (let k = 0; k < count && this.mines.length < this.room(24); k++) {
          const a = this.rng() * Math.PI * 2;
          const r = 30 + this.rng() * 50;
          this.mines.push({
            by: this.f.index,
            x: px + Math.cos(a) * r,
            y: py + Math.sin(a) * r * 0.6,
            arm: 0.6,
            life: st.duration,
            radius: st.area * s.area,
            damage: st.damage,
          });
        }
        return;
      }
      case 'flask': {
        for (let k = 0; k < count && this.burns.length < this.room(16); k++) {
          const target =
            k === 0 ? this.crowdedEnemy(px, py, 460) : this.randomEnemyNear(px, py, 460);
          const a = this.rng() * Math.PI * 2;
          const x = target ? target.x : px + Math.cos(a) * 180;
          const y = target ? target.y : py + Math.sin(a) * 180;
          const r = st.area * s.area;
          this.addFx('splash', x, y, 0, r, 0.5, WEAPONS.flask.color);
          this.burns.push({
            by: this.f.index,
            x,
            y,
            radius: r,
            life: st.duration,
            max: st.duration,
            damage: st.damage,
            tick: 0,
            color: WEAPONS.flask.color,
            slow: 0.5,
          });
        }
        return;
      }
      case 'breath': {
        const reach = st.area * s.area;
        const target = this.nearestEnemy(px, py, reach * 1.3);
        const base = target ? Math.atan2(target.y - py, target.x - px) : p.facing;
        p.aim = base;
        for (let k = 0; k < count; k++) {
          const a = base + (k % 2 === 1 ? Math.PI : 0);
          this.addFx('breath', px, py - 20, a, reach, st.duration, WEAPONS.breath.color, [
            st.speed,
          ]);
          const n = this.queryCircle(px, py, reach);
          for (let q = 0; q < n; q++) {
            const e = this.enemies[this.query[q]!]!;
            if (Math.abs(angleDiff(Math.atan2(e.y - py, e.x - px), a)) < st.speed)
              this.hitEnemy(e, st.damage, px, py, 140, n < 50);
          }
        }
        return;
      }
      case 'clone': {
        const mine = this.clones.filter((c) => c.by === this.f.index).length;
        for (let k = mine; k < count; k++) {
          const a = this.rng() * Math.PI * 2;
          const x = px + Math.cos(a) * 40;
          const y = py + Math.sin(a) * 24;
          this.burst(x, y - 18, '#b06bff', 12);
          this.clones.push({
            by: this.f.index,
            x,
            y,
            life: st.duration,
            max: st.duration,
            timer: 0.3,
            facing: a,
            swing: 0,
            walk: 0,
            damage: st.damage,
            reach: st.area * s.area,
            speed: st.speed,
          });
        }
        return;
      }
      case 'laser': {
        for (let k = 0; k < count && this.lasers.length < this.room(4); k++) {
          const target =
            k === 0 ? this.crowdedEnemy(px, py, 520) : this.randomEnemyNear(px, py, 520);
          const cx = target ? target.x : px;
          const cy = target ? target.y : py;
          // Sweep through the crowd: start on one side of it, cross to the other.
          const a = this.rng() * Math.PI * 2;
          const half = (st.speed * st.duration) / 2;
          this.lasers.push({
            by: this.f.index,
            x: cx - Math.cos(a) * half,
            y: cy - Math.sin(a) * half,
            dx: Math.cos(a),
            dy: Math.sin(a),
            speed: st.speed,
            life: st.duration,
            max: st.duration,
            width: st.area * s.area,
            damage: st.damage,
            tick: 0,
          });
        }
        return;
      }
      case 'meteor': {
        for (let k = 0; k < count && this.meteors.length < this.room(16); k++) {
          const target =
            k === 0 ? this.crowdedEnemy(px, py, 520) : this.randomEnemyNear(px, py, 520);
          const a = this.rng() * Math.PI * 2;
          const fall = 0.75 + k * 0.18;
          this.meteors.push({
            by: this.f.index,
            x: target ? target.x : px + Math.cos(a) * 220,
            y: target ? target.y : py + Math.sin(a) * 220,
            t: fall,
            max: fall,
            radius: st.area * s.area,
            damage: st.damage,
            burn: st.duration,
          });
        }
        return;
      }
      case 'phantom': {
        for (let k = 0; k < count; k++) {
          const a = p.facing + Math.PI + (k - (count - 1) / 2) * 0.7;
          this.fireProjectile(
            'phantom',
            px + Math.cos(a) * 20,
            py - 30 + Math.sin(a) * 20,
            Math.cos(a) * st.speed * 0.6,
            Math.sin(a) * st.speed * 0.6 - 120,
            st.duration,
            st.damage,
            st.pierce,
            st.area,
            0,
            WEAPONS.phantom.color,
          );
        }
        return;
      }
      case 'timewarp': {
        const r = st.area * s.area;
        const n = this.queryCircle(px, py, r);
        for (let q = 0; q < n; q++) {
          const e = this.enemies[this.query[q]!]!;
          e.warp = 0.35;
          this.hitEnemy(e, st.damage, px, py, 0, false);
        }
        return;
      }
      case 'prism': {
        const len = this.f.beamLength;
        const cy = py - 16;
        const n = this.queryCircle(px, cy, len);
        for (let q = 0; q < n; q++) {
          const e = this.enemies[this.query[q]!]!;
          const ex = e.x - px;
          const ey = e.y - 18 * e.scale - cy;
          for (const a of this.f.beams) {
            const along = ex * Math.cos(a) + ey * Math.sin(a);
            const across = Math.abs(-ex * Math.sin(a) + ey * Math.cos(a));
            if (along > 0 && along < len && across < e.radius + 12) {
              this.hitEnemy(e, st.damage, px, py, 40, n < 40);
              break;
            }
          }
        }
        return;
      }
      case 'daggers': {
        const reach = st.area * s.area;
        const skip = new Set<number>();
        p.held = 'daggers';
        for (let k = 0; k < count; k++) {
          const target = this.nearestEnemy(px, py, reach * 1.6, skip);
          if (target) skip.add(target.uid);
          const a = target
            ? Math.atan2(target.y - py, target.x - px) + (this.rng() - 0.5) * 0.25
            : p.facing + (this.rng() - 0.5) * 1.2;
          if (k === 0) {
            p.aim = a;
            p.swing = 0.2;
          }
          this.addFx(
            'thrust',
            px,
            py - 14,
            a,
            reach,
            st.duration + k * 0.04,
            WEAPONS.daggers.color,
          );
          const n = this.queryCircle(px, py, reach);
          for (let q = 0; q < n; q++) {
            const e = this.enemies[this.query[q]!]!;
            if (Math.abs(angleDiff(Math.atan2(e.y - py, e.x - px), a)) < 0.55)
              this.hitEnemy(e, st.damage, px, py, 90);
          }
        }
        return;
      }
      case 'axe': {
        const reach = st.area * s.area;
        const target = this.nearestEnemy(px, py, reach * 1.6);
        const base = target ? Math.atan2(target.y - py, target.x - px) : p.facing;
        p.aim = base;
        p.swing = 0.3;
        p.held = 'axe';
        for (let k = 0; k < count; k++) {
          const a = base + k * Math.PI;
          this.addFx('cleave', px, py - 14, a, reach, st.duration, WEAPONS.axe.color);
          const n = this.queryCircle(px, py, reach);
          for (let q = 0; q < n; q++) {
            const e = this.enemies[this.query[q]!]!;
            if (Math.abs(angleDiff(Math.atan2(e.y - py, e.x - px), a)) < 1.65)
              this.hitEnemy(e, st.damage, px, py, 560);
          }
        }
        return;
      }
      case 'katana': {
        const len = st.area * s.area;
        const skip = new Set<number>();
        p.held = 'katana';
        for (let k = 0; k < count; k++) {
          const target = this.nearestEnemy(px, py, len, skip);
          if (target) skip.add(target.uid);
          const a = target ? Math.atan2(target.y - py, target.x - px) : p.facing + k * 2.1;
          if (k === 0) {
            p.aim = a;
            p.swing = 0.25;
          }
          // The cut runs from behind the fighter, through them, out past the target.
          const sx = px - Math.cos(a) * len * 0.25;
          const sy = py - 14 - Math.sin(a) * len * 0.25;
          this.addFx('iai', sx, sy, a, len * 1.25, st.duration, WEAPONS.katana.color);
          this.lineHits(sx, sy + 14, a, len * 1.25, 18, (e) =>
            this.hitEnemy(e, st.damage, px, py, 150),
          );
        }
        return;
      }
      case 'scythe': {
        const r = st.area * s.area;
        p.swing = 0.3;
        p.held = 'scythe';
        for (let k = 0; k < count; k++) {
          const a = p.facing + k * Math.PI;
          this.addFx('reap', px, py - 14, a, r, st.duration, WEAPONS.scythe.color);
        }
        const n = this.queryCircle(px, py, r);
        let healed = 0;
        for (let q = 0; q < n; q++) {
          const e = this.enemies[this.query[q]!]!;
          for (let k = 0; k < count; k++) {
            if (this.hitEnemy(e, st.damage, px, py, 260, n < 40) && healed < 8) healed++;
          }
        }
        if (healed > 0) this.heal(this.f, healed);
        return;
      }
      case 'voidcut': {
        for (let k = 0; k < count && this.strikes.length < this.room(8); k++) {
          const target = this.crowdedEnemy(px, py, 520);
          const tx = target ? target.x : px;
          const ty = target ? target.y : py;
          const a = target
            ? Math.atan2(ty - py, tx - px) + Math.PI / 2 + (this.rng() - 0.5) * 0.8
            : this.rng() * Math.PI;
          this.strikes.push({
            by: this.f.index,
            kind: 'voidcut',
            x: tx,
            y: ty,
            angle: a,
            size: st.area * s.area,
            length: 1600,
            t: st.duration + k * 0.2,
            max: st.duration + k * 0.2,
            level: w.level,
          });
        }
        return;
      }
      case 'nuke': {
        for (let k = 0; k < count && this.strikes.length < this.room(8); k++) {
          const target = this.crowdedEnemy(px, py, 600);
          const a = this.rng() * Math.PI * 2;
          this.strikes.push({
            by: this.f.index,
            kind: 'nuke',
            x: target ? target.x : px + Math.cos(a) * 260,
            y: target ? target.y : py + Math.sin(a) * 260,
            angle: 0,
            size: st.area * s.area,
            length: 0,
            t: st.duration + k * 0.5,
            max: st.duration + k * 0.5,
            level: w.level,
          });
        }
        return;
      }
      case 'tsunami': {
        const target = this.crowdedEnemy(px, py, 600);
        const base = target ? Math.atan2(target.y - py, target.x - px) : p.facing;
        for (let k = 0; k < count && this.waves.length < this.room(4); k++) {
          const a = base + k * Math.PI;
          const dx = Math.cos(a);
          const dy = Math.sin(a);
          this.waves.push({
            by: this.f.index,
            x: px - dx * 650,
            y: py - dy * 650,
            dx,
            dy,
            rolled: 0,
            distance: 1500,
            halfWidth: st.area * s.area,
            speed: st.speed,
            level: w.level,
            hit: new Set(),
          });
        }
        this.addLabel(px, py - 70, 'TSUNAMI!', WEAPONS.tsunami.color, true);
        return;
      }
      case 'orbs':
      case 'flail':
        return;
    }
  }

  /** Runs `hit` on every enemy along a line from (x, y) at `angle`, `length` long. */
  private lineHits(
    x: number,
    y: number,
    angle: number,
    length: number,
    halfWidth: number,
    hit: (e: Enemy) => void,
  ) {
    const ux = Math.cos(angle);
    const uy = Math.sin(angle);
    // Check the line in chunks so the grid query stays small.
    const chunk = 160;
    const seen = new Set<number>();
    for (let d = chunk / 2; d < length + chunk / 2; d += chunk) {
      const n = this.queryCircle(x + ux * d, y + uy * d, chunk / 2 + halfWidth + 20);
      for (let q = 0; q < n; q++) {
        const e = this.enemies[this.query[q]!]!;
        if (e.dead || seen.has(e.uid)) continue;
        const rx = e.x - x;
        const ry = e.y - y;
        const along = rx * ux + ry * uy;
        const across = Math.abs(rx * uy - ry * ux);
        if (along > -20 && along < length && across < halfWidth + e.radius) {
          seen.add(e.uid);
          hit(e);
        }
      }
    }
  }

  /**
   * Instant kill: the enemy dies outright, elites too. A boss loses a big chunk of its
   * health instead. Returns true if it died.
   */
  execute(e: Enemy, level: number): boolean {
    if (e.dead) return false;
    if (e.kind === 'boss') {
      const dmg = e.maxHp * bossChunk(level);
      e.hp -= dmg;
      e.flash = 0.3;
      this.addText(e.x, e.y - 60 * e.scale, dmg, true);
      if (e.hp > 0) return false;
    }
    e.hp = 0;
    e.dead = true;
    this.onKill(e);
    return true;
  }

  private updateStrikes(dt: number) {
    this.flash = Math.max(0, this.flash - dt * 2.4);
    if (this.strikes.length > 0) {
      for (const k of this.strikes) {
        k.t -= dt;
        if (k.t > 0) continue;
        this.use(k.by);
        let killed = 0;
        if (k.kind === 'nuke') {
          this.addFx('nuke', k.x, k.y, 0, k.size, 1.6, WEAPONS.nuke.color);
          this.burst(k.x, k.y - 20, '#ffd27a', 40);
          this.flash = 1;
          const n = this.queryCircle(k.x, k.y, k.size);
          for (let q = 0; q < n; q++)
            if (this.execute(this.enemies[this.query[q]!]!, k.level)) killed++;
          this.addLabel(k.x, k.y - 80, `NUKED ×${killed}`, '#ffe14d', true);
        } else {
          const sx = k.x - (Math.cos(k.angle) * k.length) / 2;
          const sy = k.y - (Math.sin(k.angle) * k.length) / 2;
          this.addFx('voidcut', sx, sy, k.angle, k.length, 0.7, WEAPONS.voidcut.color, [k.size]);
          this.lineHits(sx, sy, k.angle, k.length, k.size / 2, (e) => {
            if (this.execute(e, k.level)) killed++;
          });
          this.addLabel(k.x, k.y - 60, `VOID CUT ×${killed}`, '#d9b3ff', true);
        }
      }
      this.strikes = this.strikes.filter((k) => k.t > 0);
    }
    if (this.waves.length === 0) return;
    for (const w of this.waves) {
      this.use(w.by);
      w.rolled += w.speed * dt;
      const fx = w.x + w.dx * w.rolled;
      const fy = w.y + w.dy * w.rolled;
      // The wave front is a line across the direction of travel, swept along a short band.
      this.lineHits(
        fx - w.dy * w.halfWidth,
        fy + w.dx * w.halfWidth,
        Math.atan2(-w.dx, w.dy),
        w.halfWidth * 2,
        w.speed * dt + 40,
        (e) => {
          if (w.hit.has(e.uid)) return;
          w.hit.add(e.uid);
          if (!this.execute(e, w.level)) {
            e.kx += w.dx * 600;
            e.ky += w.dy * 600;
          }
        },
      );
      if (this.rng() < 0.8 * this.particleScale) {
        const off = (this.rng() - 0.5) * 2 * w.halfWidth;
        this.particle(fx - w.dy * off, fy + w.dx * off, w.dx * 200, -120, 0.5, '#dff6ff', 5);
      }
    }
    this.waves = this.waves.filter((w) => w.rolled < w.distance);
  }

  /** Stuns or freezes an enemy; bosses and elites shake it off sooner. */
  stunEnemy(e: Enemy, seconds: number, frozen: boolean) {
    if (e.dead) return;
    const t = seconds * (e.kind === 'boss' ? 0.25 : e.elite ? 0.6 : 1);
    if (t > e.stun) {
      e.stun = t;
      e.frozen = frozen;
    }
  }

  /** An enemy near (x, y) with plenty of others around it, for area skills to aim at. */
  private crowdedEnemy(x: number, y: number, maxR: number): Enemy | null {
    let best: Enemy | null = null;
    let bestN = -1;
    for (let tries = 0; tries < 6; tries++) {
      const e = this.randomEnemyNear(x, y, maxR);
      if (!e) break;
      const n = this.queryCircle(e.x, e.y, 90);
      if (n > bestN) {
        bestN = n;
        best = e;
      }
    }
    return best;
  }

  private updateMeteors(dt: number) {
    if (this.meteors.length > 0) {
      for (const m of this.meteors) {
        m.t -= dt;
        if (m.t > 0) continue;
        this.use(m.by);
        this.addFx('blast', m.x, m.y, 0, m.radius * 1.15, 0.55, WEAPONS.meteor.color);
        this.burst(m.x, m.y - 10, '#ffb347', 18);
        const n = this.queryCircle(m.x, m.y, m.radius);
        for (let q = 0; q < n; q++) {
          const e = this.enemies[this.query[q]!]!;
          this.hitEnemy(e, m.damage, m.x, m.y, 380, n < 40);
        }
        if (this.burns.length < this.room(12))
          this.burns.push({
            by: this.f.index,
            x: m.x,
            y: m.y,
            radius: m.radius * 0.8,
            life: m.burn,
            max: m.burn,
            damage: m.damage * 0.12,
            tick: 0.3,
            color: '#ff8a3d',
            slow: 0,
          });
      }
      this.meteors = this.meteors.filter((m) => m.t > 0);
    }
    if (this.burns.length === 0) return;
    for (const b of this.burns) {
      this.use(b.by);
      b.life -= dt;
      b.tick -= dt;
      if (b.tick <= 0) {
        b.tick = 0.3;
        const n = this.queryCircle(b.x, b.y, b.radius);
        for (let q = 0; q < n; q++) {
          const e = this.enemies[this.query[q]!]!;
          if (b.slow > 0) e.slow = Math.max(e.slow, b.slow);
          this.hitEnemy(e, b.damage, b.x, b.y, 0, false);
        }
      }
      if (this.rng() < 0.5 * this.particleScale) {
        const a = this.rng() * Math.PI * 2;
        const r = this.rng() * b.radius;
        this.particle(b.x + Math.cos(a) * r, b.y + Math.sin(a) * r * 0.6, 0, -70, 0.5, b.color, 4);
      }
    }
    this.burns = this.burns.filter((b) => b.life > 0);
  }

  // ── Land Mines, Shadow Clones and the Orbital Laser ────────────────────────

  private updateMines(dt: number) {
    if (this.mines.length === 0) return;
    for (const m of this.mines) {
      m.arm -= dt;
      m.life -= dt;
      if (m.arm > 0 || m.life <= 0) continue;
      if (this.queryCircle(m.x, m.y, 20) === 0) continue;
      this.use(m.by);
      this.explode(m.x, m.y, m.radius, m.damage, WEAPONS.mines.color);
      m.life = 0;
    }
    this.mines = this.mines.filter((m) => m.life > 0);
  }

  private updateClones(dt: number) {
    if (this.clones.length === 0) return;
    for (const c of this.clones) {
      this.use(c.by);
      const p = this.player;
      c.life -= dt;
      c.timer -= dt;
      c.swing = Math.max(0, c.swing - dt);
      const target = this.nearestEnemy(c.x, c.y, 340);
      let tx = p.x + Math.cos(c.facing + Math.PI) * 60;
      let ty = p.y + Math.sin(c.facing + Math.PI) * 30;
      if (target) {
        tx = target.x;
        ty = target.y;
      }
      const dx = tx - c.x;
      const dy = ty - c.y;
      const d = Math.hypot(dx, dy);
      if (d > (target ? c.reach * 0.55 : 20)) {
        c.x += (dx / d) * c.speed * dt;
        c.y += (dy / d) * c.speed * dt;
        c.walk += dt * 9;
      }
      if (target) c.facing = Math.atan2(dy, dx);
      if (target && d < c.reach && c.timer <= 0) {
        c.timer = 0.5;
        c.swing = 0.25;
        this.addFx('slash', c.x, c.y - 14, c.facing, c.reach, 0.22, WEAPONS.clone.color);
        const n = this.queryCircle(c.x, c.y, c.reach);
        for (let q = 0; q < n; q++) {
          const e = this.enemies[this.query[q]!]!;
          if (Math.abs(angleDiff(Math.atan2(e.y - c.y, e.x - c.x), c.facing)) < 1.3)
            this.hitEnemy(e, c.damage, c.x, c.y, 220, n < 40);
        }
      }
    }
    for (const c of this.clones) if (c.life <= 0) this.burst(c.x, c.y - 18, '#b06bff', 10);
    this.clones = this.clones.filter((c) => c.life > 0);
  }

  private updateLasers(dt: number) {
    if (this.lasers.length === 0) return;
    for (const l of this.lasers) {
      this.use(l.by);
      l.life -= dt;
      l.tick -= dt;
      l.x += l.dx * l.speed * dt;
      l.y += l.dy * l.speed * dt;
      if (this.rng() < 0.8 * this.particleScale)
        this.particle(l.x, l.y, (this.rng() - 0.5) * 120, -90, 0.4, '#ffb3f7', 5);
      if (l.tick > 0) continue;
      l.tick = 0.1;
      const n = this.queryCircle(l.x, l.y, l.width);
      for (let q = 0; q < n; q++)
        this.hitEnemy(this.enemies[this.query[q]!]!, l.damage, l.x, l.y, 60, n < 25);
    }
    this.lasers = this.lasers.filter((l) => l.life > 0);
  }

  fireProjectile(
    kind: ProjectileKind,
    x: number,
    y: number,
    vx: number,
    vy: number,
    life: number,
    damage: number,
    pierce: number,
    radius: number,
    blast: number,
    color: string,
  ): Projectile | null {
    if (this.projectileCount >= MAX_PROJECTILES) return null;
    const p = this.projectiles[this.projectileCount++]!;
    p.kind = kind;
    p.x = x;
    p.y = y;
    p.vx = vx;
    p.vy = vy;
    p.life = life;
    p.damage = damage;
    p.pierce = pierce;
    p.radius = radius;
    p.blast = blast;
    p.hits.fill(0);
    p.hitN = 0;
    p.color = color;
    p.turned = false;
    p.by = this.f.index;
    return p;
  }

  private updateProjectiles(dt: number) {
    for (let i = 0; i < this.projectileCount;) {
      const p = this.projectiles[i]!;
      this.use(p.by);
      p.life -= dt;
      let remove = p.life <= 0;
      if (p.kind === 'fireball' && !remove) {
        // Fireballs curve toward the closest enemy.
        const t = this.nearestEnemy(p.x, p.y + 18, 260);
        if (t) {
          const sp = Math.hypot(p.vx, p.vy);
          const a = Math.atan2(t.y - 18 - p.y, t.x - p.x);
          const cur = Math.atan2(p.vy, p.vx);
          const na = cur + Math.max(-4 * dt, Math.min(4 * dt, angleDiff(a, cur)));
          p.vx = Math.cos(na) * sp;
          p.vy = Math.sin(na) * sp;
        }
        if (this.rng() < 0.7 * this.particleScale)
          this.particle(p.x, p.y, -p.vx * 0.1, -p.vy * 0.1, 0.35, '#ffb347', 6);
      } else if (p.kind === 'phantom' && !remove) {
        // Phantom Blades hunt: they turn hard toward the closest enemy.
        const t = this.nearestEnemy(p.x, p.y + 18, 520);
        const sp = Math.min(Math.hypot(p.vx, p.vy) + 900 * dt, 560);
        const cur = Math.atan2(p.vy, p.vx);
        let na = cur;
        if (t) {
          const a = Math.atan2(t.y - 18 * t.scale - p.y, t.x - p.x);
          na = cur + Math.max(-7 * dt, Math.min(7 * dt, angleDiff(a, cur)));
        }
        p.vx = Math.cos(na) * sp;
        p.vy = Math.sin(na) * sp;
        if (this.rng() < 0.5 * this.particleScale)
          this.particle(p.x, p.y, -p.vx * 0.05, -p.vy * 0.05, 0.3, '#c4b5ff', 4);
      } else if (p.kind === 'glaive' && !remove) {
        // Flies out, slows, and comes back to the player's hand.
        const tx = this.player.x - p.x;
        const ty = this.player.y - 18 - p.y;
        const td = Math.hypot(tx, ty) || 1;
        p.vx += (tx / td) * 1150 * dt;
        p.vy += (ty / td) * 1150 * dt;
        if (!p.turned && p.vx * tx + p.vy * ty > 0) {
          p.turned = true;
          // Everything can be cut again on the way back.
          p.hits.fill(0);
        }
        if (p.turned && td < 26) remove = true;
      } else if (p.kind === 'rocket' && this.rng() < 0.8 * this.particleScale) {
        this.particle(p.x, p.y, -p.vx * 0.15, -p.vy * 0.15, 0.4, '#bbbbbb', 5);
      }
      // Enemy shots crawl inside a Time Warp field.
      const k = isEnemyShot(p.kind) && this.inWarp(p.x, p.y) ? this.warpSpeed : 1;
      p.x += p.vx * dt * k;
      p.y += p.vy * dt * k;
      if (p.kind === 'shell' && (remove || p.life <= dt)) {
        // A tank shell bursts where it lands, hurting anyone close.
        this.addFx('blast', p.x, p.y + 16, 0, p.blast, 0.45, '#ff8a3d');
        this.burst(p.x, p.y, '#ffb347', 12);
        for (const f of this.fighters) {
          if (Math.hypot(p.x - f.player.x, p.y + 16 - f.player.y) >= p.blast + PLAYER_R) continue;
          this.f = f;
          this.hurtPlayer(p.damage, { kind: 'tank', x: p.x, y: p.y }, true);
        }
        remove = true;
      } else if (!remove && isEnemyShot(p.kind)) {
        for (const f of this.fighters) {
          const pl = f.player;
          if (f.down || Math.hypot(p.x - pl.x, p.y - (pl.y - 16)) >= PLAYER_R + p.radius + 4)
            continue;
          this.f = f;
          if (pl.inv <= 0 && this.stats.reflect > 0 && this.rng() < this.stats.reflect) {
            this.reflectShot(p);
          } else {
            this.hurtPlayer(p.damage, { kind: SHOOTER[p.kind] ?? 'spitter', x: p.x, y: p.y }, true);
            remove = true;
          }
          break;
        }
      } else if (!remove) {
        // Projectiles fly at chest height; enemies are checked at their feet + 18.
        const n = this.queryCircle(p.x, p.y + 18, p.radius + 4);
        for (let q = 0; q < n && !remove; q++) {
          const e = this.enemies[this.query[q]!]!;
          if (p.hits.includes(e.uid)) continue;
          if (p.blast > 0) {
            this.explode(p.x, p.y + 18, p.blast, p.damage, p.color);
            remove = true;
            break;
          }
          p.hits[p.hitN++ % p.hits.length] = e.uid;
          this.hitEnemy(e, p.damage, p.x - p.vx, p.y - p.vy, p.kind === 'pellet' ? 220 : 120);
          if (--p.pierce <= 0) remove = true;
        }
        if (remove === false && p.life <= dt && p.blast > 0)
          this.explode(p.x, p.y + 18, p.blast, p.damage, p.color);
      }
      if (remove) {
        const last = this.projectileCount - 1;
        this.projectiles[i] = this.projectiles[last]!;
        this.projectiles[last] = p;
        this.projectileCount--;
      } else i++;
    }
  }

  private explode(x: number, y: number, r: number, damage: number, color: string) {
    this.addFx('blast', x, y, 0, r, 0.45, color);
    this.burst(x, y - 10, color, 14);
    const n = this.queryCircle(x, y, r);
    for (let q = 0; q < n; q++) {
      const e = this.enemies[this.query[q]!]!;
      this.hitEnemy(e, damage, x, y, 300, n < 40);
    }
  }

  private updateVortices(dt: number) {
    if (this.vortices.length === 0) return;
    for (const v of this.vortices) {
      this.use(v.by);
      v.life -= dt;
      v.tick -= dt;
      const n = this.queryCircle(v.x, v.y, v.radius);
      const doTick = v.tick <= 0;
      if (doTick) v.tick = 0.25;
      for (let q = 0; q < n; q++) {
        const e = this.enemies[this.query[q]!]!;
        const dx = v.x - e.x;
        const dy = v.y - e.y;
        const d = Math.hypot(dx, dy) || 1;
        const pull = (v.pull * dt * Math.min(1, d / 30)) / (e.kind === 'boss' ? 4 : 1);
        e.x += (dx / d) * pull;
        e.y += (dy / d) * pull;
        if (doTick) this.hitEnemy(e, v.damage, v.x, v.y, 0, n < 30);
      }
      if (this.rng() < 0.6 * this.particleScale) {
        const a = this.rng() * Math.PI * 2;
        this.particle(
          v.x + Math.cos(a) * v.radius,
          v.y + Math.sin(a) * v.radius * 0.6,
          -Math.cos(a) * v.radius * 1.6,
          -Math.sin(a) * v.radius,
          0.5,
          '#b9a8ff',
          4,
        );
      }
    }
    this.vortices = this.vortices.filter((v) => v.life > 0);
  }

  // ── Drops, energy and chests ───────────────────────────────────────────────

  dropGem(x: number, y: number, value: number) {
    this.addDrop('gem', x, y, value);
  }

  private addDrop(kind: DropKind, x: number, y: number, value: number) {
    if (this.dropCount >= MAX_DROPS) {
      // Full: fold the energy into an existing gem so nothing is lost.
      if (kind !== 'gem') return;
      for (let tries = 0; tries < MAX_DROPS; tries++) {
        const d = this.drops[this.mergeCursor++ % this.dropCount]!;
        if (d.kind === 'gem') {
          d.value += value;
          return;
        }
      }
      return;
    }
    const d = this.drops[this.dropCount++]!;
    d.kind = kind;
    d.x = x + (this.rng() - 0.5) * 10;
    d.y = y + (this.rng() - 0.5) * 10;
    d.value = value;
    d.pulled = false;
  }

  /**
   * Magnet Pulse: every gem and coin on the field starts flying in. Hearts come too, but
   * only when they would heal; magnet pickups stay down, to be used when wanted.
   */
  private pullPoints() {
    const hurt = this.fighters.some((f) => !f.down && f.player.hp < f.stats.maxHp);
    for (let i = 0; i < this.dropCount; i++) {
      const d = this.drops[i]!;
      if (d.kind === 'gem' || d.kind === 'coin' || (d.kind === 'heart' && hurt)) d.pulled = true;
    }
  }

  private updateDrops(dt: number) {
    for (let i = 0; i < this.dropCount;) {
      const d = this.drops[i]!;
      // Whoever's reach it is in sets it moving; it flies to the closest fighter.
      if (!d.pulled)
        for (const f of this.fighters)
          if (!f.down && Math.hypot(f.player.x - d.x, f.player.y - 10 - d.y) < f.stats.magnet)
            d.pulled = true;
      this.f = this.target(d.x, d.y + 10);
      const p = this.player;
      const magnet = this.stats.magnet;
      const dx = p.x - d.x;
      const dy = p.y - 10 - d.y;
      const dist = Math.hypot(dx, dy) || 1;
      if (d.pulled) {
        // Drops from far across the field fly faster, so a pull never takes long.
        const far = Math.max(0, dist - 400) * 1.5;
        const sp = Math.min(dist / dt, 420 + (magnet / Math.max(dist, 1)) * 120 + far);
        d.x += (dx / dist) * sp * dt;
        d.y += (dy / dist) * sp * dt;
      }
      if (dist < 18) {
        this.collect(d);
        const last = this.dropCount - 1;
        this.drops[i] = this.drops[last]!;
        this.drops[last] = d;
        this.dropCount--;
      } else i++;
    }
  }

  private collect(d: Drop) {
    switch (d.kind) {
      case 'gem':
        this.gainXp(d.value * this.stats.growth);
        break;
      case 'coin':
        this.gold += Math.round(d.value * this.stats.greed);
        break;
      case 'heart':
        // In co-op a heart heals both, so it is never a waste to pick one up.
        for (const f of this.fighters) {
          if (f.down) continue;
          this.heal(f, d.value);
          this.addFx('ring', f.player.x, f.player.y, 0, 50, 0.4, '#ff6b9a');
        }
        break;
      case 'magnet':
        for (let i = 0; i < this.dropCount; i++) this.drops[i]!.pulled = true;
        this.addFx('ring', this.player.x, this.player.y, 0, 120, 0.5, '#7fe9ff');
        break;
    }
  }

  gainXp(amount: number) {
    this.xp += amount;
    while (this.xp >= this.xpNeeded) {
      this.xp -= this.xpNeeded;
      this.level++;
      this.pendingLevels++;
    }
  }

  dropChest(x: number, y: number, boss: boolean) {
    if (this.chests.length >= 12) return;
    this.chests.push({ x, y, boss, t: 0 });
  }

  private updateChests(dt: number) {
    for (const c of this.chests) c.t += dt;
    const touching = (c: Chest, f: Fighter) =>
      !f.down && Math.hypot(c.x - f.player.x, c.y - f.player.y) < 30;
    const hit = this.chests.findIndex((c) => this.fighters.some((f) => touching(c, f)));
    if (hit === -1 || this.treasure) return;
    const chest = this.chests[hit]!;
    this.chests.splice(hit, 1);
    this.treasure = this.rollTreasure(chest.boss);
    this.addFx('ring', chest.x, chest.y, 0, 90, 0.6, '#ffd84d');
  }

  // ── Level-up choices and treasure ──────────────────────────────────────────

  private weaponOptions(): { choice: Choice; weight: number }[] {
    const out: { choice: Choice; weight: number }[] = [];
    for (const w of this.weapons)
      if (w.level < MAX_WEAPON_LEVEL)
        out.push({
          choice: { type: 'weapon', id: w.id, level: w.level + 1, isNew: false },
          weight: 3,
        });
    if (this.weapons.length < MAX_WEAPONS)
      for (const id of WEAPON_IDS)
        if (!this.weapons.some((w) => w.id === id))
          out.push({
            choice: { type: 'weapon', id, level: 1, isNew: true },
            weight: 1.3 * this.rarityWeight(WEAPONS[id].rarity),
          });
    return out;
  }

  private statOptions(): { choice: Choice; weight: number }[] {
    const out: { choice: Choice; weight: number }[] = [];
    for (const id of STAT_IDS) {
      const level = this.statLevels[id];
      if (level < STAT_BOOSTS[id].max)
        out.push({
          choice: { type: 'stat', id, level: level + 1 },
          weight: 1.5 * this.rarityWeight(STAT_BOOSTS[id].rarity),
        });
    }
    return out;
  }

  /** How likely a find of this class is; harder modes tilt the odds toward rarer ones. */
  private rarityWeight(rarity: Rarity, boss = false): number {
    const info = RARITY_INFO[rarity];
    return (boss ? info.bossWeight : info.weight) * this.mode.luck ** RARITIES.indexOf(rarity);
  }

  /** Picks one item, each `weight(item)` times as likely as a weight of 1. */
  private pickWeighted<T>(items: readonly T[], weight: (item: T) => number): T | undefined {
    const total = items.reduce((sum, item) => sum + weight(item), 0);
    let roll = this.rng() * total;
    for (const item of items) {
      roll -= weight(item);
      if (roll <= 0) return item;
    }
    return items[items.length - 1];
  }

  private boostOptions(): { choice: Choice; weight: number }[] {
    if (this.level < BOOSTER_LEVEL) return [];
    return BOOST_IDS.map((id) => ({
      choice: { type: 'boost', id, level: this.boostLevels[id] + 1 },
      weight: 0.45,
    }));
  }

  /**
   * Everything the player could take right now: every new skill, every upgrade, every stat
   * and every booster. The level-up screen lists them all for players who want to choose.
   */
  allChoices(): Choice[] {
    const out: Choice[] = [];
    for (const w of this.weapons)
      if (w.level < MAX_WEAPON_LEVEL)
        out.push({ type: 'weapon', id: w.id, level: w.level + 1, isNew: false });
    if (this.weapons.length < MAX_WEAPONS)
      for (const id of WEAPON_IDS)
        if (!this.weapons.some((w) => w.id === id))
          out.push({ type: 'weapon', id, level: 1, isNew: true });
    for (const id of STAT_IDS) {
      const level = this.statLevels[id];
      if (level < STAT_BOOSTS[id].max) out.push({ type: 'stat', id, level: level + 1 });
    }
    for (const id of BOOST_IDS) out.push({ type: 'boost', id, level: this.boostLevels[id] + 1 });
    return out;
  }

  /** Deals the level-up cards to this fighter. */
  private offerCards(index: Owner) {
    this.choosing = index;
    this.use(index);
    this.choices = this.rollChoices();
  }

  /** One fighter has picked: the next one's turn, or back to the fight. */
  private nextPick() {
    if (this.choosing + 1 < this.fighters.length) this.offerCards(this.choosing + 1);
    else {
      this.choices = null;
      this.use(0);
    }
  }

  /** Takes any one choice from `allChoices()` instead of one of the three cards. */
  chooseAny(choice: Choice) {
    if (!this.choices) return;
    this.use(this.choosing);
    const ok = this.allChoices().some(
      (c) => c.type === choice.type && 'id' in c && 'id' in choice && c.id === choice.id,
    );
    if (!ok) return;
    this.apply(choice);
    this.nextPick();
  }

  rollChoices(): Choice[] {
    const pool = [...this.weaponOptions(), ...this.statOptions(), ...this.boostOptions()];
    const picks: Choice[] = [];
    while (picks.length < 3 && pool.length > 0) {
      const total = pool.reduce((sum, o) => sum + o.weight, 0);
      let roll = this.rng() * total;
      let idx = 0;
      for (; idx < pool.length - 1; idx++) {
        roll -= pool[idx]!.weight;
        if (roll <= 0) break;
      }
      picks.push(pool[idx]!.choice);
      pool.splice(idx, 1);
    }
    // Nothing left to learn: boosters fill the empty cards, so there is always a real pick.
    const boosts = BOOST_IDS.filter((id) => !picks.some((c) => c.type === 'boost' && c.id === id));
    while (picks.length < 3 && boosts.length > 0) {
      const id = boosts.splice(Math.floor(this.rng() * boosts.length), 1)[0]!;
      picks.push({ type: 'boost', id, level: this.boostLevels[id] + 1 });
    }
    return picks;
  }

  /** A chest pays every fighter, so nobody has to race for it. */
  private rollTreasure(boss: boolean): Treasure {
    const rewards: Choice[] = [];
    const owners: Owner[] = [];
    for (const f of this.fighters) {
      this.f = f;
      for (const reward of this.rollRewards(boss)) {
        rewards.push(reward);
        owners.push(f.index);
      }
    }
    this.use(0);
    const gold = Math.round(
      (boss ? 60 + this.rng() * 40 : 15 + this.rng() * 15) * this.stats.greed,
    );
    return { boss, rewards, owners, gold };
  }

  /** What a chest holds for the current fighter. */
  private rollRewards(boss: boolean): Choice[] {
    const rewards: Choice[] = [];
    const taken = new Set<string>();
    const count = boss ? 3 : 1;
    const categories: Category[] = ['ancient', 'modern', 'magic', 'supernatural'];
    for (let k = 0; k < count; k++) {
      const owned =
        this.weapons.length + rewards.filter((r) => r.type === 'weapon' && r.isNew).length;
      let reward: Choice | null = null;
      if (owned < MAX_WEAPONS && this.rng() < 0.6) {
        const cat = categories[Math.floor(this.rng() * categories.length)]!;
        const fresh = WEAPON_IDS.filter(
          (id) =>
            !this.weapons.some((w) => w.id === id) &&
            !taken.has(id) &&
            (WEAPONS[id].category === cat || this.rng() < 0.3),
        );
        // Rarer finds are scarce in ordinary chests; a boss's chest favours Epic and Legendary.
        const id = this.pickWeighted(fresh, (w) => this.rarityWeight(WEAPONS[w].rarity, boss));
        if (id) reward = { type: 'weapon', id, level: 1, isNew: true };
      }
      if (!reward) {
        const up = this.weapons.filter((w) => w.level < MAX_WEAPON_LEVEL && !taken.has(w.id));
        const w = up[Math.floor(this.rng() * up.length)];
        if (w) reward = { type: 'weapon', id: w.id, level: w.level + 1, isNew: false };
      }
      if (!reward) {
        const stats = STAT_IDS.filter(
          (id) => this.statLevels[id] < STAT_BOOSTS[id].max && !taken.has(id),
        );
        const id = stats[Math.floor(this.rng() * stats.length)];
        if (id) reward = { type: 'stat', id, level: this.statLevels[id] + 1 };
      }
      reward ??= { type: 'heal', amount: 50 };
      if (reward.type === 'weapon' || reward.type === 'stat') taken.add(reward.id);
      rewards.push(reward);
    }
    return rewards;
  }

  /** Applies one level-up card. */
  choose(index: number) {
    const choice = this.choices?.[index];
    if (!choice) return;
    this.use(this.choosing);
    this.apply(choice);
    this.nextPick();
  }

  /** Takes everything in the open treasure chest. */
  claimTreasure() {
    const t = this.treasure;
    if (!t) return;
    for (const [i, reward] of t.rewards.entries()) {
      this.use(t.owners[i]!);
      this.apply(reward);
    }
    this.use(0);
    this.gold += t.gold;
    this.treasure = null;
  }

  apply(choice: Choice) {
    switch (choice.type) {
      case 'weapon': {
        const owned = this.weapons.find((w) => w.id === choice.id);
        if (owned)
          owned.level = Math.min(MAX_WEAPON_LEVEL, Math.max(owned.level + 1, choice.level));
        else if (this.weapons.length < MAX_WEAPONS)
          this.weapons.push({ id: choice.id, level: 1, timer: 0.2, alt: 0 });
        break;
      }
      case 'stat': {
        if (this.statLevels[choice.id] >= STAT_BOOSTS[choice.id].max) break;
        this.statLevels[choice.id]++;
        STAT_BOOSTS[choice.id].apply(this.stats);
        if (choice.id === 'vitality') this.heal(this.f, 25);
        break;
      }
      case 'boost': {
        this.boostLevels[choice.id]++;
        BOOSTERS[choice.id].apply(this.stats);
        if (choice.id === 'health') this.heal(this.f, this.stats.maxHp * 0.4);
        if (choice.id === 'money') this.gold += 30;
        this.addLabel(
          this.player.x,
          this.player.y - 60,
          BOOSTERS[choice.id].name,
          BOOSTERS[choice.id].color,
        );
        break;
      }
      case 'heal':
        this.heal(this.f, choice.amount);
        break;
      case 'gold':
        this.gold += choice.amount;
        break;
    }
  }

  // ── Effects ────────────────────────────────────────────────────────────────

  private addFx(
    kind: FxKind,
    x: number,
    y: number,
    angle: number,
    radius: number,
    life: number,
    color: string,
    points: number[] = [],
  ) {
    if (this.fx.length >= MAX_FX) return;
    this.fx.push({ kind, x, y, angle, radius, life, max: life, color, points });
  }

  particle(
    x: number,
    y: number,
    vx: number,
    vy: number,
    life: number,
    color: string,
    size: number,
  ) {
    const p = this.particles[this.particleCursor]!;
    this.particleCursor = (this.particleCursor + 1) % MAX_PARTICLES;
    p.x = x;
    p.y = y;
    p.vx = vx;
    p.vy = vy;
    p.life = life;
    p.max = life;
    p.color = color;
    p.size = size;
  }

  burst(x: number, y: number, color: string, count: number) {
    const n = Math.max(1, Math.round(count * this.particleScale));
    for (let i = 0; i < n; i++) {
      const a = this.rng() * Math.PI * 2;
      const sp = 60 + this.rng() * 220;
      this.particle(
        x,
        y,
        Math.cos(a) * sp,
        Math.sin(a) * sp - 60,
        0.35 + this.rng() * 0.4,
        color,
        3 + this.rng() * 4,
      );
    }
  }

  private addText(x: number, y: number, value: number, crit: boolean) {
    const t = this.texts[this.textCursor]!;
    this.textCursor = (this.textCursor + 1) % MAX_TEXTS;
    t.x = x + (this.rng() - 0.5) * 14;
    t.y = y;
    t.value = Math.round(value);
    t.life = crit ? 0.9 : 0.65;
    t.crit = crit;
    t.label = '';
  }

  private addLabel(x: number, y: number, label: string, color: string, big = false) {
    const t = this.texts[this.textCursor]!;
    this.textCursor = (this.textCursor + 1) % MAX_TEXTS;
    t.x = x;
    t.y = y;
    t.value = 0;
    t.life = big ? 1.6 : 0.8;
    t.crit = big;
    t.label = label;
    t.color = color;
  }

  private updateEffects(dt: number) {
    for (const p of this.particles) {
      if (p.life <= 0) continue;
      p.life -= dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vy += 300 * dt;
      p.vx *= 0.96;
    }
    for (const t of this.texts) {
      if (t.life <= 0) continue;
      t.life -= dt;
      t.y -= 38 * dt;
    }
    if (this.fx.length > 0) {
      for (const f of this.fx) f.life -= dt;
      this.fx = this.fx.filter((f) => f.life > 0);
    }
  }
}

function blankEnemy(): Enemy {
  return {
    uid: 0,
    kind: 'grunt',
    def: ENEMIES.grunt,
    x: 0,
    y: 0,
    kx: 0,
    ky: 0,
    hp: 0,
    maxHp: 0,
    radius: 10,
    scale: 1,
    speed: 0,
    damage: 0,
    elite: false,
    slow: 0,
    stun: 0,
    frozen: false,
    warp: 0,
    flash: 0,
    atk: 0,
    orbCd: 0,
    shootCd: 0,
    charge: 0,
    phase: 0,
    spawnT: 0,
    dead: true,
    stamp: 0,
  };
}

function blankProjectile(): Projectile {
  return {
    kind: 'bullet',
    x: 0,
    y: 0,
    vx: 0,
    vy: 0,
    life: 0,
    damage: 0,
    pierce: 0,
    radius: 4,
    blast: 0,
    hits: [0, 0, 0, 0, 0, 0, 0, 0],
    hitN: 0,
    color: '#fff',
    turned: false,
    by: 0,
  };
}
