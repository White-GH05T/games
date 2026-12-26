/** Everything there is to fly, buy and fight in Jet Ace. No rendering or browser code here. */

export type JetId = 'kestrel' | 'stormhawk' | 'manta' | 'nightjar' | 'valkyr';

export interface JetDef {
  id: JetId;
  name: string;
  blurb: string;
  cost: number;
  /** Cruising and full-power speed, in units per second. */
  speed: number;
  boost: number;
  /** Turn rate in radians per second. */
  turn: number;
  hp: number;
  /** Extra missiles on top of what the weapon holds. */
  missiles: number;
  /** How well enemies see it: scales how often they fire missiles. */
  signature: number;
}

export const JETS: readonly JetDef[] = [
  {
    id: 'kestrel',
    name: 'Kestrel',
    blurb: 'Light single-engine fighter. Easy to fly.',
    cost: 0,
    speed: 76,
    boost: 122,
    turn: 1.02,
    hp: 100,
    missiles: 0,
    signature: 1,
  },
  {
    id: 'stormhawk',
    name: 'Stormhawk',
    blurb: 'Twin-engine carrier fighter. Tough, with extra missiles.',
    cost: 900,
    speed: 80,
    boost: 132,
    turn: 1.02,
    hp: 145,
    missiles: 2,
    signature: 1,
  },
  {
    id: 'manta',
    name: 'Manta',
    blurb: 'Delta wing with canards. Turns inside anything.',
    cost: 2600,
    speed: 84,
    boost: 136,
    turn: 1.32,
    hp: 135,
    missiles: 1,
    signature: 0.9,
  },
  {
    id: 'nightjar',
    name: 'Nightjar',
    blurb: 'Stealth fighter. Enemies rarely get a missile lock on it.',
    cost: 6500,
    speed: 88,
    boost: 148,
    turn: 1.16,
    hp: 170,
    missiles: 2,
    signature: 0.4,
  },
  {
    id: 'valkyr',
    name: 'Valkyr',
    blurb: 'Forward-swept prototype. The best at everything.',
    cost: 14000,
    speed: 94,
    boost: 166,
    turn: 1.42,
    hp: 215,
    missiles: 3,
    signature: 0.65,
  },
];

export const jetDef = (id: JetId): JetDef => JETS.find((j) => j.id === id) ?? JETS[0]!;

// ── Missiles ─────────────────────────────────────────────────────────────────

export type MissileId = 'viper' | 'hydra' | 'hornet' | 'thunder';

export interface MissileDef {
  id: MissileId;
  name: string;
  blurb: string;
  cost: number;
  damage: number;
  /** Missiles per shot. */
  salvo: number;
  capacity: number;
  /** Seconds to load one more shot. */
  reload: number;
  speed: number;
  turn: number;
  /** Everything this close to the hit is damaged. */
  blast: number;
  /** Damage multiplier against ships and buildings. */
  surface: number;
  color: string;
}

export const MISSILES: readonly MissileDef[] = [
  {
    id: 'viper',
    name: 'Viper',
    blurb: 'One fast missile that follows its target.',
    cost: 0,
    damage: 62,
    salvo: 1,
    capacity: 4,
    reload: 5,
    speed: 215,
    turn: 2.5,
    blast: 10,
    surface: 1,
    color: '#ffb25e',
  },
  {
    id: 'hydra',
    name: 'Hydra',
    blurb: 'Three missiles, each after its own target.',
    cost: 700,
    damage: 40,
    salvo: 3,
    capacity: 3,
    reload: 7,
    speed: 205,
    turn: 2.6,
    blast: 10,
    surface: 1,
    color: '#7fd0ff',
  },
  {
    id: 'hornet',
    name: 'Hornet',
    blurb: 'A swarm of eight small missiles.',
    cost: 1900,
    damage: 20,
    salvo: 8,
    capacity: 3,
    reload: 7,
    speed: 185,
    turn: 3.2,
    blast: 9,
    surface: 0.9,
    color: '#ff7ab8',
  },
  {
    id: 'thunder',
    name: 'Thunder',
    blurb: 'Heavy warhead. Sinks ships and flattens bases.',
    cost: 3200,
    damage: 170,
    salvo: 1,
    capacity: 3,
    reload: 8,
    speed: 170,
    turn: 1.9,
    blast: 45,
    surface: 2,
    color: '#ff5b4a',
  },
];

export const missileDef = (id: MissileId): MissileDef =>
  MISSILES.find((m) => m.id === id) ?? MISSILES[0]!;

export const missileUpgradeCost = (id: MissileId, level: number): number =>
  Math.round((110 + missileDef(id).cost * 0.16) * 1.32 ** (level - 1));

/** Damage of a missile at a level. */
export const missileDamage = (id: MissileId, level: number): number =>
  missileDef(id).damage * (1 + 0.16 * (level - 1));

// ── Upgrades ─────────────────────────────────────────────────────────────────

export type UpgradeId =
  'engine' | 'agility' | 'armor' | 'gun' | 'rack' | 'radar' | 'flares' | 'bounty';
export type Upgrades = Record<UpgradeId, number>;

export const UPGRADES: readonly { id: UpgradeId; name: string; text: string; base: number }[] = [
  { id: 'engine', name: 'Engine', text: '+4% speed', base: 90 },
  { id: 'agility', name: 'Agility', text: '+4% turning', base: 100 },
  { id: 'armor', name: 'Armour', text: '+12% armour', base: 90 },
  { id: 'gun', name: 'Gun', text: '+12% gun damage', base: 100 },
  {
    id: 'rack',
    name: 'Missile rack',
    text: '+1 missile every 2 levels, faster loading',
    base: 130,
  },
  { id: 'radar', name: 'Radar', text: 'Locks on faster and farther', base: 110 },
  { id: 'flares', name: 'Flares', text: 'Reload faster, +1 every 3 levels', base: 80 },
  { id: 'bounty', name: 'Bounty', text: '+8% credits', base: 150 },
];

export const NO_UPGRADES: Upgrades = {
  engine: 0,
  agility: 0,
  armor: 0,
  gun: 0,
  rack: 0,
  radar: 0,
  flares: 0,
  bounty: 0,
};

export const upgradeCost = (id: UpgradeId, level: number): number =>
  Math.round((UPGRADES.find((u) => u.id === id)?.base ?? 100) * 1.36 ** level);

/** Gains that shrink with every level, so nothing ever runs away. */
const grow = (perLevel: number, level: number, cap: number) =>
  1 + cap * (1 - Math.exp((-perLevel * level) / cap));

// ── Paint ────────────────────────────────────────────────────────────────────

export type PaintId = 'navy' | 'desert' | 'midnight' | 'arctic' | 'crimson' | 'gold';

export interface PaintDef {
  id: PaintId;
  name: string;
  cost: number;
  hull: string;
  /** Upper-side camouflage and panels. */
  shade: string;
  trim: string;
}

export const PAINTS: readonly PaintDef[] = [
  { id: 'navy', name: 'Navy grey', cost: 0, hull: '#97a3af', shade: '#5f6c7a', trim: '#f0883a' },
  { id: 'desert', name: 'Desert', cost: 250, hull: '#cbb48c', shade: '#94784f', trim: '#4a3520' },
  {
    id: 'midnight',
    name: 'Midnight',
    cost: 500,
    hull: '#39404d',
    shade: '#23272f',
    trim: '#4fa8ff',
  },
  { id: 'arctic', name: 'Arctic', cost: 800, hull: '#e4ebf2', shade: '#9db7cf', trim: '#d8423f' },
  {
    id: 'crimson',
    name: 'Crimson',
    cost: 1500,
    hull: '#a5262c',
    shade: '#5e1519',
    trim: '#f4e9d8',
  },
  { id: 'gold', name: 'Gold ace', cost: 5000, hull: '#d6a53c', shade: '#7a5716', trim: '#1d1a16' },
];

export const paintDef = (id: PaintId): PaintDef => PAINTS.find((p) => p.id === id) ?? PAINTS[0]!;

// ── Modes ────────────────────────────────────────────────────────────────────

export type Mode = 'easy' | 'normal' | 'difficult' | 'hell';

export interface ModeDef {
  id: Mode;
  label: string;
  blurb: string;
  color: string;
  enemyHp: number;
  enemyDamage: number;
  /** How many enemies may attack at the same moment; the rest keep their distance. */
  attackers: number;
  /** Aiming error of enemy guns, in radians. */
  spread: number;
  /** Chance that a flare fools a missile. */
  flare: number;
  /** Part of the armour lost by touching the sea or the ground. */
  crash: number;
  credits: number;
}

export const MODES: readonly ModeDef[] = [
  {
    id: 'easy',
    label: 'Easy',
    blurb: 'Enemies aim badly and come one at a time.',
    color: '#4ade80',
    enemyHp: 0.75,
    enemyDamage: 0.55,
    attackers: 1,
    spread: 0.05,
    flare: 1,
    crash: 0.15,
    credits: 1,
  },
  {
    id: 'normal',
    label: 'Normal',
    blurb: 'A fair fight.',
    color: '#5aa9ff',
    enemyHp: 1,
    enemyDamage: 1,
    attackers: 2,
    spread: 0.034,
    flare: 1,
    crash: 0.25,
    credits: 1.5,
  },
  {
    id: 'difficult',
    label: 'Difficult',
    blurb: 'Skilled pilots, more missiles.',
    color: '#ff9a2e',
    enemyHp: 1.35,
    enemyDamage: 1.5,
    attackers: 3,
    spread: 0.024,
    flare: 0.9,
    crash: 0.45,
    credits: 2.25,
  },
  {
    id: 'hell',
    label: 'Hell',
    blurb: 'Touch the sea and you are gone.',
    color: '#ff3b3b',
    enemyHp: 1.8,
    enemyDamage: 2.2,
    attackers: 5,
    spread: 0.017,
    flare: 0.75,
    crash: 1,
    credits: 4,
  },
];

export const modeDef = (id: Mode): ModeDef => MODES.find((m) => m.id === id) ?? MODES[0]!;

// ── Enemies ──────────────────────────────────────────────────────────────────

export type FoeKind =
  'balloon' | 'scout' | 'fighter' | 'ace' | 'boss' | 'bomber' | 'ship' | 'sam' | 'radar' | 'bunker';

export interface FoeDef {
  name: string;
  plural: string;
  hp: number;
  /** Size of the sphere that bullets hit. */
  radius: number;
  speed: number;
  turn: number;
  credits: number;
  /** Damage per gun hit. */
  gun: number;
  /** Seconds between missiles, or 0 for none. */
  missile: number;
  /** Stands or floats on the surface. */
  surface: boolean;
}

export const FOES: Record<FoeKind, FoeDef> = {
  balloon: {
    name: 'target balloon',
    plural: 'target balloons',
    hp: 12,
    radius: 9,
    speed: 0,
    turn: 0,
    credits: 10,
    gun: 0,
    missile: 0,
    surface: false,
  },
  scout: {
    name: 'scout',
    plural: 'scouts',
    hp: 45,
    radius: 7.5,
    speed: 62,
    turn: 0.62,
    credits: 22,
    gun: 3,
    missile: 0,
    surface: false,
  },
  fighter: {
    name: 'fighter',
    plural: 'fighters',
    hp: 80,
    radius: 7.5,
    speed: 74,
    turn: 0.8,
    credits: 42,
    gun: 4,
    missile: 15,
    surface: false,
  },
  ace: {
    name: 'ace',
    plural: 'aces',
    hp: 150,
    radius: 7.5,
    speed: 84,
    turn: 1.0,
    credits: 110,
    gun: 5,
    missile: 11,
    surface: false,
  },
  boss: {
    name: 'Red Baroness',
    plural: 'Red Baroness',
    hp: 620,
    radius: 8.5,
    speed: 92,
    turn: 1.12,
    credits: 500,
    gun: 6,
    missile: 8,
    surface: false,
  },
  bomber: {
    name: 'bomber',
    plural: 'bombers',
    hp: 190,
    radius: 13,
    speed: 46,
    turn: 0.3,
    credits: 65,
    gun: 3,
    missile: 0,
    surface: false,
  },
  ship: {
    name: 'warship',
    plural: 'warships',
    hp: 420,
    radius: 26,
    speed: 5,
    turn: 0.05,
    credits: 120,
    gun: 3,
    missile: 13,
    surface: true,
  },
  sam: {
    name: 'missile site',
    plural: 'missile sites',
    hp: 110,
    radius: 12,
    speed: 0,
    turn: 0,
    credits: 40,
    gun: 0,
    missile: 10,
    surface: true,
  },
  radar: {
    name: 'radar station',
    plural: 'radar stations',
    hp: 200,
    radius: 16,
    speed: 0,
    turn: 0,
    credits: 80,
    gun: 0,
    missile: 0,
    surface: true,
  },
  bunker: {
    name: 'bunker',
    plural: 'bunkers',
    hp: 360,
    radius: 16,
    speed: 0,
    turn: 0,
    credits: 90,
    gun: 0,
    missile: 0,
    surface: true,
  },
};

// ── Missions ─────────────────────────────────────────────────────────────────

export type SkyId = 'dusk' | 'day' | 'dawn' | 'storm' | 'night';
export type MapId = 'islands' | 'open' | 'fjord' | 'harbour' | 'base';
export type Point = readonly [x: number, y: number, z: number];

/** One thing to do. A mission is a list of these, done in order. */
export type Step =
  | { kind: 'takeoff' }
  /** Fly to a place. */
  | { kind: 'fly'; to: Point; text: string }
  /** Fly through rings, in order. Above `ceiling`, enemy radar sees the jet. */
  | { kind: 'rings'; points: readonly Point[]; ceiling?: number; text: string }
  /** Shoot down or destroy everything in the group. `carrier`: it is what they attack. */
  | {
      kind: 'fight';
      foes: readonly (readonly [FoeKind, number])[];
      at: Point;
      text: string;
      carrier?: boolean;
    }
  /** Come home to the carrier. */
  | { kind: 'land' };

/** What the pilot has to do, in a few words. */
export function stepText(s: Step): string {
  if (s.kind === 'takeoff') return 'Take off from the carrier';
  if (s.kind === 'land') return 'Land back on the carrier';
  return s.text;
}

export interface Mission {
  n: number;
  name: string;
  brief: string;
  sky: SkyId;
  map: MapId;
  steps: readonly Step[];
  reward: number;
}

/** Where the fjord run goes: a winding valley between two walls of rock. */
export const FJORD: readonly Point[] = [
  [0, 42, 700],
  [90, 40, 900],
  [170, 38, 1100],
  [120, 38, 1310],
  [-20, 40, 1480],
  [-130, 38, 1670],
  [-90, 40, 1890],
  [40, 44, 2080],
];

const CAMPAIGN: readonly Omit<Mission, 'n' | 'reward'>[] = [
  {
    name: 'First flight',
    brief: 'Take off, fly through the rings, pop the target balloons and land back on deck.',
    sky: 'dusk',
    map: 'open',
    steps: [
      { kind: 'takeoff' },
      {
        kind: 'rings',
        text: 'Fly through the rings',
        points: [
          [0, 75, 480],
          [70, 95, 720],
          [220, 110, 930],
          [420, 100, 1060],
          [640, 90, 1060],
        ],
      },
      {
        kind: 'fight',
        text: 'Shoot the target balloons',
        foes: [['balloon', 4]],
        at: [1050, 95, 960],
      },
      { kind: 'land' },
    ],
  },
  {
    name: 'First contact',
    brief: 'Unknown jets near the islands. Find them, then shoot down all three scouts.',
    sky: 'day',
    map: 'islands',
    steps: [
      { kind: 'takeoff' },
      { kind: 'fly', to: [300, 130, 1000], text: 'Reach the patrol area' },
      { kind: 'fight', text: 'Shoot down the scouts', foes: [['scout', 3]], at: [400, 150, 1700] },
      { kind: 'land' },
    ],
  },
  {
    name: 'Shield the carrier',
    brief: 'Bombers are heading for our carrier. Stop them before they drop their bombs.',
    sky: 'dawn',
    map: 'open',
    steps: [
      { kind: 'takeoff' },
      {
        kind: 'fight',
        text: 'Stop the bombers',
        foes: [['bomber', 3]],
        at: [-250, 150, 1750],
        carrier: true,
      },
      {
        kind: 'fight',
        text: 'Shoot down the escort',
        foes: [['fighter', 2]],
        at: [300, 170, 1300],
      },
      { kind: 'land' },
    ],
  },
  {
    name: 'Fjord run',
    brief: 'Stay low in the fjord, under their radar, then destroy the station at the end.',
    sky: 'day',
    map: 'fjord',
    steps: [
      { kind: 'takeoff' },
      { kind: 'rings', text: 'Stay low through the fjord', points: FJORD, ceiling: 105 },
      {
        kind: 'fight',
        text: 'Destroy the radar station',
        foes: [
          ['radar', 1],
          ['sam', 1],
        ],
        at: [170, 0, 2560],
      },
      { kind: 'land' },
    ],
  },
  {
    name: 'Night patrol',
    brief: 'Four fighters under cover of darkness. Watch for missiles and use your flares.',
    sky: 'night',
    map: 'islands',
    steps: [
      { kind: 'takeoff' },
      { kind: 'fly', to: [-450, 150, 900], text: 'Reach the patrol area' },
      {
        kind: 'fight',
        text: 'Shoot down the fighters',
        foes: [['fighter', 4]],
        at: [-700, 170, 1600],
      },
      { kind: 'land' },
    ],
  },
  {
    name: 'Harbour strike',
    brief: 'Three warships are anchored in the bay. Dodge their guns and sink them.',
    sky: 'dusk',
    map: 'harbour',
    steps: [
      { kind: 'takeoff' },
      { kind: 'fly', to: [-200, 110, 900], text: 'Reach the bay' },
      { kind: 'fight', text: 'Sink the warships', foes: [['ship', 3]], at: [-300, 0, 1700] },
      { kind: 'land' },
    ],
  },
  {
    name: 'Storm front',
    brief: 'Two waves of jets are using the storm as cover. Clear them both.',
    sky: 'storm',
    map: 'open',
    steps: [
      { kind: 'takeoff' },
      { kind: 'fight', text: 'First wave', foes: [['scout', 4]], at: [350, 160, 1300] },
      {
        kind: 'fight',
        text: 'Second wave',
        foes: [
          ['fighter', 3],
          ['scout', 1],
        ],
        at: [-450, 180, 1500],
      },
      { kind: 'land' },
    ],
  },
  {
    name: 'Iron nest',
    brief: 'Missile sites guard an island base. Take them out, then flatten the bunkers.',
    sky: 'dawn',
    map: 'base',
    steps: [
      { kind: 'takeoff' },
      { kind: 'fly', to: [250, 120, 850], text: 'Reach the island' },
      { kind: 'fight', text: 'Destroy the missile sites', foes: [['sam', 4]], at: [450, 0, 1700] },
      { kind: 'fight', text: 'Flatten the bunkers', foes: [['bunker', 2]], at: [450, 0, 1700] },
      { kind: 'land' },
    ],
  },
  {
    name: 'Red squadron',
    brief: 'The enemy sends their best pilots. They will go for your tail.',
    sky: 'day',
    map: 'islands',
    steps: [
      { kind: 'takeoff' },
      {
        kind: 'fight',
        text: 'Shoot down the wingmen',
        foes: [['fighter', 3]],
        at: [200, 170, 1300],
      },
      { kind: 'fight', text: 'Shoot down the aces', foes: [['ace', 2]], at: [-300, 200, 1500] },
      { kind: 'land' },
    ],
  },
  {
    name: 'The duel',
    brief: 'The Red Baroness wants to meet you. Only one of you is flying home.',
    sky: 'dusk',
    map: 'islands',
    steps: [
      { kind: 'takeoff' },
      { kind: 'fly', to: [0, 220, 1000], text: 'Meet the Red Baroness' },
      { kind: 'fight', text: 'Win the duel', foes: [['boss', 1]], at: [0, 240, 1800] },
      { kind: 'land' },
    ],
  },
];

/** Missions with a story of their own; after these they go on forever. */
export const CAMPAIGN_LENGTH = CAMPAIGN.length;

const PATROLS: readonly { name: string; map: MapId; brief: string }[] = [
  { name: 'Dogfight', map: 'islands', brief: 'Enemy jets hold the sky over the islands.' },
  { name: 'Carrier defence', map: 'open', brief: 'Bombers and escorts are after the carrier.' },
  { name: 'Deep strike', map: 'base', brief: 'Destroy the island base and everything on it.' },
  { name: 'Fjord raid', map: 'fjord', brief: 'Stay low, stay fast and hit them where they hide.' },
  { name: 'Fleet hunt', map: 'harbour', brief: 'Sink the fleet, then deal with its air cover.' },
  { name: 'Ace hunt', map: 'islands', brief: 'Aces in the area. Bring your best.' },
];
const SKIES: readonly SkyId[] = ['day', 'dusk', 'storm', 'night', 'dawn'];

function patrol(n: number): Omit<Mission, 'n' | 'reward'> {
  const i = n - CAMPAIGN_LENGTH - 1;
  const p = PATROLS[i % PATROLS.length]!;
  const round = Math.floor(i / PATROLS.length);
  /** Groups grow slowly; past six they only get tougher. */
  const more = (base: number, every = 2) => Math.min(6, base + Math.floor(round / every));
  const steps: Step[] = [{ kind: 'takeoff' }];
  const side = n % 2 ? 1 : -1;
  const sky = [side * 350, 170, 1450] as const;
  switch (p.name) {
    case 'Dogfight':
      steps.push(
        { kind: 'fight', text: 'First wave', foes: [['fighter', more(3)]], at: sky },
        {
          kind: 'fight',
          text: 'Second wave',
          foes: [
            ['fighter', more(2)],
            ['ace', more(1, 3)],
          ],
          at: [-sky[0], 190, 1500],
        },
      );
      break;
    case 'Carrier defence':
      steps.push(
        {
          kind: 'fight',
          text: 'Stop the bombers',
          foes: [['bomber', more(4)]],
          at: [side * 250, 160, 1850],
          carrier: true,
        },
        {
          kind: 'fight',
          text: 'Shoot down the escort',
          foes: [
            ['fighter', more(2)],
            ['ace', 1],
          ],
          at: sky,
        },
      );
      break;
    case 'Deep strike':
      steps.push(
        { kind: 'fly', to: [250, 120, 850], text: 'Reach the island' },
        {
          kind: 'fight',
          text: 'Destroy the base',
          foes: [
            ['sam', more(4)],
            ['bunker', more(2, 3)],
            ['radar', 1],
          ],
          at: [450, 0, 1700],
        },
        { kind: 'fight', text: 'Air cover incoming', foes: [['fighter', more(2)]], at: sky },
      );
      break;
    case 'Fjord raid':
      steps.push(
        { kind: 'rings', text: 'Stay low through the fjord', points: FJORD, ceiling: 105 },
        {
          kind: 'fight',
          text: 'Destroy the station',
          foes: [
            ['radar', 1],
            ['sam', more(2)],
          ],
          at: [170, 0, 2560],
        },
      );
      break;
    case 'Fleet hunt':
      steps.push(
        {
          kind: 'fight',
          text: 'Sink the fleet',
          foes: [['ship', Math.min(5, more(3))]],
          at: [-300, 0, 1700],
        },
        {
          kind: 'fight',
          text: 'Shoot down the air cover',
          foes: [
            ['fighter', more(2)],
            ['ace', more(1, 3)],
          ],
          at: sky,
        },
      );
      break;
    default:
      steps.push(
        { kind: 'fight', text: 'Shoot down the aces', foes: [['ace', more(2)]], at: sky },
        { kind: 'fight', text: 'Win the duel', foes: [['boss', 1]], at: [0, 220, 1600] },
      );
  }
  steps.push({ kind: 'land' });
  return { name: p.name, brief: p.brief, map: p.map, sky: SKIES[i % SKIES.length]!, steps };
}

export function mission(n: number): Mission {
  const k = Math.max(1, Math.floor(n));
  const m = CAMPAIGN[k - 1] ?? patrol(k);
  return { ...m, n: k, reward: 110 + 35 * k };
}

/** How much tougher the enemies of a mission are. */
export const missionHp = (n: number): number => 1 + 0.05 * (n - 1);
export const missionDamage = (n: number): number => 1 + 0.03 * (n - 1);
export const missionCredits = (n: number): number => 1 + 0.06 * (n - 1);

// ── Loadout ──────────────────────────────────────────────────────────────────

/** What a flight starts with, once the jet and every upgrade are added up. */
export interface Loadout {
  jet: JetDef;
  speed: number;
  boost: number;
  turn: number;
  maxHp: number;
  gun: number;
  missile: MissileDef;
  missileDamage: number;
  missileCap: number;
  missileReload: number;
  lockTime: number;
  lockRange: number;
  flareCap: number;
  flareReload: number;
  bounty: number;
}

export function loadout(
  jet: JetId,
  missile: MissileId,
  missileLevel: number,
  up: Upgrades,
): Loadout {
  const j = jetDef(jet);
  const m = missileDef(missile);
  const engine = grow(0.04, up.engine, 0.45);
  return {
    jet: j,
    speed: j.speed * (1 + (engine - 1) * 0.5),
    boost: j.boost * engine,
    turn: j.turn * grow(0.04, up.agility, 0.4),
    maxHp: Math.round(j.hp * (1 + 0.12 * up.armor)),
    gun: 6 * (1 + 0.12 * up.gun),
    missile: m,
    missileDamage: missileDamage(m.id, missileLevel),
    missileCap: m.capacity + j.missiles + Math.floor(up.rack / 2),
    missileReload: m.reload / grow(0.05, up.rack, 1),
    lockTime: 1.05 / grow(0.09, up.radar, 1.6),
    lockRange: 640 * grow(0.05, up.radar, 0.6),
    flareCap: 3 + Math.floor(up.flares / 3),
    flareReload: 11 / grow(0.08, up.flares, 1.5),
    bounty: 1 + 0.08 * up.bounty,
  };
}
