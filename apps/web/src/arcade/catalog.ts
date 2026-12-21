import type { Screen } from '../state/appStore';

/** One entry in the home page's "My games" panel. */
export interface GameEntry {
  id: string;
  title: string;
  tagline: string;
  /** Short labels shown on the card, e.g. "Single player". */
  tags: string[];
  /** Screen the card's Play button opens. */
  screen: Exclude<Screen, 'game'>;
  /** Accent colour for the card's artwork. */
  accent: string;
}

export const GAMES: readonly GameEntry[] = [
  {
    id: 'frontier',
    title: 'Frontier',
    tagline: 'Lead a handful of survivors from a wilderness camp to a thriving civilization.',
    tags: ['3D strategy', 'Survival'],
    screen: 'frontierMenu',
    accent: '#e0a64b',
  },
  {
    id: 'carrom',
    title: 'Carrom',
    tagline: 'Flick the striker, pocket your coins and cover the queen before the computer does.',
    tags: ['Single player', 'vs Computer'],
    screen: 'carrom',
    accent: '#c98b4a',
  },
  {
    id: 'hole-it',
    title: 'Hole It',
    tagline:
      'Steer a hungry black hole through nine worlds, from the city and the desert to outer space.',
    tags: ['Arcade', 'Stages'],
    screen: 'holeIt',
    accent: '#9b7bf0',
  },
  {
    id: 'sticky-fight',
    title: 'Sticky Fight',
    tagline:
      'One stick fighter against an endless horde. Grab treasure, weapons and powers and see how long you last.',
    tags: ['Action', 'Endless'],
    screen: 'sticky',
    accent: '#ff6bd6',
  },
  {
    id: 'nova-strike',
    title: 'Nova Strike',
    tagline:
      'Fly a 3D starfighter through endless levels. Collect coins and upgrade ships, weapons and armour.',
    tags: ['Shooter', '3D', 'Endless'],
    screen: 'nova',
    accent: '#5fd3ff',
  },
];
