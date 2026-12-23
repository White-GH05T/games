/**
 * Everything Sticky Fight is made of: enemy kinds, the twelve weapons and powers in four
 * families, the level-up stat boosts and the permanent Forge upgrades.
 */

import type { IconName } from '../../ui/components/icons';

// ── Enemies ──────────────────────────────────────────────────────────────────

export type EnemyKind =
  | 'grunt'
  | 'runner'
  | 'brute'
  | 'spitter'
  | 'bomber'
  | 'zombie'
  | 'soldier'
  | 'samurai'
  | 'tank'
  | 'boss';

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
  /** Player level this kind needs before it joins the horde (none if left out). */
  level?: number;
  /** What the arrival banner calls them, e.g. "Zombies". */
  name?: string;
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
  // ── The late horde: these only come once the player reaches level 30 and up. ──
  /** Slow and tough; some climb back up once after they fall. */
  zombie: {
    hp: 55,
    speed: 44,
    damage: 13,
    radius: 12,
    scale: 1.08,
    color: '#8fe05a',
    xp: 3,
    from: 0,
    weight: 5,
    level: 30,
    name: 'Zombies',
  },
  /** Keeps its distance and fires three-round bursts from a rifle. */
  soldier: {
    hp: 40,
    speed: 76,
    damage: 8,
    radius: 11,
    scale: 1.05,
    color: '#d8c27a',
    xp: 4,
    from: 0,
    weight: 3.5,
    level: 33,
    name: 'Soldiers',
  },
  /** Closes in, then lunges with a katana slash. */
  samurai: {
    hp: 75,
    speed: 92,
    damage: 18,
    radius: 12,
    scale: 1.12,
    color: '#ff4040',
    xp: 5,
    from: 0,
    weight: 2.4,
    level: 36,
    name: 'Samurai',
  },
  /** Huge and slow; its cannon lobs shells that explode where you stood. */
  tank: {
    hp: 520,
    speed: 32,
    damage: 26,
    radius: 32,
    scale: 2.1,
    color: '#7d9a46',
    xp: 30,
    from: 0,
    weight: 0.45,
    level: 40,
    name: 'Tanks',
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
/** Enemies also toughen as you level up, and much faster past level 30. */
export function enemyLevelHp(level: number): number {
  return 1 + 0.02 * (level - 1) + 0.035 * Math.max(0, level - 30);
}
export function enemyLevelDamage(level: number): number {
  return 1 + 0.01 * (level - 1) + 0.02 * Math.max(0, level - 30);
}
/** New enemies per second at `t` seconds. */
export function spawnRate(t: number): number {
  return Math.min(30, 2 + t * 0.055 + (t / 130) ** 2 * 1.4);
}

// ── Modes ────────────────────────────────────────────────────────────────────

export type Difficulty = 'easy' | 'normal' | 'difficult' | 'hell';

export const DIFFICULTIES: readonly Difficulty[] = ['easy', 'normal', 'difficult', 'hell'];

export interface DifficultyDef {
  label: string;
  blurb: string;
  color: string;
  /** Multipliers on enemy health, enemy damage and how fast new enemies arrive. */
  enemyHp: number;
  enemyDamage: number;
  spawn: number;
  /** Multiplier on all the gold the run pays out. */
  gold: number;
  /** Above 1, Rare, Epic and Legendary finds turn up more often. */
  luck: number;
}

export const DIFFICULTY_INFO: Record<Difficulty, DifficultyDef> = {
  easy: {
    label: 'Easy',
    blurb: 'Weaker, slower hordes.',
    color: '#5ee07a',
    enemyHp: 0.65,
    enemyDamage: 0.6,
    spawn: 0.75,
    gold: 0.6,
    luck: 0.85,
  },
  normal: {
    label: 'Normal',
    blurb: 'The fight as intended.',
    color: '#4da3ff',
    enemyHp: 1,
    enemyDamage: 1,
    spawn: 1,
    gold: 1,
    luck: 1,
  },
  difficult: {
    label: 'Difficult',
    blurb: 'Tougher, faster hordes. Better loot.',
    color: '#ff9a2e',
    enemyHp: 1.45,
    enemyDamage: 1.4,
    spawn: 1.25,
    gold: 1.8,
    luck: 1.35,
  },
  hell: {
    label: 'Hell',
    blurb: 'Brutal. The richest rewards.',
    color: '#ff3b3b',
    enemyHp: 2.2,
    enemyDamage: 2,
    spawn: 1.6,
    gold: 3,
    luck: 1.8,
  },
};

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

/** What kind of skill it is: area damage, crowd control or defence. */
export type SkillTag = 'melee' | 'aoe' | 'cc' | 'kill' | 'def' | 'loot';

export const SKILL_TAG_INFO: Record<SkillTag, { label: string; title: string; color: string }> = {
  melee: { label: 'MELEE', title: 'Melee: close-up weapon strikes', color: '#d7dde8' },
  aoe: { label: 'AOE', title: 'Area damage: hits every enemy in a zone', color: '#ff9a3d' },
  cc: { label: 'CC', title: 'Crowd control: stuns, freezes, slows or pulls', color: '#7fe9ff' },
  kill: {
    label: 'INSTANT KILL',
    title: 'Instant kill: wipes out every enemy it hits (bosses lose a big chunk)',
    color: '#ff4d6d',
  },
  def: { label: 'DEF', title: 'Defence: avoids or blocks hits', color: '#8dffb0' },
  loot: { label: 'COLLECT', title: 'Collecting: picks up points for you', color: '#ffd84d' },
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
  | 'aura'
  | 'quake'
  | 'iceprison'
  | 'meteor'
  | 'phantom'
  | 'timewarp'
  | 'prism'
  | 'daggers'
  | 'axe'
  | 'katana'
  | 'flail'
  | 'scythe'
  | 'voidcut'
  | 'tsunami'
  | 'nuke'
  | 'glaive'
  | 'mines'
  | 'flask'
  | 'breath'
  | 'clone'
  | 'laser'
  | 'magnetpulse';

export interface WeaponDef {
  id: WeaponId;
  name: string;
  category: Category;
  rarity: Rarity;
  icon: IconName;
  color: string;
  blurb: string;
  tags: SkillTag[];
}

export const MAX_WEAPON_LEVEL = 5;
/** No cap: a run can hold every skill there is. */
export const MAX_WEAPONS = Infinity;

export const WEAPONS: Record<WeaponId, WeaponDef> = {
  blade: {
    id: 'blade',
    name: 'Ancient Blade',
    category: 'ancient',
    rarity: 'normal',
    icon: 'sword',
    color: '#ffe08a',
    blurb: 'Sweeps a glowing arc through nearby enemies.',
    tags: ['melee'],
  },
  spear: {
    id: 'spear',
    name: 'Dragon Spear',
    category: 'ancient',
    rarity: 'rare',
    icon: 'swords',
    color: '#ffb347',
    blurb: 'A long thrust that pierces a whole line of foes.',
    tags: ['melee'],
  },
  bow: {
    id: 'bow',
    name: 'Elven Longbow',
    category: 'ancient',
    rarity: 'normal',
    icon: 'bow',
    color: '#c8ff6b',
    blurb: 'Arrows that fly through several enemies.',
    tags: [],
  },
  pistol: {
    id: 'pistol',
    name: 'Twin Pistols',
    category: 'modern',
    rarity: 'normal',
    icon: 'crosshair',
    color: '#7fe9ff',
    blurb: 'Rapid shots at the nearest enemy.',
    tags: [],
  },
  shotgun: {
    id: 'shotgun',
    name: 'Street Sweeper',
    category: 'modern',
    rarity: 'rare',
    icon: 'bomb',
    color: '#ffd166',
    blurb: 'A wide blast of pellets at close range.',
    tags: [],
  },
  rocket: {
    id: 'rocket',
    name: 'Rocket Launcher',
    category: 'modern',
    rarity: 'epic',
    icon: 'rocket',
    color: '#ff8c42',
    blurb: 'Rockets that explode across a crowd.',
    tags: ['aoe'],
  },
  fireball: {
    id: 'fireball',
    name: 'Phoenix Fireball',
    category: 'magic',
    rarity: 'epic',
    icon: 'flame',
    color: '#ff6b3d',
    blurb: 'Seeking fireballs that burst on impact.',
    tags: ['aoe'],
  },
  lightning: {
    id: 'lightning',
    name: 'Chain Lightning',
    category: 'magic',
    rarity: 'legendary',
    icon: 'zap',
    color: '#9ad7ff',
    blurb: 'Lightning that jumps from enemy to enemy.',
    tags: [],
  },
  orbs: {
    id: 'orbs',
    name: 'Arcane Orbs',
    category: 'magic',
    rarity: 'rare',
    icon: 'orbit',
    color: '#d38bff',
    blurb: 'Orbs that circle you and smash anything they touch.',
    tags: [],
  },
  nova: {
    id: 'nova',
    name: 'Frost Nova',
    category: 'supernatural',
    rarity: 'epic',
    icon: 'snowflake',
    color: '#a8f0ff',
    blurb: 'An icy burst that hurts and slows everyone around you.',
    tags: ['aoe', 'cc'],
  },
  vortex: {
    id: 'vortex',
    name: 'Void Vortex',
    category: 'supernatural',
    rarity: 'legendary',
    icon: 'tornado',
    color: '#8f7bff',
    blurb: 'Opens a rift that drags enemies in and grinds them down.',
    tags: ['aoe', 'cc'],
  },
  aura: {
    id: 'aura',
    name: 'Spirit Aura',
    category: 'supernatural',
    rarity: 'legendary',
    icon: 'ghost',
    color: '#7dffb2',
    blurb: 'A ghostly field that burns every enemy close to you.',
    tags: ['aoe'],
  },
  quake: {
    id: 'quake',
    name: 'Earthshaker',
    category: 'ancient',
    rarity: 'normal',
    icon: 'hammer',
    color: '#ffb84d',
    blurb: 'Slams the ground: the shockwave hurts, throws back and stuns everyone around you.',
    tags: ['aoe', 'cc'],
  },
  iceprison: {
    id: 'iceprison',
    name: 'Ice Prison',
    category: 'magic',
    rarity: 'rare',
    icon: 'hexagon',
    color: '#8fe3ff',
    blurb: "Freezes a crowd solid: they can't move, hit or shoot until the ice breaks.",
    tags: ['cc'],
  },
  meteor: {
    id: 'meteor',
    name: 'Meteor Storm',
    category: 'magic',
    rarity: 'epic',
    icon: 'flameKindling',
    color: '#ff7a2e',
    blurb: 'Calls blazing meteors down on the crowds and leaves the ground burning.',
    tags: ['aoe'],
  },
  phantom: {
    id: 'phantom',
    name: 'Phantom Blades',
    category: 'supernatural',
    rarity: 'epic',
    icon: 'slice',
    color: '#c4b5ff',
    blurb: 'Ghost swords that hunt enemies down and slice straight through them.',
    tags: [],
  },
  timewarp: {
    id: 'timewarp',
    name: 'Time Warp',
    category: 'supernatural',
    rarity: 'legendary',
    icon: 'hourglass',
    color: '#ffd84d',
    blurb: 'Bends time around you: enemies and their shots crawl inside the field.',
    tags: ['aoe', 'cc'],
  },
  prism: {
    id: 'prism',
    name: 'Prism Beam',
    category: 'magic',
    rarity: 'legendary',
    icon: 'rainbow',
    color: '#ff7bd5',
    blurb: 'Rainbow lasers sweep around you, burning through everything they touch.',
    tags: ['aoe'],
  },
  // More melee weapons.
  daggers: {
    id: 'daggers',
    name: 'Twin Daggers',
    category: 'ancient',
    rarity: 'normal',
    icon: 'pocketKnife',
    color: '#e6edf5',
    blurb: 'A flurry of lightning-quick stabs at whoever is closest.',
    tags: ['melee'],
  },
  axe: {
    id: 'axe',
    name: 'Battle Axe',
    category: 'ancient',
    rarity: 'normal',
    icon: 'axe',
    color: '#ffb36b',
    blurb: 'Slow, heavy cleaves that hack through a whole half-circle and hurl enemies back.',
    tags: ['melee', 'aoe'],
  },
  katana: {
    id: 'katana',
    name: 'Katana',
    category: 'ancient',
    rarity: 'rare',
    icon: 'slash',
    color: '#ff5d8f',
    blurb: 'A lightning draw-cut: one long, clean line through everything in its path.',
    tags: ['melee'],
  },
  flail: {
    id: 'flail',
    name: 'Morning Star',
    category: 'ancient',
    rarity: 'rare',
    icon: 'circleDot',
    color: '#c9d3e0',
    blurb: 'A spiked ball on a chain whirls around you, smashing enemies away.',
    tags: ['melee', 'cc'],
  },
  scythe: {
    id: 'scythe',
    name: 'Reaper Scythe',
    category: 'supernatural',
    rarity: 'epic',
    icon: 'moon',
    color: '#a4ff5c',
    blurb: 'A full spinning reap around you; every kill heals you a little.',
    tags: ['melee', 'aoe'],
  },
  // Instant kills.
  voidcut: {
    id: 'voidcut',
    name: 'Void Cut',
    category: 'supernatural',
    rarity: 'epic',
    icon: 'scissors',
    color: '#b46bff',
    blurb: 'Slices reality in a line across the screen: everything on it is cut down at once.',
    tags: ['kill'],
  },
  tsunami: {
    id: 'tsunami',
    name: 'Tsunami',
    category: 'magic',
    rarity: 'legendary',
    icon: 'waves',
    color: '#38b6ff',
    blurb: 'A giant wave sweeps across the whole field and washes away every enemy it meets.',
    tags: ['kill', 'aoe'],
  },
  nuke: {
    id: 'nuke',
    name: 'Nuclear Strike',
    category: 'modern',
    rarity: 'legendary',
    icon: 'radiation',
    color: '#ffe14d',
    blurb: 'Calls a nuke on the biggest crowd. Nothing inside the blast survives.',
    tags: ['kill', 'aoe'],
  },
  glaive: {
    id: 'glaive',
    name: 'Boomerang Glaive',
    category: 'ancient',
    rarity: 'normal',
    icon: 'disc',
    color: '#7ff0c8',
    blurb:
      'Throws a spinning glaive that cuts through foes on the way out and again on the way back.',
    tags: [],
  },
  mines: {
    id: 'mines',
    name: 'Land Mines',
    category: 'modern',
    rarity: 'normal',
    icon: 'bomb',
    color: '#ff9a3d',
    blurb: 'Drops mines around you. Anything that steps on one is blown away.',
    tags: ['aoe'],
  },
  flask: {
    id: 'flask',
    name: 'Toxic Flask',
    category: 'magic',
    rarity: 'rare',
    icon: 'flask',
    color: '#9dff4f',
    blurb: 'Smashes a flask in the crowd. Its poison cloud hurts and slows everything inside.',
    tags: ['aoe', 'cc'],
  },
  breath: {
    id: 'breath',
    name: 'Dragon Breath',
    category: 'supernatural',
    rarity: 'rare',
    icon: 'dragon',
    color: '#ff7a2e',
    blurb: 'Breathes a cone of dragon fire at the nearest enemies.',
    tags: ['aoe'],
  },
  clone: {
    id: 'clone',
    name: 'Shadow Clone',
    category: 'supernatural',
    rarity: 'epic',
    icon: 'users',
    color: '#b06bff',
    blurb: 'Summons shadow copies of you that hunt enemies down and slash them.',
    tags: ['melee'],
  },
  laser: {
    id: 'laser',
    name: 'Orbital Laser',
    category: 'modern',
    rarity: 'legendary',
    icon: 'satellite',
    color: '#ff3df2',
    blurb: 'A laser from orbit sweeps across the biggest crowd, burning everything in its path.',
    tags: ['aoe'],
  },
  magnetpulse: {
    id: 'magnetpulse',
    name: 'Magnet Pulse',
    category: 'supernatural',
    rarity: 'rare',
    icon: 'magnet',
    color: '#ff5a6e',
    blurb: 'Every 8 seconds, pulls in every energy gem and coin on the field, however far away.',
    tags: ['loot'],
  },
};

/** Close-up weapons, each of which can be picked to start a run with. */
export const STARTERS: readonly WeaponId[] = [
  'blade',
  'axe',
  'daggers',
  'katana',
  'spear',
  'flail',
  'scythe',
];

/** For instant-kill skills: how much of a boss's health one hit takes instead. */
export function bossChunk(level: number): number {
  return 0.15 + 0.03 * (Math.max(1, Math.min(MAX_WEAPON_LEVEL, level)) - 1);
}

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
    // duration: seconds stunned.
    case 'quake':
      return {
        damage: 18 + 7 * l,
        cooldown: 3.6 - 0.25 * l,
        count: 1,
        area: 125 + 16 * l,
        pierce: 99,
        speed: 0,
        duration: 0.7 + 0.12 * l,
      };
    // count: crowds frozen per cast; duration: seconds frozen.
    case 'iceprison':
      return {
        damage: 8 + 4 * l,
        cooldown: 5 - 0.35 * l,
        count: 1 + step(2) + step(4),
        area: 85 + 12 * l,
        pierce: 99,
        speed: 0,
        duration: 1.7 + 0.25 * l,
      };
    // count: meteors per cast; duration: seconds the ground burns.
    case 'meteor':
      return {
        damage: 46 + 16 * l,
        cooldown: 4.2 - 0.3 * l,
        count: 2 + Math.floor(l / 2),
        area: 88 + 10 * l,
        pierce: 99,
        speed: 0,
        duration: 2 + 0.3 * l,
      };
    case 'phantom':
      return {
        damage: 14 + 5 * l,
        cooldown: 2.1 - 0.15 * l,
        count: 2 + step(1) + step(3),
        area: 10,
        pierce: 3 + l,
        speed: 540,
        duration: 3,
      };
    // speed: how fast enemies move inside the field (lower is slower).
    case 'timewarp':
      return {
        damage: 3 + 1.5 * l,
        cooldown: 0.25,
        count: 1,
        area: 150 + 18 * l,
        pierce: 99,
        speed: 0.38 - 0.04 * l,
        duration: 0,
      };
    // count: stabs per flurry; area: reach.
    case 'daggers':
      return {
        damage: 8 + 3 * l,
        cooldown: 0.45 - 0.03 * l,
        count: 2 + step(2) + step(4),
        area: 72 + 8 * l,
        pierce: 99,
        speed: 0,
        duration: 0.14,
      };
    case 'axe':
      return {
        damage: 30 + 11 * l,
        cooldown: 1.6 - 0.1 * l,
        count: 1 + step(3),
        area: 108 + 12 * l,
        pierce: 99,
        speed: 0,
        duration: 0.32,
      };
    // count: cuts; area: length of each cut.
    case 'katana':
      return {
        damage: 24 + 9 * l,
        cooldown: 1.15 - 0.08 * l,
        count: 1 + step(2) + step(4),
        area: 230 + 25 * l,
        pierce: 99,
        speed: 0,
        duration: 0.3,
      };
    // count: balls; area: chain length; speed: turns per second; cooldown: per enemy.
    case 'flail':
      return {
        damage: 20 + 7 * l,
        cooldown: 0.6,
        count: 1 + step(2) + step(4),
        area: 78 + 8 * l,
        pierce: 99,
        speed: 3.6 + 0.2 * l,
        duration: 0,
      };
    // count: spins per use.
    case 'scythe':
      return {
        damage: 26 + 9 * l,
        cooldown: 2.4 - 0.15 * l,
        count: 1 + step(3),
        area: 135 + 15 * l,
        pierce: 99,
        speed: 0,
        duration: 0.45,
      };
    // count: cuts; area: width of the cut; duration: warning before it lands.
    case 'voidcut':
      return {
        damage: 0,
        cooldown: 11 - 0.8 * l,
        count: 1 + step(2) + step(4),
        area: 46 + 6 * l,
        pierce: 99,
        speed: 0,
        duration: 0.45,
      };
    // count: waves; area: half the wave's width; speed: how fast it rolls.
    case 'tsunami':
      return {
        damage: 0,
        cooldown: 24 - 2 * l,
        count: 1 + step(4),
        area: 420 + 40 * l,
        pierce: 99,
        speed: 640,
        duration: 0,
      };
    // area: blast radius; duration: warning before it lands.
    case 'nuke':
      return {
        damage: 0,
        cooldown: 28 - 2.5 * l,
        count: 1,
        area: 250 + 30 * l,
        pierce: 99,
        speed: 0,
        duration: 1.4,
      };
    // area: how far it flies out; speed: throw speed.
    case 'glaive':
      return {
        damage: 16 + 6 * l,
        cooldown: 1.3 - 0.08 * l,
        count: 1 + step(2) + step(4),
        area: 260 + 25 * l,
        pierce: 99,
        speed: 560,
        duration: 1.6,
      };
    // count: mines per drop; area: blast radius; duration: seconds a mine waits.
    case 'mines':
      return {
        damage: 34 + 14 * l,
        cooldown: 1.6 - 0.12 * l,
        count: 1 + step(3),
        area: 80 + 10 * l,
        pierce: 99,
        speed: 0,
        duration: 18,
      };
    // damage: per poison tick; area: cloud radius; duration: cloud seconds.
    case 'flask':
      return {
        damage: 6 + 2.5 * l,
        cooldown: 3.2 - 0.25 * l,
        count: 1 + step(2) + step(4),
        area: 85 + 10 * l,
        pierce: 99,
        speed: 0,
        duration: 3.5 + 0.5 * l,
      };
    // area: flame reach; speed: half-width of the cone (radians).
    case 'breath':
      return {
        damage: 10 + 4 * l,
        cooldown: 1.1 - 0.07 * l,
        count: 1 + step(3),
        area: 210 + 20 * l,
        pierce: 99,
        speed: 0.42 + 0.04 * l,
        duration: 0.45,
      };
    // count: clones at once; cooldown: seconds between summons; area: slash reach;
    // speed: run speed; duration: seconds a clone lasts.
    case 'clone':
      return {
        damage: 14 + 6 * l,
        cooldown: 9 - 0.6 * l,
        count: 1 + step(2) + step(4),
        area: 85 + 8 * l,
        pierce: 99,
        speed: 230,
        duration: 7 + l,
      };
    // damage: per tick; area: beam half-width; speed: sweep speed; duration: sweep seconds.
    case 'laser':
      return {
        damage: 14 + 5 * l,
        cooldown: 9 - 0.7 * l,
        count: 1 + step(3),
        area: 34 + 4 * l,
        pierce: 99,
        speed: 360 + 20 * l,
        duration: 1.4 + 0.15 * l,
      };
    // Collects instead of hurting: cooldown is the wait between pulses, and it reaches the
    // whole field at every level.
    case 'magnetpulse':
      return {
        damage: 0,
        cooldown: 8 - l,
        count: 1,
        area: 170,
        pierce: 0,
        speed: 0,
        duration: 0.7,
      };
    // count: beams; area: beam length; speed: turns per second (radians).
    case 'prism':
      return {
        damage: 5 + 2.4 * l,
        cooldown: 0.18,
        count: 2 + step(1) + step(3),
        area: 230 + 25 * l,
        pierce: 99,
        speed: 1.3 + 0.15 * l,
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
  /** Chance to dodge a hit completely. */
  dodge: number;
  /** Hits the barrier can hold (0 = no barrier) and seconds to recharge one. */
  barrier: number;
  barrierCd: number;
  /** Seconds between Deflector zaps (0 = no Deflector) and how close a shot must come. */
  deflect: number;
  deflectR: number;
  /** Chance that an enemy shot bounces back instead of hurting you. */
  reflect: number;
  /** Energy multiplier on every gem picked up. */
  growth: number;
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
    growth: 1,
    dodge: 0,
    barrier: 0,
    barrierCd: 0,
    deflect: 0,
    deflectR: 0,
    reflect: 0,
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
  | 'magnet'
  | 'evasion'
  | 'barrier'
  | 'deflector'
  | 'mirror';

export interface StatDef {
  id: StatId;
  name: string;
  icon: IconName;
  rarity: Rarity;
  blurb: string;
  max: number;
  tags?: SkillTag[];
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
  // Defence: ways to avoid, block and turn back hits, enemy shots above all.
  evasion: {
    id: 'evasion',
    name: 'Evasion',
    icon: 'wind',
    rarity: 'normal',
    blurb: '+8% chance to dodge any hit.',
    tags: ['def'],
    max: 4,
    apply: (s) => (s.dodge += 0.08),
  },
  barrier: {
    id: 'barrier',
    name: 'Guardian Barrier',
    icon: 'shieldPlus',
    rarity: 'rare',
    blurb: 'A bubble blocks one hit, then recharges. Faster each level; two hits at level 3.',
    tags: ['def'],
    max: 4,
    // Recharge 10 s, 8.5 s, 7 s, 5.5 s; holds two hits from level 3.
    apply: (s) => {
      s.barrierCd = s.barrierCd === 0 ? 10 : s.barrierCd - 1.5;
      s.barrier = s.barrierCd <= 7 ? 2 : 1;
    },
  },
  deflector: {
    id: 'deflector',
    name: 'Deflector',
    icon: 'shieldHalf',
    rarity: 'epic',
    blurb: 'Zaps enemy shots before they reach you. Faster and wider each level.',
    tags: ['def'],
    max: 4,
    apply: (s) => {
      s.deflect = s.deflect === 0 ? 0.7 : s.deflect * 0.72;
      s.deflectR = s.deflectR === 0 ? 110 : s.deflectR + 25;
    },
  },
  mirror: {
    id: 'mirror',
    name: 'Mirror Ward',
    icon: 'mirror',
    rarity: 'legendary',
    blurb: '25% of enemy shots that reach you bounce back and hit them instead.',
    tags: ['def'],
    max: 3,
    apply: (s) => (s.reflect += 0.25),
  },
};

export const STAT_IDS = Object.keys(STAT_BOOSTS) as StatId[];

// ── Boosters: endless level-up rewards that stack forever ────────────────────

export type BoostId = 'xp' | 'money' | 'health' | 'power' | 'rapid' | 'iron';

export interface BoostDef {
  id: BoostId;
  name: string;
  icon: IconName;
  color: string;
  blurb: string;
  apply: (s: PlayerStats) => void;
}

export const BOOSTERS: Record<BoostId, BoostDef> = {
  xp: {
    id: 'xp',
    name: 'Level Booster',
    icon: 'arrowUp',
    color: '#7fe9ff',
    blurb: '+20% energy from every gem, so you level up faster.',
    apply: (s) => (s.growth += 0.2),
  },
  money: {
    id: 'money',
    name: 'Money Booster',
    icon: 'coins',
    color: '#ffd84d',
    blurb: '+20% gold from coins and chests, and 30 gold right now.',
    apply: (s) => (s.greed += 0.2),
  },
  health: {
    id: 'health',
    name: 'Health Booster',
    icon: 'heartPulse',
    color: '#ff6b9a',
    blurb: '+25 max health, and heals 40% of it.',
    apply: (s) => (s.maxHp += 25),
  },
  power: {
    id: 'power',
    name: 'Power Booster',
    icon: 'bicep',
    color: '#ff9a3d',
    blurb: '+8% damage on every skill.',
    apply: (s) => (s.might += 0.08),
  },
  rapid: {
    id: 'rapid',
    name: 'Rapid Booster',
    icon: 'fastForward',
    color: '#b06bff',
    blurb: 'Every skill recharges 5% faster.',
    apply: (s) => (s.haste = Math.max(0.3, s.haste * 0.95)),
  },
  iron: {
    id: 'iron',
    name: 'Iron Booster',
    icon: 'shield',
    color: '#9fb4c8',
    blurb: '+1.5 armour, so every hit you take is weaker.',
    apply: (s) => (s.armor += 1.5),
  },
};

export const BOOST_IDS = Object.keys(BOOSTERS) as BoostId[];

/** From this level, boosters can turn up among the level-up cards (and fill any empty one). */
export const BOOSTER_LEVEL = 10;

/** Energy needed to go from `level` to the next one. */
export function xpForLevel(level: number): number {
  return Math.round(4 + level * 4 + level * level * 0.45);
}

// ── Forge: permanent upgrades bought with gold between runs ──────────────────

export type ForgeId =
  'might' | 'vitality' | 'swift' | 'haste' | 'multi' | 'greed' | 'aegis' | 'revive';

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
  aegis: {
    id: 'aegis',
    name: 'Aegis',
    icon: 'shieldPlus',
    rarity: 'epic',
    blurb: 'Start every run with a Guardian Barrier.',
    max: 1,
    baseCost: 350,
    // The run starts with Guardian Barrier at level 1 (see the world's starting boosts).
    apply: () => undefined,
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

/** Armory: gold to unlock a skill for the start of every run (rarer costs more). */
const ARMORY_BASE: Record<Rarity, number> = { normal: 150, rare: 300, epic: 600, legendary: 1200 };

/** Gold to raise a skill's starting level from `level` (0 = not owned yet) to the next. */
export function armoryCost(id: WeaponId, level: number): number {
  return Math.round(ARMORY_BASE[WEAPONS[id].rarity] * (1 + 0.8 * level));
}

export function forgeCost(id: ForgeId, level: number): number {
  const def = FORGE[id];
  return Math.round(def.baseCost * (1 + level * 0.9) ** 1.35);
}

// ── Wardrobe: costumes for the fighter, bought with gold ─────────────────────

export type CostumeId =
  | 'classic'
  | 'shadow'
  | 'ninja'
  | 'cowboy'
  | 'pirate'
  | 'samurai'
  | 'knight'
  | 'wizard'
  | 'cyber'
  | 'devil'
  | 'angel'
  | 'flame'
  | 'king'
  | 'golden'
  | 'rainbow';

/** What sits on the fighter's head. */
export type Hat =
  | 'bandana'
  | 'ninja'
  | 'cowboy'
  | 'pirate'
  | 'kasa'
  | 'helmet'
  | 'wizard'
  | 'visor'
  | 'horns'
  | 'halo'
  | 'fire'
  | 'crown';

/** What streams behind the fighter while running. */
export type Trail = 'none' | 'shadow' | 'spark' | 'fire' | 'rainbow';

export interface CostumeDef {
  id: CostumeId;
  name: string;
  rarity: Rarity;
  cost: number;
  blurb: string;
  /** Stick body and head colour, and the soft glow around it. */
  body: string;
  glow: string;
  /** Headband, hat trim or hat colour. */
  accent: string;
  hat: Hat;
  /** Cape colour, if it has one. */
  cape?: string;
  trail: Trail;
}

/** Co-op: each player's colour, for their marker, health bar and joystick. */
export const PLAYER_COLORS = ['#ff4fa3', '#4dc3ff'] as const;

/** The outfit a player wears. Player 2's Classic is blue, so two Classics can be told apart. */
export function costumeLook(id: CostumeId, player: number): CostumeDef {
  const def = COSTUMES[id];
  if (id !== 'classic' || player === 0) return def;
  return { ...def, body: '#bfe4ff', accent: '#2f8bff', glow: '#4d8dff' };
}

export const COSTUMES: Record<CostumeId, CostumeDef> = {
  classic: {
    id: 'classic',
    name: 'Classic',
    rarity: 'normal',
    cost: 0,
    blurb: 'White fighter, red bandana.',
    body: '#ffffff',
    glow: '#5fe8ff',
    accent: '#ff3b6b',
    hat: 'bandana',
    trail: 'none',
  },
  shadow: {
    id: 'shadow',
    name: 'Shadow',
    rarity: 'normal',
    cost: 300,
    blurb: 'A violet silhouette that leaves afterimages.',
    body: '#b9a8ff',
    glow: '#7b4dff',
    accent: '#3b1f8f',
    hat: 'bandana',
    trail: 'shadow',
  },
  ninja: {
    id: 'ninja',
    name: 'Ninja',
    rarity: 'normal',
    cost: 500,
    blurb: 'Masked, with a long red headband.',
    body: '#d6dbe8',
    glow: '#ff4040',
    accent: '#ff2d2d',
    hat: 'ninja',
    trail: 'none',
  },
  cowboy: {
    id: 'cowboy',
    name: 'Cowboy',
    rarity: 'normal',
    cost: 650,
    blurb: 'Wide-brim hat and a dusty red scarf.',
    body: '#ffe2b8',
    glow: '#ffb347',
    accent: '#8a5a2b',
    hat: 'cowboy',
    trail: 'none',
  },
  pirate: {
    id: 'pirate',
    name: 'Pirate',
    rarity: 'rare',
    cost: 900,
    blurb: 'Tricorn hat, eyepatch and a black cape.',
    body: '#fff4e0',
    glow: '#ff6b6b',
    accent: '#1d1d22',
    hat: 'pirate',
    cape: '#2a2a33',
    trail: 'none',
  },
  samurai: {
    id: 'samurai',
    name: 'Samurai',
    rarity: 'rare',
    cost: 1100,
    blurb: 'Straw kasa hat and a crimson cape.',
    body: '#ffe0e0',
    glow: '#ff4040',
    accent: '#e8c873',
    hat: 'kasa',
    cape: '#b3122e',
    trail: 'none',
  },
  knight: {
    id: 'knight',
    name: 'Knight',
    rarity: 'rare',
    cost: 1500,
    blurb: 'Steel helmet with a plume, royal blue cape.',
    body: '#dbe5f2',
    glow: '#9fc4ff',
    accent: '#ff3b6b',
    hat: 'helmet',
    cape: '#2f4fb3',
    trail: 'none',
  },
  wizard: {
    id: 'wizard',
    name: 'Wizard',
    rarity: 'epic',
    cost: 2000,
    blurb: 'Starry pointed hat, purple robe and sparkles.',
    body: '#efe4ff',
    glow: '#b06bff',
    accent: '#6b2fd6',
    hat: 'wizard',
    cape: '#4b1f99',
    trail: 'spark',
  },
  cyber: {
    id: 'cyber',
    name: 'Cyber',
    rarity: 'epic',
    cost: 2400,
    blurb: 'Neon body and a glowing visor.',
    body: '#8dfff0',
    glow: '#00e5ff',
    accent: '#ff3df2',
    hat: 'visor',
    trail: 'spark',
  },
  devil: {
    id: 'devil',
    name: 'Devil',
    rarity: 'epic',
    cost: 3000,
    blurb: 'Horns, a dark cape and a trail of fire.',
    body: '#ff9a9a',
    glow: '#ff2d2d',
    accent: '#ff2d2d',
    hat: 'horns',
    cape: '#5a0a14',
    trail: 'fire',
  },
  angel: {
    id: 'angel',
    name: 'Angel',
    rarity: 'epic',
    cost: 3000,
    blurb: 'A golden halo and a white cape.',
    body: '#fffbe9',
    glow: '#ffe98a',
    accent: '#ffe14d',
    hat: 'halo',
    cape: '#f4f1ff',
    trail: 'spark',
  },
  flame: {
    id: 'flame',
    name: 'Flame Spirit',
    rarity: 'legendary',
    cost: 4500,
    blurb: 'Hair of fire and a blazing trail.',
    body: '#ffd27a',
    glow: '#ff7a1a',
    accent: '#ff5a1a',
    hat: 'fire',
    trail: 'fire',
  },
  king: {
    id: 'king',
    name: 'King',
    rarity: 'legendary',
    cost: 6000,
    blurb: 'A golden crown and a royal red cape.',
    body: '#fff4d6',
    glow: '#ffd84d',
    accent: '#ffd84d',
    hat: 'crown',
    cape: '#b3122e',
    trail: 'spark',
  },
  golden: {
    id: 'golden',
    name: 'Golden Warrior',
    rarity: 'legendary',
    cost: 8000,
    blurb: 'Solid gold, from helmet to toe.',
    body: '#ffd84d',
    glow: '#ffb800',
    accent: '#fff6a8',
    hat: 'helmet',
    cape: '#c48a00',
    trail: 'spark',
  },
  rainbow: {
    id: 'rainbow',
    name: 'Rainbow Legend',
    rarity: 'legendary',
    cost: 12000,
    blurb: 'Shifts through every colour and leaves a rainbow behind.',
    body: 'rainbow',
    glow: '#ff4fa3',
    accent: 'rainbow',
    hat: 'bandana',
    trail: 'rainbow',
  },
};

export const COSTUME_IDS = Object.keys(COSTUMES) as CostumeId[];
