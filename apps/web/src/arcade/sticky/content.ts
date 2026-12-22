/**
 * Everything Sticky Fight is made of: enemy kinds, the twelve weapons and powers in four
 * families, the level-up stat boosts and the permanent Forge upgrades.
 */

import type { IconName } from '../../ui/components/icons';

// ── Enemies ──────────────────────────────────────────────────────────────────

export type EnemyKind = 'grunt' | 'runner' | 'brute' | 'spitter' | 'bomber' | 'boss';

export interface EnemyDef {
  hp: number;
  speed: number;
  /** Contact damage per hit. */
  damage: number;
  /** Collision radius in world pixels. */
  radius: number;
  /** Drawing scale of the stick figure. */
  scale: number;
  color: string;
  xp: number;
  /** Seconds into a run before this kind starts to appear. */
  from: number;
  /** Relative spawn weight once unlocked. */
  weight: number;
}

export const ENEMIES: Record<EnemyKind, EnemyDef> = {
  grunt: {
    hp: 12,
    speed: 72,
    damage: 7,
    radius: 11,
    scale: 1,
    color: '#ff4d6d',
    xp: 1,
    from: 0,
    weight: 10,
  },
  runner: {
    hp: 7,
    speed: 128,
    damage: 5,
    radius: 9,
    scale: 0.85,
    color: '#ffc43d',
    xp: 1,
    from: 25,
    weight: 6,
  },
  brute: {
    hp: 70,
    speed: 50,
    damage: 16,
    radius: 19,
    scale: 1.65,
    color: '#b15cff',
    xp: 5,
    from: 70,
    weight: 2,
  },
  spitter: {
    hp: 16,
    speed: 64,
    damage: 6,
    radius: 11,
    scale: 1,
    color: '#2ee6a6',
    xp: 2,
    from: 110,
    weight: 2.5,
  },
  bomber: {
    hp: 9,
    speed: 110,
    damage: 20,
    radius: 10,
    scale: 0.95,
    color: '#ff7a1a',
    xp: 2,
    from: 150,
    weight: 2,
  },
  boss: {
    hp: 1100,
    speed: 58,
    damage: 28,
    radius: 34,
    scale: 3,
    color: '#ff2e97',
    xp: 60,
    from: Infinity,
    weight: 0,
  },
};

export const ENEMY_KINDS = Object.keys(ENEMIES) as EnemyKind[];

/** Enemies get tougher the longer you survive; there is no end. */
export function enemyHpScale(t: number): number {
  return 1 + t / 55 + (t / 260) ** 2 * 2.2;
}
export function enemyDamageScale(t: number): number {
  return 1 + t / 240;
}
/** New enemies per second at `t` seconds. */
export function spawnRate(t: number): number {
  return Math.min(30, 2 + t * 0.055 + (t / 130) ** 2 * 1.4);
}

// ── Rarity ───────────────────────────────────────────────────────────────────

/** How rare a weapon, power or boost is: rarer ones are stronger and turn up less often. */
export type Rarity = 'normal' | 'rare' | 'epic' | 'legendary';

export const RARITIES: readonly Rarity[] = ['normal', 'rare', 'epic', 'legendary'];

export const RARITY_INFO: Record<
  Rarity,
  {
    label: string;
    color: string;
    /** How often it is offered on a level-up, relative to Normal. */
    weight: number;
    /** How often it is found in a boss's legendary chest, relative to Normal. */
    bossWeight: number;
  }
> = {
  normal: { label: 'Normal', color: '#c3cad6', weight: 1, bossWeight: 0.2 },
  rare: { label: 'Rare', color: '#4da3ff', weight: 0.7, bossWeight: 0.6 },
  epic: { label: 'Epic', color: '#c26bff', weight: 0.42, bossWeight: 1.2 },
  legendary: { label: 'Legendary', color: '#ffb82e', weight: 0.2, bossWeight: 1.6 },
};

// ── Weapons and powers ───────────────────────────────────────────────────────

export type Category = 'ancient' | 'modern' | 'magic' | 'supernatural';

export const CATEGORY_INFO: Record<Category, { label: string; color: string }> = {
  ancient: { label: 'Ancient weapon', color: '#e9b35f' },
  modern: { label: 'Modern weapon', color: '#5fd3ff' },
  magic: { label: 'Magic weapon', color: '#c77dff' },
  supernatural: { label: 'Supernatural power', color: '#7dffb2' },
};

export type WeaponId =
  | 'blade'
  | 'spear'
  | 'bow'
  | 'pistol'
  | 'shotgun'
  | 'rocket'
  | 'fireball'
  | 'lightning'
  | 'orbs'
  | 'nova'
  | 'vortex'
  | 'aura';

export interface WeaponDef {
  id: WeaponId;
  name: string;
  category: Category;
  rarity: Rarity;
  icon: IconName;
  color: string;
  blurb: string;
}

export const MAX_WEAPON_LEVEL = 5;
export const MAX_WEAPONS = 6;

export const WEAPONS: Record<WeaponId, WeaponDef> = {
  blade: {
    id: 'blade',
    name: 'Ancient Blade',
    category: 'ancient',
    rarity: 'normal',
    icon: 'sword',
    color: '#ffe08a',
    blurb: 'Sweeps a glowing arc through nearby enemies.',
  },
  spear: {
    id: 'spear',
    name: 'Dragon Spear',
    category: 'ancient',
    rarity: 'rare',
    icon: 'swords',
    color: '#ffb347',
    blurb: 'A long thrust that pierces a whole line of foes.',
  },
  bow: {
    id: 'bow',
    name: 'Elven Longbow',
    category: 'ancient',
    rarity: 'normal',
    icon: 'bow',
    color: '#c8ff6b',
    blurb: 'Arrows that fly through several enemies.',
  },
  pistol: {
    id: 'pistol',
    name: 'Twin Pistols',
    category: 'modern',
    rarity: 'normal',
    icon: 'crosshair',
    color: '#7fe9ff',
    blurb: 'Rapid shots at the nearest enemy.',
  },
  shotgun: {
    id: 'shotgun',
    name: 'Street Sweeper',
    category: 'modern',
    rarity: 'rare',
    icon: 'bomb',
    color: '#ffd166',
    blurb: 'A wide blast of pellets at close range.',
  },
  rocket: {
    id: 'rocket',
    name: 'Rocket Launcher',
    category: 'modern',
    rarity: 'epic',
    icon: 'rocket',
    color: '#ff8c42',
    blurb: 'Rockets that explode across a crowd.',
  },
  fireball: {
    id: 'fireball',
    name: 'Phoenix Fireball',
    category: 'magic',
    rarity: 'epic',
    icon: 'flame',
    color: '#ff6b3d',
    blurb: 'Seeking fireballs that burst on impact.',
  },
  lightning: {
    id: 'lightning',
    name: 'Chain Lightning',
    category: 'magic',
    rarity: 'legendary',
    icon: 'zap',
    color: '#9ad7ff',
    blurb: 'Lightning that jumps from enemy to enemy.',
  },
  orbs: {
    id: 'orbs',
    name: 'Arcane Orbs',
    category: 'magic',
    rarity: 'rare',
    icon: 'orbit',
    color: '#d38bff',
    blurb: 'Orbs that circle you and smash anything they touch.',
  },
  nova: {
    id: 'nova',
    name: 'Frost Nova',
    category: 'supernatural',
    rarity: 'epic',
    icon: 'snowflake',
    color: '#a8f0ff',
    blurb: 'An icy burst that hurts and slows everyone around you.',
  },
  vortex: {
    id: 'vortex',
    name: 'Void Vortex',
    category: 'supernatural',
    rarity: 'legendary',
    icon: 'tornado',
    color: '#8f7bff',
    blurb: 'Opens a rift that drags enemies in and grinds them down.',
  },
  aura: {
    id: 'aura',
    name: 'Spirit Aura',
    category: 'supernatural',
    rarity: 'legendary',
    icon: 'ghost',
    color: '#7dffb2',
    blurb: 'A ghostly field that burns every enemy close to you.',
  },
};

export const WEAPON_IDS = Object.keys(WEAPONS) as WeaponId[];

/** The numbers behind one weapon at one level, before the player's own stats. */
export interface WeaponStats {
  damage: number;
  cooldown: number;
  /** Projectiles, swings, bolts or orbs per use. */
  count: number;
  /** Radius, length or reach in world pixels. */
  area: number;
  pierce: number;
  speed: number;
  /** Seconds a projectile or effect lasts. */
  duration: number;
}

export function weaponStats(id: WeaponId, level: number): WeaponStats {
  const l = Math.max(0, Math.min(MAX_WEAPON_LEVEL, level) - 1);
  const step = (n: number) => (l >= n ? 1 : 0);
  switch (id) {
    case 'blade':
      return {
        damage: 15 + 7 * l,
        cooldown: 1.0 - 0.08 * l,
        count: 1 + step(3),
        area: 92 + 11 * l,
        pierce: 99,
        speed: 0,
        duration: 0.22,
      };
    case 'spear':
      return {
        damage: 26 + 10 * l,
        cooldown: 1.5 - 0.1 * l,
        count: 1 + step(2) + step(4),
        area: 230 + 25 * l,
        pierce: 99,
        speed: 0,
        duration: 0.25,
      };
    case 'bow':
      return {
        damage: 13 + 5 * l,
        cooldown: 0.8 - 0.06 * l,
        count: 1 + Math.floor(l / 2),
        area: 6,
        pierce: 2 + l,
        speed: 660,
        duration: 1.4,
      };
    case 'pistol':
      return {
        damage: 8 + 3 * l,
        cooldown: 0.34 - 0.03 * l,
        count: 1 + step(2) + step(4),
        area: 4,
        pierce: 1,
        speed: 820,
        duration: 1.1,
      };
    case 'shotgun':
      return {
        damage: 7 + 2.5 * l,
        cooldown: 1.15 - 0.08 * l,
        count: 5 + l,
        area: 4,
        pierce: 1 + step(3),
        speed: 720,
        duration: 0.34,
      };
    case 'rocket':
      return {
        damage: 34 + 13 * l,
        cooldown: 2.3 - 0.15 * l,
        count: 1 + step(2) + step(4),
        area: 88 + 12 * l,
        pierce: 1,
        speed: 430,
        duration: 2,
      };
    case 'fireball':
      return {
        damage: 19 + 7 * l,
        cooldown: 1.25 - 0.08 * l,
        count: 1 + step(1) + step(3),
        area: 62 + 8 * l,
        pierce: 1,
        speed: 390,
        duration: 2.2,
      };
    case 'lightning':
      return {
        damage: 17 + 6 * l,
        cooldown: 1.35 - 0.1 * l,
        count: 1 + step(2) + step(4),
        area: 150,
        pierce: 3 + l,
        speed: 0,
        duration: 0.22,
      };
    case 'orbs':
      return {
        damage: 10 + 4 * l,
        cooldown: 0.45,
        count: 2 + Math.ceil(l / 2),
        area: 82 + 9 * l,
        pierce: 99,
        speed: 3.1 + 0.25 * l,
        duration: 0,
      };
    case 'nova':
      return {
        damage: 15 + 7 * l,
        cooldown: 3.2 - 0.25 * l,
        count: 1,
        area: 145 + 20 * l,
        pierce: 99,
        speed: 0,
        duration: 2,
      };
    case 'vortex':
      return {
        damage: 7 + 3 * l,
        cooldown: 6.5 - 0.5 * l,
        count: 1 + step(3),
        area: 120 + 16 * l,
        pierce: 99,
        speed: 280,
        duration: 2.8 + 0.3 * l,
      };
    case 'aura':
      return {
        damage: 4 + 2.2 * l,
        cooldown: 0.3,
        count: 1,
        area: 78 + 11 * l,
        pierce: 99,
        speed: 0,
        duration: 0,
      };
  }
}

// ── Player stats and level-up boosts ─────────────────────────────────────────

export interface PlayerStats {
  maxHp: number;
  regen: number;
  armor: number;
  speed: number;
  /** Damage multiplier. */
  might: number;
  /** Cooldown multiplier (lower is faster). */
  haste: number;
  /** Area multiplier. */
  area: number;
  /** Extra projectiles, swings and hits on every weapon. */
  amount: number;
  crit: number;
  magnet: number;
  greed: number;
}

export function baseStats(): PlayerStats {
  return {
    maxHp: 100,
    regen: 0,
    armor: 0,
    speed: 170,
    might: 1,
    haste: 1,
    area: 1,
    amount: 0,
    crit: 0.05,
    magnet: 95,
    greed: 1,
  };
}

export type StatId =
  | 'power'
  | 'speed'
  | 'haste'
  | 'multi'
  | 'vitality'
  | 'regen'
  | 'area'
  | 'crit'
  | 'armor'
  | 'magnet';

export interface StatDef {
  id: StatId;
  name: string;
  icon: IconName;
  rarity: Rarity;
  blurb: string;
  max: number;
  apply: (s: PlayerStats) => void;
}

export const STAT_BOOSTS: Record<StatId, StatDef> = {
  power: {
    id: 'power',
    name: 'Power',
    icon: 'bicep',
    rarity: 'normal',
    blurb: '+15% damage on everything.',
    max: 8,
    apply: (s) => (s.might += 0.15),
  },
  speed: {
    id: 'speed',
    name: 'Swift Feet',
    icon: 'footprints',
    rarity: 'normal',
    blurb: '+9% movement speed.',
    max: 5,
    apply: (s) => (s.speed *= 1.09),
  },
  haste: {
    id: 'haste',
    name: 'Attack Speed',
    icon: 'fastForward',
    rarity: 'rare',
    blurb: 'Weapons recharge 9% faster.',
    max: 6,
    apply: (s) => (s.haste *= 0.91),
  },
  multi: {
    id: 'multi',
    name: 'Multi-hit',
    icon: 'asterisk',
    rarity: 'legendary',
    blurb: '+1 projectile, swing or hit for every weapon.',
    max: 4,
    apply: (s) => (s.amount += 1),
  },
  vitality: {
    id: 'vitality',
    name: 'Vitality',
    icon: 'heart',
    rarity: 'normal',
    blurb: '+25 max health, and heals 25.',
    max: 6,
    apply: (s) => (s.maxHp += 25),
  },
  regen: {
    id: 'regen',
    name: 'Regeneration',
    icon: 'heartPulse',
    rarity: 'epic',
    blurb: 'Recover 0.7 health every second.',
    max: 5,
    apply: (s) => (s.regen += 0.7),
  },
  area: {
    id: 'area',
    name: 'Reach',
    icon: 'globe',
    rarity: 'rare',
    blurb: '+12% attack size.',
    max: 5,
    apply: (s) => (s.area += 0.12),
  },
  crit: {
    id: 'crit',
    name: 'Critical Eye',
    icon: 'target',
    rarity: 'epic',
    blurb: '+6% chance to deal double damage.',
    max: 5,
    apply: (s) => (s.crit += 0.06),
  },
  armor: {
    id: 'armor',
    name: 'Iron Skin',
    icon: 'shield',
    rarity: 'rare',
    blurb: 'Take 2 less damage from every hit.',
    max: 5,
    apply: (s) => (s.armor += 2),
  },
  magnet: {
    id: 'magnet',
    name: 'Magnet',
    icon: 'magnet',
    rarity: 'normal',
    blurb: 'Pick up energy from 35% further away.',
    max: 4,
    apply: (s) => (s.magnet *= 1.35),
  },
};

export const STAT_IDS = Object.keys(STAT_BOOSTS) as StatId[];

/** Energy needed to go from `level` to the next one. */
export function xpForLevel(level: number): number {
  return Math.round(4 + level * 4 + level * level * 0.45);
}

// ── Forge: permanent upgrades bought with gold between runs ──────────────────

export type ForgeId = 'might' | 'vitality' | 'swift' | 'haste' | 'multi' | 'greed' | 'revive';

export interface ForgeDef {
  id: ForgeId;
  name: string;
  icon: IconName;
  rarity: Rarity;
  blurb: string;
  max: number;
  baseCost: number;
  apply: (s: PlayerStats, level: number) => void;
}

export const FORGE: Record<ForgeId, ForgeDef> = {
  might: {
    id: 'might',
    name: 'Might',
    icon: 'bicep',
    rarity: 'normal',
    blurb: '+8% damage per level.',
    max: 5,
    baseCost: 60,
    apply: (s, l) => (s.might += 0.08 * l),
  },
  vitality: {
    id: 'vitality',
    name: 'Toughness',
    icon: 'heart',
    rarity: 'normal',
    blurb: '+15 max health per level.',
    max: 5,
    baseCost: 50,
    apply: (s, l) => (s.maxHp += 15 * l),
  },
  swift: {
    id: 'swift',
    name: 'Swiftness',
    icon: 'footprints',
    rarity: 'normal',
    blurb: '+5% speed per level.',
    max: 5,
    baseCost: 50,
    apply: (s, l) => (s.speed *= 1 + 0.05 * l),
  },
  haste: {
    id: 'haste',
    name: 'Fury',
    icon: 'fastForward',
    rarity: 'rare',
    blurb: 'Weapons recharge 5% faster per level.',
    max: 5,
    baseCost: 70,
    apply: (s, l) => (s.haste *= 1 - 0.05 * l),
  },
  multi: {
    id: 'multi',
    name: 'Many Hands',
    icon: 'asterisk',
    rarity: 'epic',
    blurb: '+1 hit for every weapon per level.',
    max: 2,
    baseCost: 400,
    apply: (s, l) => (s.amount += l),
  },
  greed: {
    id: 'greed',
    name: 'Greed',
    icon: 'coins',
    rarity: 'rare',
    blurb: '+15% gold per level.',
    max: 5,
    baseCost: 40,
    apply: (s, l) => (s.greed += 0.15 * l),
  },
  revive: {
    id: 'revive',
    name: 'Second Life',
    icon: 'sparkles',
    rarity: 'legendary',
    blurb: 'Rise again once per run when you fall.',
    max: 1,
    baseCost: 600,
    apply: () => undefined,
  },
};

export const FORGE_IDS = Object.keys(FORGE) as ForgeId[];

export function forgeCost(id: ForgeId, level: number): number {
  const def = FORGE[id];
  return Math.round(def.baseCost * (1 + level * 0.9) ** 1.35);
}
