/**
 * Nova Strike game data: ships, weapons, upgrades, enemies and how levels scale. Every
 * upgrade and weapon level is unlimited; costs and enemy toughness grow with them.
 */

// ── Ships ────────────────────────────────────────────────────────────────────

export type ShipId = 'falcon' | 'viper' | 'titan' | 'phoenix' | 'specter';
export type AbilityId = 'overdrive' | 'phase' | 'bulwark' | 'nova' | 'swarm';

export interface ShipDef {
  id: ShipId;
  name: string;
  blurb: string;
  cost: number;
  hp: number;
  shield: number;
  /** World units per second. */
  speed: number;
  ability: AbilityId;
  /** Seconds between ability uses. */
  cooldown: number;
  /** Hull, trim and engine-glow colours. */
  colors: { hull: string; trim: string; glow: string };
}

export const SHIPS: readonly ShipDef[] = [
  {
    id: 'falcon',
    name: 'Falcon',
    blurb: 'Balanced all-rounder.',
    cost: 0,
    hp: 100,
    shield: 40,
    speed: 22,
    ability: 'overdrive',
    cooldown: 16,
    colors: { hull: '#3d8fff', trim: '#e8f0ff', glow: '#5fd3ff' },
  },
  {
    id: 'viper',
    name: 'Viper',
    blurb: 'Light and very fast.',
    cost: 900,
    hp: 85,
    shield: 35,
    speed: 29,
    ability: 'phase',
    cooldown: 11,
    colors: { hull: '#ff3b4d', trim: '#22222e', glow: '#ff9a3d' },
  },
  {
    id: 'titan',
    name: 'Titan',
    blurb: 'Heavy armour, slow engines.',
    cost: 2400,
    hp: 170,
    shield: 70,
    speed: 18,
    ability: 'bulwark',
    cooldown: 18,
    colors: { hull: '#2fbf5f', trim: '#24352a', glow: '#b8ff5a' },
  },
  {
    id: 'phoenix',
    name: 'Phoenix',
    blurb: 'Burns the whole screen.',
    cost: 5500,
    hp: 120,
    shield: 55,
    speed: 24,
    ability: 'nova',
    cooldown: 20,
    colors: { hull: '#ffb020', trim: '#e8401f', glow: '#ffe14d' },
  },
  {
    id: 'specter',
    name: 'Specter',
    blurb: 'Stealth fighter with a missile swarm.',
    cost: 11000,
    hp: 110,
    shield: 60,
    speed: 26,
    ability: 'swarm',
    cooldown: 14,
    colors: { hull: '#9b5cff', trim: '#ff5fd2', glow: '#d38cff' },
  },
];

export const ABILITIES: Record<AbilityId, { name: string; text: string; seconds: number }> = {
  overdrive: { name: 'Overdrive', text: 'Triple fire rate and +50% damage.', seconds: 6 },
  phase: { name: 'Phase Dash', text: 'Untouchable and faster for a moment.', seconds: 3.5 },
  bulwark: { name: 'Bulwark', text: 'A bubble that blocks every shot.', seconds: 6 },
  nova: { name: 'Nova Blast', text: 'Hits every enemy and wipes enemy fire.', seconds: 0 },
  swarm: { name: 'Missile Swarm', text: 'Launches a swarm of homing missiles.', seconds: 1.5 },
};

export function shipDef(id: ShipId): ShipDef {
  return SHIPS.find((s) => s.id === id) ?? SHIPS[0]!;
}

// ── Weapons ──────────────────────────────────────────────────────────────────

export type WeaponId = 'blaster' | 'spread' | 'laser' | 'missile' | 'plasma';

export interface WeaponDef {
  id: WeaponId;
  name: string;
  blurb: string;
  cost: number;
  color: string;
  /** Seconds between volleys at power 1. */
  interval: number;
  damage: number;
  /** Bullet speed, world units per second. */
  speed: number;
  /** How many enemies one shot can pass through. */
  pierce: number;
  homing: boolean;
  radius: number;
}

export const WEAPONS: readonly WeaponDef[] = [
  {
    id: 'blaster',
    name: 'Twin Blaster',
    blurb: 'Parallel bolts; more barrels with power.',
    cost: 0,
    color: '#5fe8ff',
    interval: 0.13,
    damage: 10,
    speed: 70,
    pierce: 1,
    homing: false,
    radius: 0.45,
  },
  {
    id: 'spread',
    name: 'Spread Cannon',
    blurb: 'A wide fan that fills the screen.',
    cost: 1200,
    color: '#ffe14d',
    interval: 0.22,
    damage: 8,
    speed: 60,
    pierce: 1,
    homing: false,
    radius: 0.45,
  },
  {
    id: 'laser',
    name: 'Pulse Laser',
    blurb: 'Very fast beams that pierce three ships.',
    cost: 3000,
    color: '#ff4dd2',
    interval: 0.07,
    damage: 6,
    speed: 110,
    pierce: 3,
    homing: false,
    radius: 0.35,
  },
  {
    id: 'missile',
    name: 'Homing Missiles',
    blurb: 'Seek out the nearest enemy.',
    cost: 4500,
    color: '#ff8a3d',
    interval: 0.42,
    damage: 24,
    speed: 42,
    pierce: 1,
    homing: true,
    radius: 0.55,
  },
  {
    id: 'plasma',
    name: 'Plasma Orbs',
    blurb: 'Huge slow orbs that melt through lines of ships.',
    cost: 8000,
    color: '#7aff5a',
    interval: 0.5,
    damage: 32,
    speed: 38,
    pierce: 8,
    homing: false,
    radius: 1.1,
  },
];

export function weaponDef(id: WeaponId): WeaponDef {
  return WEAPONS.find((w) => w.id === id) ?? WEAPONS[0]!;
}

/** One shot of a volley: sideways offset and heading (radians, 0 = straight ahead). */
export interface Shot {
  dx: number;
  angle: number;
}

/**
 * Shots in a volley at a power level. Power has no top: past the last extra barrel, each
 * level adds damage instead (see {@link powerDamage}).
 */
export function volley(id: WeaponId, power: number): Shot[] {
  const p = Math.max(1, Math.floor(power));
  const shots: Shot[] = [];
  switch (id) {
    case 'blaster': {
      const n = Math.min(6, 1 + Math.ceil(p / 2));
      for (let i = 0; i < n; i++) shots.push({ dx: (i - (n - 1) / 2) * 0.9, angle: 0 });
      if (p >= 8) shots.push({ dx: -1.2, angle: -0.12 }, { dx: 1.2, angle: 0.12 });
      break;
    }
    case 'spread': {
      const n = Math.min(11, 3 + 2 * Math.floor((p - 1) / 2));
      const step = 0.5 / Math.max(1, n - 1) + 0.06;
      for (let i = 0; i < n; i++) shots.push({ dx: 0, angle: (i - (n - 1) / 2) * step });
      break;
    }
    case 'laser': {
      const n = Math.min(4, 1 + Math.floor((p - 1) / 3));
      for (let i = 0; i < n; i++) shots.push({ dx: (i - (n - 1) / 2) * 1.1, angle: 0 });
      break;
    }
    case 'missile': {
      const n = Math.min(8, 2 + Math.floor((p - 1) / 2));
      for (let i = 0; i < n; i++)
        shots.push({ dx: (i - (n - 1) / 2) * 0.8, angle: (i - (n - 1) / 2) * 0.35 });
      break;
    }
    case 'plasma': {
      const n = Math.min(3, 1 + Math.floor((p - 1) / 4));
      for (let i = 0; i < n; i++) shots.push({ dx: 0, angle: (i - (n - 1) / 2) * 0.22 });
      break;
    }
  }
  return shots;
}

/** Damage multiplier from power: every level counts, forever. */
export function powerDamage(power: number): number {
  return 1 + 0.12 * Math.max(0, power - 1);
}

/** Coins to raise a weapon from `level` to `level + 1`. */
export function weaponUpgradeCost(id: WeaponId, level: number): number {
  const base = 120 + weaponDef(id).cost * 0.08;
  return Math.round(base * Math.pow(1.42, level - 1));
}

// ── Upgrades ─────────────────────────────────────────────────────────────────

export type UpgradeId =
  'damage' | 'firerate' | 'armor' | 'shield' | 'engine' | 'magnet' | 'ability' | 'luck';

export const UPGRADES: readonly { id: UpgradeId; name: string; text: string; base: number }[] = [
  { id: 'damage', name: 'Damage', text: '+12% damage per level', base: 150 },
  { id: 'firerate', name: 'Fire rate', text: '+7% fire rate per level', base: 180 },
  { id: 'armor', name: 'Armor', text: '+12% hull per level', base: 150 },
  { id: 'shield', name: 'Shield', text: '+12% shield, faster recharge', base: 160 },
  { id: 'engine', name: 'Engine', text: '+4% speed per level', base: 120 },
  { id: 'magnet', name: 'Magnet', text: 'Pulls coins from further away', base: 100 },
  { id: 'ability', name: 'Ability', text: 'Shorter cooldown, stronger ability', base: 220 },
  { id: 'luck', name: 'Coin luck', text: '+10% coins per level', base: 250 },
];

export function upgradeCost(id: UpgradeId, level: number): number {
  const base = UPGRADES.find((u) => u.id === id)?.base ?? 150;
  return Math.round(base * Math.pow(1.38, level));
}

export type Upgrades = Record<UpgradeId, number>;

export const NO_UPGRADES: Upgrades = {
  damage: 0,
  firerate: 0,
  armor: 0,
  shield: 0,
  engine: 0,
  magnet: 0,
  ability: 0,
  luck: 0,
};

/** The player's numbers for one run, from ship, weapon and upgrades. */
export interface Loadout {
  ship: ShipDef;
  weapon: WeaponDef;
  weaponLevel: number;
  maxHp: number;
  maxShield: number;
  /** Shield points regained per second once it starts recharging. */
  shieldRegen: number;
  speed: number;
  damageMult: number;
  /** Seconds between volleys before power and abilities. */
  interval: number;
  magnet: number;
  cooldown: number;
  abilityPower: number;
  coinMult: number;
}

export function loadout(
  ship: ShipId,
  weapon: WeaponId,
  weaponLevel: number,
  up: Upgrades,
): Loadout {
  const s = shipDef(ship);
  const w = weaponDef(weapon);
  const maxShield = s.shield * (1 + 0.12 * up.shield);
  return {
    ship: s,
    weapon: w,
    weaponLevel: Math.max(1, weaponLevel),
    maxHp: Math.round(s.hp * (1 + 0.12 * up.armor)),
    maxShield: Math.round(maxShield),
    shieldRegen: maxShield * (0.22 + 0.02 * up.shield),
    speed: s.speed * Math.min(1.8, 1 + 0.04 * up.engine),
    damageMult: 1 + 0.12 * up.damage,
    interval: Math.max(0.035, w.interval / (1 + 0.07 * up.firerate)),
    magnet: Math.min(16, 4 + 0.9 * up.magnet),
    cooldown: s.cooldown * Math.max(0.35, Math.pow(0.94, up.ability)),
    abilityPower: 1 + 0.1 * up.ability,
    coinMult: 1 + 0.1 * up.luck,
  };
}

// ── Enemies and levels ───────────────────────────────────────────────────────

export type EnemyKind = 'drone' | 'dart' | 'gunship' | 'spinner' | 'mine' | 'carrier' | 'boss';

export interface EnemyDef {
  kind: EnemyKind;
  hp: number;
  radius: number;
  speed: number;
  coins: number;
  /** First level the enemy appears on. */
  from: number;
  /** Relative chance of being picked for a wave. */
  weight: number;
}

export const ENEMIES: Record<EnemyKind, EnemyDef> = {
  drone: { kind: 'drone', hp: 30, radius: 1.3, speed: 7, coins: 3, from: 1, weight: 5 },
  dart: { kind: 'dart', hp: 22, radius: 1.1, speed: 15, coins: 3, from: 1, weight: 3 },
  gunship: { kind: 'gunship', hp: 150, radius: 2.2, speed: 6, coins: 10, from: 2, weight: 2 },
  spinner: { kind: 'spinner', hp: 120, radius: 1.8, speed: 6, coins: 10, from: 3, weight: 2 },
  mine: { kind: 'mine', hp: 160, radius: 1.9, speed: 3.5, coins: 12, from: 4, weight: 1.5 },
  carrier: { kind: 'carrier', hp: 650, radius: 3.6, speed: 3, coins: 40, from: 5, weight: 0.8 },
  boss: { kind: 'boss', hp: 3600, radius: 6, speed: 4, coins: 250, from: 1, weight: 0 },
};

/** Enemy hit points multiply by this on level n. */
export function hpScale(level: number): number {
  const k = Math.max(0, level - 1);
  return 1 + 0.35 * k + 0.03 * k * k;
}

/** Enemy shots and rams hit this much harder on level n. */
export function damageScale(level: number): number {
  return 1 + 0.1 * Math.max(0, level - 1);
}

/** Enemy fire speeds up a little each level, up to +60 %. */
export function fireScale(level: number): number {
  return Math.min(1.6, 1 + 0.03 * Math.max(0, level - 1));
}

export function wavesFor(level: number): number {
  return 8 + Math.min(8, Math.floor(level / 2));
}

/** Coins for clearing a level. */
export function levelBonus(level: number): number {
  return 60 + 30 * level;
}

/** Field limits: the playable strip in world units. */
export const FIELD = { halfWidth: 18, minZ: -4, maxZ: 22, spawnZ: 46, despawnZ: -14 } as const;

// ── Sectors ──────────────────────────────────────────────────────────────────

/** Each level flies through a sector with its own sky and enemy colours. */
export interface Sector {
  name: string;
  /** Deep background colour. */
  sky: string;
  /** Nebula cloud colours painted into the backdrop. */
  nebula: [string, string, string];
  /** Enemy hull, dark panels, accent stripes and glowing lights. */
  enemy: { main: string; dark: string; accent: string; glow: string };
  /** Colour of enemy fire. */
  shot: string;
}

export const SECTORS: readonly Sector[] = [
  {
    name: 'Orion Gate',
    sky: '#050a1f',
    nebula: ['#1f4fff', '#7a3dff', '#00c2ff'],
    enemy: { main: '#c9ced8', dark: '#3a4150', accent: '#ff4a4a', glow: '#ff3b3b' },
    shot: '#ff5a3d',
  },
  {
    name: 'Crimson Nebula',
    sky: '#1a0510',
    nebula: ['#ff2e63', '#ff8a3d', '#8a1fff'],
    enemy: { main: '#3d3f4a', dark: '#18191f', accent: '#ffb020', glow: '#ffd23d' },
    shot: '#ffd23d',
  },
  {
    name: 'Emerald Rift',
    sky: '#03140f',
    nebula: ['#00d68f', '#00a3ff', '#b6ff3d'],
    enemy: { main: '#7a4fd6', dark: '#2a1a4d', accent: '#ff5fd2', glow: '#ff5fd2' },
    shot: '#ff5fd2',
  },
  {
    name: 'Solar Forge',
    sky: '#1a0c02',
    nebula: ['#ff7a00', '#ffd000', '#ff2e2e'],
    enemy: { main: '#2f6f8f', dark: '#11283a', accent: '#5fe8ff', glow: '#5fe8ff' },
    shot: '#3dd6ff',
  },
  {
    name: 'Void Expanse',
    sky: '#0b0318',
    nebula: ['#b03dff', '#ff3dbb', '#3d5bff'],
    enemy: { main: '#d8c27a', dark: '#4a3a14', accent: '#7aff5a', glow: '#7aff5a' },
    shot: '#9dff5a',
  },
  {
    name: 'Frost Halo',
    sky: '#04121c',
    nebula: ['#7ae8ff', '#ffffff', '#5a7aff'],
    enemy: { main: '#b33a3a', dark: '#3a1010', accent: '#ffe14d', glow: '#ffae3d' },
    shot: '#ff8a3d',
  },
];

export function sectorFor(level: number): Sector {
  return SECTORS[(Math.max(1, level) - 1) % SECTORS.length]!;
}
