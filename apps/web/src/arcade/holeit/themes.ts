import type { IconName } from '../../ui/components/icons';
import type { ObjectKind } from './kinds';

/**
 * Hole It worlds: every stage takes the hole somewhere new, each with its own look, things to
 * eat and a mission on top of the devour target.
 */

export type ThemeId =
  'city' | 'forest' | 'sea' | 'desert' | 'fruit' | 'farm' | 'snow' | 'candy' | 'space';

export interface Mission {
  /** What counts towards the mission. */
  kinds: ObjectKind[];
  /** Plural noun for the HUD, e.g. "cars". */
  label: string;
  icon: IconName;
  /** Share of those things in the world that must be eaten… */
  share: number;
  /** …but never more than this many. */
  max: number;
}

export interface Theme {
  id: ThemeId;
  name: string;
  icon: IconName;
  blurb: string;
  /** Sky and fog colour. */
  sky: string;
  /** Ground colour beyond the edge of the map. */
  outer: string;
  /** One mission per lap of the worlds; later laps pick the next one. */
  missions: Mission[];
}

export const THEMES: readonly Theme[] = [
  {
    id: 'city',
    name: 'City',
    icon: 'city',
    blurb: 'Busy streets, parks and glass towers.',
    sky: '#bfe0ff',
    outer: '#79b35f',
    missions: [
      { kinds: ['car', 'van', 'bus'], label: 'cars', icon: 'car', share: 0.45, max: 25 },
      { kinds: ['house'], label: 'houses', icon: 'house', share: 0.6, max: 15 },
      { kinds: ['office', 'tower'], label: 'skyscrapers', icon: 'building', share: 0.5, max: 8 },
    ],
  },
  {
    id: 'forest',
    name: 'Forest',
    icon: 'trees',
    blurb: 'Mushrooms, wild animals, campsites and giant pines.',
    sky: '#cfe9d8',
    outer: '#3f7d3a',
    missions: [
      { kinds: ['mushroom'], label: 'mushrooms', icon: 'sprout', share: 0.5, max: 40 },
      {
        kinds: ['rabbit', 'fox', 'deer', 'bear'],
        label: 'animals',
        icon: 'paw',
        share: 0.6,
        max: 25,
      },
      { kinds: ['pine', 'tree', 'bigpine'], label: 'trees', icon: 'treePine', share: 0.6, max: 40 },
    ],
  },
  {
    id: 'sea',
    name: 'Sea',
    icon: 'waves',
    blurb: 'Sandy islands, coral reefs, boats and whales.',
    sky: '#aee6ff',
    outer: '#1f6fb0',
    missions: [
      { kinds: ['fish'], label: 'fish', icon: 'fish', share: 0.5, max: 40 },
      { kinds: ['boat', 'yacht', 'ship'], label: 'boats', icon: 'sailboat', share: 0.5, max: 12 },
      {
        kinds: ['shell', 'starfish', 'crab'],
        label: 'beach finds',
        icon: 'shell',
        share: 0.65,
        max: 50,
      },
    ],
  },
  {
    id: 'desert',
    name: 'Desert',
    icon: 'sun',
    blurb: 'Dunes, cacti, camel caravans, an oasis and the great pyramids.',
    sky: '#ffe2b0',
    outer: '#e3b36a',
    missions: [
      { kinds: ['cactus'], label: 'cacti', icon: 'shrub', share: 0.5, max: 30 },
      {
        kinds: ['scorpion', 'lizard', 'camel'],
        label: 'desert creatures',
        icon: 'bug',
        share: 0.5,
        max: 30,
      },
      {
        kinds: ['pyramid', 'sphinx', 'obelisk'],
        label: 'ancient wonders',
        icon: 'pyramid',
        share: 0.5,
        max: 10,
      },
    ],
  },
  {
    id: 'fruit',
    name: 'Fruit Picnic',
    icon: 'cherry',
    blurb: 'A giant picnic: berries, citrus, melons and baskets.',
    sky: '#fff0c8',
    outer: '#b07a46',
    missions: [
      { kinds: ['strawberry', 'cherry'], label: 'berries', icon: 'cherry', share: 0.55, max: 60 },
      {
        kinds: ['apple', 'orange', 'pear', 'lemon'],
        label: 'fruits',
        icon: 'apple',
        share: 0.55,
        max: 40,
      },
      { kinds: ['watermelon', 'melon'], label: 'melons', icon: 'citrus', share: 0.6, max: 10 },
    ],
  },
  {
    id: 'farm',
    name: 'Farm',
    icon: 'tractor',
    blurb: 'Corn fields, animals, tractors and windmills.',
    sky: '#d8ecff',
    outer: '#8cc063',
    missions: [
      {
        kinds: ['chicken', 'pig', 'sheep', 'cow'],
        label: 'animals',
        icon: 'paw',
        share: 0.5,
        max: 25,
      },
      { kinds: ['corn', 'pumpkin'], label: 'crops', icon: 'wheat', share: 0.55, max: 60 },
      {
        kinds: ['barn', 'silo', 'windmill'],
        label: 'farm buildings',
        icon: 'warehouse',
        share: 0.5,
        max: 6,
      },
    ],
  },
  {
    id: 'snow',
    name: 'Snowland',
    icon: 'snowflake',
    blurb: 'Snowmen, penguins, igloos, reindeer and icebergs on a frozen lake.',
    sky: '#e6f2ff',
    outer: '#f4f8fc',
    missions: [
      { kinds: ['snowman'], label: 'snowmen', icon: 'snowflake', share: 0.6, max: 20 },
      { kinds: ['penguin'], label: 'penguins', icon: 'bird', share: 0.5, max: 30 },
      {
        kinds: ['igloo', 'chalet'],
        label: 'igloos and chalets',
        icon: 'mountainSnow',
        share: 0.5,
        max: 10,
      },
    ],
  },
  {
    id: 'candy',
    name: 'Candy Land',
    icon: 'candy',
    blurb: 'Lollipops, gummy bears, cakes and a candy castle.',
    sky: '#ffe3f3',
    outer: '#ffb3d9',
    missions: [
      {
        kinds: ['lollipop', 'candycane'],
        label: 'lollipops',
        icon: 'lollipop',
        share: 0.55,
        max: 40,
      },
      { kinds: ['gummy'], label: 'gummy bears', icon: 'candy', share: 0.5, max: 25 },
      { kinds: ['cupcake', 'donut', 'cake'], label: 'cakes', icon: 'cake', share: 0.55, max: 25 },
    ],
  },
  {
    id: 'space',
    name: 'Space',
    icon: 'rocket',
    blurb: 'A moon base with aliens, rovers, UFOs and a rocket on the launch pad.',
    sky: '#0c1030',
    outer: '#6b707c',
    missions: [
      { kinds: ['alien'], label: 'aliens', icon: 'ghost', share: 0.5, max: 30 },
      {
        kinds: ['ufo', 'satellite'],
        label: 'UFOs and satellites',
        icon: 'satellite',
        share: 0.5,
        max: 15,
      },
      {
        kinds: ['rocket', 'station', 'dome'],
        label: 'rockets and bases',
        icon: 'rocket',
        share: 0.5,
        max: 8,
      },
    ],
  },
];

/** World for stage n: the themes take turns, then start again with harder goals. */
export function themeForStage(n: number): Theme {
  const k = Math.max(1, Math.floor(n));
  return THEMES[(k - 1) % THEMES.length]!;
}

/** Mission for stage n: each lap through the worlds brings a new one. */
export function missionForStage(n: number): Mission {
  const k = Math.max(1, Math.floor(n));
  const theme = themeForStage(k);
  const lap = Math.floor((k - 1) / THEMES.length);
  return theme.missions[lap % theme.missions.length]!;
}

export function themeById(id: ThemeId): Theme {
  return THEMES.find((t) => t.id === id) ?? THEMES[0]!;
}
