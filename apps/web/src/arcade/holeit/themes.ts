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
  emoji: string;
  /** Share of those things in the world that must be eaten… */
  share: number;
  /** …but never more than this many. */
  max: number;
}

export interface Theme {
  id: ThemeId;
  name: string;
  emoji: string;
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
    emoji: '🏙️',
    blurb: 'Busy streets, parks and glass towers.',
    sky: '#bfe0ff',
    outer: '#79b35f',
    missions: [
      { kinds: ['car', 'van', 'bus'], label: 'cars', emoji: '🚗', share: 0.45, max: 25 },
      { kinds: ['house'], label: 'houses', emoji: '🏠', share: 0.6, max: 15 },
      { kinds: ['office', 'tower'], label: 'skyscrapers', emoji: '🏢', share: 0.5, max: 8 },
    ],
  },
  {
    id: 'forest',
    name: 'Forest',
    emoji: '🌲',
    blurb: 'Mushrooms, wild animals, campsites and giant pines.',
    sky: '#cfe9d8',
    outer: '#3f7d3a',
    missions: [
      { kinds: ['mushroom'], label: 'mushrooms', emoji: '🍄', share: 0.5, max: 40 },
      {
        kinds: ['rabbit', 'fox', 'deer', 'bear'],
        label: 'animals',
        emoji: '🦌',
        share: 0.6,
        max: 25,
      },
      { kinds: ['pine', 'tree', 'bigpine'], label: 'trees', emoji: '🌲', share: 0.6, max: 40 },
    ],
  },
  {
    id: 'sea',
    name: 'Sea',
    emoji: '🌊',
    blurb: 'Sandy islands, coral reefs, boats and whales.',
    sky: '#aee6ff',
    outer: '#1f6fb0',
    missions: [
      { kinds: ['fish'], label: 'fish', emoji: '🐟', share: 0.5, max: 40 },
      { kinds: ['boat', 'yacht', 'ship'], label: 'boats', emoji: '⛵', share: 0.5, max: 12 },
      {
        kinds: ['shell', 'starfish', 'crab'],
        label: 'beach finds',
        emoji: '🐚',
        share: 0.65,
        max: 50,
      },
    ],
  },
  {
    id: 'desert',
    name: 'Desert',
    emoji: '🏜️',
    blurb: 'Dunes, cacti, camel caravans, an oasis and the great pyramids.',
    sky: '#ffe2b0',
    outer: '#e3b36a',
    missions: [
      { kinds: ['cactus'], label: 'cacti', emoji: '🌵', share: 0.5, max: 30 },
      {
        kinds: ['scorpion', 'lizard', 'camel'],
        label: 'desert creatures',
        emoji: '🦂',
        share: 0.5,
        max: 30,
      },
      {
        kinds: ['pyramid', 'sphinx', 'obelisk'],
        label: 'ancient wonders',
        emoji: '🔺',
        share: 0.5,
        max: 10,
      },
    ],
  },
  {
    id: 'fruit',
    name: 'Fruit Picnic',
    emoji: '🍓',
    blurb: 'A giant picnic: berries, citrus, melons and baskets.',
    sky: '#fff0c8',
    outer: '#b07a46',
    missions: [
      { kinds: ['strawberry', 'cherry'], label: 'berries', emoji: '🍓', share: 0.55, max: 60 },
      {
        kinds: ['apple', 'orange', 'pear', 'lemon'],
        label: 'fruits',
        emoji: '🍎',
        share: 0.55,
        max: 40,
      },
      { kinds: ['watermelon', 'melon'], label: 'melons', emoji: '🍉', share: 0.6, max: 10 },
    ],
  },
  {
    id: 'farm',
    name: 'Farm',
    emoji: '🐄',
    blurb: 'Corn fields, animals, tractors and windmills.',
    sky: '#d8ecff',
    outer: '#8cc063',
    missions: [
      {
        kinds: ['chicken', 'pig', 'sheep', 'cow'],
        label: 'animals',
        emoji: '🐷',
        share: 0.5,
        max: 25,
      },
      { kinds: ['corn', 'pumpkin'], label: 'crops', emoji: '🌽', share: 0.55, max: 60 },
      {
        kinds: ['barn', 'silo', 'windmill'],
        label: 'farm buildings',
        emoji: '🏚️',
        share: 0.5,
        max: 6,
      },
    ],
  },
  {
    id: 'snow',
    name: 'Snowland',
    emoji: '❄️',
    blurb: 'Snowmen, penguins, igloos, reindeer and icebergs on a frozen lake.',
    sky: '#e6f2ff',
    outer: '#f4f8fc',
    missions: [
      { kinds: ['snowman'], label: 'snowmen', emoji: '⛄', share: 0.6, max: 20 },
      { kinds: ['penguin'], label: 'penguins', emoji: '🐧', share: 0.5, max: 30 },
      { kinds: ['igloo', 'chalet'], label: 'igloos and chalets', emoji: '🏔️', share: 0.5, max: 10 },
    ],
  },
  {
    id: 'candy',
    name: 'Candy Land',
    emoji: '🍭',
    blurb: 'Lollipops, gummy bears, cakes and a candy castle.',
    sky: '#ffe3f3',
    outer: '#ffb3d9',
    missions: [
      { kinds: ['lollipop', 'candycane'], label: 'lollipops', emoji: '🍭', share: 0.55, max: 40 },
      { kinds: ['gummy'], label: 'gummy bears', emoji: '🐻', share: 0.5, max: 25 },
      { kinds: ['cupcake', 'donut', 'cake'], label: 'cakes', emoji: '🧁', share: 0.55, max: 25 },
    ],
  },
  {
    id: 'space',
    name: 'Space',
    emoji: '🚀',
    blurb: 'A moon base with aliens, rovers, UFOs and a rocket on the launch pad.',
    sky: '#0c1030',
    outer: '#6b707c',
    missions: [
      { kinds: ['alien'], label: 'aliens', emoji: '👽', share: 0.5, max: 30 },
      {
        kinds: ['ufo', 'satellite'],
        label: 'UFOs and satellites',
        emoji: '🛸',
        share: 0.5,
        max: 15,
      },
      {
        kinds: ['rocket', 'station', 'dome'],
        label: 'rockets and bases',
        emoji: '🚀',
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
