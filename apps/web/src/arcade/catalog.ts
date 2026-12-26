import { onlineAvailable } from '../online/roomStore';
import type { Screen } from '../state/appStore';

const ONLINE = onlineAvailable ? ['Online'] : [];

/** One entry in the home page's "My games" panel. */
export interface GameEntry {
  id: string;
  title: string;
  tagline: string;
  /** Short labels shown on the card, e.g. "Single player". */
  tags: string[];
  /** Screen the card's Play button opens. */
  screen: Exclude<Screen, 'game'>;
  /** The game's own colour: its Play button, glow and highlights. */
  accent: string;
  /** Two-stop gradient behind the game's logo and banner, light to deep. */
  gradient: [string, string];
  /** Second colour used in the logo's details. */
  detail: string;
}

export const GAMES: readonly GameEntry[] = [
  {
    id: 'frontier',
    title: 'Frontier',
    tagline: 'Lead a handful of survivors from a wilderness camp to a thriving civilization.',
    tags: ['3D strategy', 'Survival'],
    screen: 'frontierMenu',
    accent: '#34d399',
    gradient: ['#1f8a5b', '#062a1d'],
    detail: '#fbbf24',
  },
  {
    id: 'carrom',
    title: 'Carrom',
    tagline:
      'Flick the striker, pocket your coins and cover the queen. Or go wild in Madness: 2 to 8 players, new boards, powers.',
    tags: ['vs Computer', '2 to 8 players', ...ONLINE],
    screen: 'carrom',
    accent: '#ff6b57',
    gradient: ['#c2412d', '#3b0d0a'],
    detail: '#f5d9a8',
  },
  {
    id: 'hole-it',
    title: 'Hole It',
    tagline:
      'Steer a hungry black hole through nine worlds, from the city and the desert to outer space.',
    tags: ['Arcade', 'Stages'],
    screen: 'holeIt',
    accent: '#a78bfa',
    gradient: ['#6d3fe0', '#150832'],
    detail: '#fb923c',
  },
  {
    id: 'sticky-fight',
    title: 'Sticky Fight',
    tagline:
      'One stick fighter against an endless horde. Grab treasure, weapons and powers and see how long you last.',
    tags: ['Action', 'Endless'],
    screen: 'sticky',
    accent: '#ff4fa3',
    gradient: ['#e0287c', '#3a0828'],
    detail: '#fde047',
  },
  {
    id: 'nova-strike',
    title: 'Nova Strike',
    tagline:
      'Fly a 3D starfighter through endless levels. Collect coins and upgrade ships, weapons and armour.',
    tags: ['Shooter', '3D', 'Endless'],
    screen: 'nova',
    accent: '#22d3ee',
    gradient: ['#1d6fe0', '#06123a'],
    detail: '#e0f2fe',
  },
  {
    id: 'chess-3d',
    title: 'Chess 3D',
    tagline:
      'Classic chess on a carved 3D board, against the computer or a friend. Or go wild in Madness: secret coins, bribes and broken squares.',
    tags: ['Strategy', '3D', '2 players', ...ONLINE],
    screen: 'chess',
    accent: '#e8b84a',
    gradient: ['#6b3fa0', '#1a0f2e'],
    detail: '#f6e7c1',
  },
  {
    id: 'pinball',
    title: 'Thunder Pinball',
    tagline:
      'Ride the storm on a 3D pinball table. Light the eye, start multiball and beat a friend here or online.',
    tags: ['Arcade', '3D', '2 players', ...ONLINE],
    screen: 'pinball',
    accent: '#c8f43c',
    gradient: ['#2f4fb5', '#0a1030'],
    detail: '#6fd3ff',
  },
  {
    id: 'jet-ace',
    title: 'Jet Ace',
    tagline:
      'Take off from the carrier, win the dogfight and land back on deck. Ten missions, endless patrols and a hangar full of jets.',
    tags: ['Flight', '3D', 'Missions'],
    screen: 'jet',
    accent: '#ff9130',
    gradient: ['#f0662a', '#101a3c'],
    detail: '#ffe0b8',
  },
];
