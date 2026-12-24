/** What Madness is made of: levels, the powers a player can win and the tasks that win them. */

export type MadLevel = 'easy' | 'normal' | 'difficult' | 'hell';
export const MAD_LEVELS: readonly MadLevel[] = ['easy', 'normal', 'difficult', 'hell'];

export const MAD_LEVEL_INFO: Record<
  MadLevel,
  {
    label: string;
    blurb: string;
    color: string;
    /** Coins with a task on them at any time. */
    tasks: number;
    /** How many rounds things put on the board stay there. */
    rounds: number;
    /** A surprise hits the board every so many rounds; 0 is never. */
    surprise: number;
    /** How well the computer aims, 0 to 1. */
    skill: number;
    /** Trophies for beating one computer player. */
    prize: number;
  }
> = {
  easy: {
    label: 'Easy',
    blurb: 'Two task coins at a time and computers that miss a lot.',
    color: '#5ee38f',
    tasks: 2,
    rounds: 1,
    surprise: 0,
    skill: 0.3,
    prize: 1,
  },
  normal: {
    label: 'Normal',
    blurb: 'Three task coins at a time.',
    color: '#5cc8ff',
    tasks: 3,
    rounds: 1,
    surprise: 0,
    skill: 0.55,
    prize: 2,
  },
  difficult: {
    label: 'Difficult',
    blurb: 'Four task coins, obstacles stay longer, and a surprise every second round.',
    color: '#ffb02e',
    tasks: 4,
    rounds: 2,
    surprise: 2,
    skill: 0.78,
    prize: 3,
  },
  hell: {
    label: 'Hell',
    blurb: 'Five task coins, sharp computers and a new surprise every single round.',
    color: '#ff5a5a',
    tasks: 5,
    rounds: 2,
    surprise: 1,
    skill: 0.94,
    prize: 5,
  },
};

export type Rarity = 'common' | 'rare' | 'epic' | 'legendary';

export const RARITY_INFO: Record<Rarity, { label: string; color: string }> = {
  common: { label: 'Common', color: '#b9c6d8' },
  rare: { label: 'Rare', color: '#5cc8ff' },
  epic: { label: 'Epic', color: '#c58bff' },
  legendary: { label: 'Legendary', color: '#ffc53d' },
};

export type PowerId =
  | 'life'
  | 'giant'
  | 'magnet'
  | 'aim'
  | 'lucky'
  | 'comeback'
  | 'stones'
  | 'lid'
  | 'ghost'
  | 'trap'
  | 'mirror'
  | 'tiny'
  | 'wind'
  | 'ice'
  | 'dark';

export interface PowerInfo {
  name: string;
  rarity: Rarity;
  /** What the card says. */
  text: string;
  /** Who feels it: the player who picked it, the next player, or everyone. */
  on: 'self' | 'next' | 'board';
}

export const POWERS: Record<PowerId, PowerInfo> = {
  life: {
    name: 'Extra Life',
    rarity: 'rare',
    text: 'Miss or foul once and you still shoot again.',
    on: 'self',
  },
  giant: {
    name: 'Giant Striker',
    rarity: 'common',
    text: 'A bigger, heavier striker for your next 3 shots.',
    on: 'self',
  },
  magnet: {
    name: 'Coin Magnet',
    rarity: 'epic',
    text: 'Pockets pull your coins in on your next 2 shots.',
    on: 'self',
  },
  aim: {
    name: 'Long Aim',
    rarity: 'common',
    text: 'See where your next 4 shots will go.',
    on: 'self',
  },
  lucky: {
    name: 'Lucky Drop',
    rarity: 'legendary',
    text: 'Your coin nearest a pocket drops in by itself.',
    on: 'self',
  },
  comeback: {
    name: 'Comeback',
    rarity: 'legendary',
    text: 'The leading player gets a pocketed coin back on the board.',
    on: 'board',
  },
  stones: {
    name: 'Stones',
    rarity: 'common',
    text: 'Three heavy stones land on the board and block shots.',
    on: 'board',
  },
  lid: {
    name: 'Blocked Corner',
    rarity: 'rare',
    text: 'Cover a corner. Coins that fall in go back to the centre.',
    on: 'board',
  },
  ghost: {
    name: 'Ghost Coins',
    rarity: 'rare',
    text: 'Strikers pass straight through two of the next player’s coins.',
    on: 'next',
  },
  trap: {
    name: 'Trapdoor',
    rarity: 'legendary',
    text: 'An extra pocket opens in the middle of the board.',
    on: 'board',
  },
  mirror: {
    name: 'Mirror Aim',
    rarity: 'epic',
    text: 'The next player’s aim is flipped left and right.',
    on: 'next',
  },
  tiny: {
    name: 'Tiny Striker',
    rarity: 'common',
    text: 'The next player shoots with a small, light striker.',
    on: 'next',
  },
  wind: {
    name: 'Strong Wind',
    rarity: 'common',
    text: 'Wind pushes everything sideways in the next player’s turn.',
    on: 'next',
  },
  ice: {
    name: 'Ice',
    rarity: 'rare',
    text: 'The board is slippery in the next player’s turn.',
    on: 'next',
  },
  dark: {
    name: 'Blackout',
    rarity: 'epic',
    text: 'All coins look the same to the next player.',
    on: 'next',
  },
};

export const POWER_IDS = Object.keys(POWERS) as PowerId[];

/** Powers that can hit the board by themselves on the harder levels. */
export const SURPRISES: readonly PowerId[] = ['stones', 'lid', 'trap', 'wind', 'ice', 'ghost'];

export type TaskKind = 'pot' | 'bank' | 'corner' | 'combo';

export const TASKS: Record<TaskKind, { name: string; text: string; hard: boolean }> = {
  pot: { name: 'Pocket it', text: 'Pocket the marked coin.', hard: false },
  bank: {
    name: 'Off a wall',
    text: 'Bounce the striker off a wall first, then pocket the marked coin.',
    hard: true,
  },
  corner: {
    name: 'Flagged corner',
    text: 'Pocket the marked coin in the corner with the flag.',
    hard: true,
  },
  combo: {
    name: 'Two in one',
    text: 'Pocket the marked coin and another coin in one shot.',
    hard: true,
  },
};
