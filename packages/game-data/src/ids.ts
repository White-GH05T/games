/**
 * Canonical definition IDs. Declared as const tuples so that every reference to an ID is
 * type-checked and every definition table is checked for completeness at compile time.
 */
export const RESOURCE_IDS = [
  'wood',
  'stone',
  'iron',
  'clay',
  'water',
  'food',
  'grain',
  'meat',
  'vegetables',
  'fuel',
  'tools',
  'medicine',
  'clothing',
  'steel',
] as const;
export type ResourceId = (typeof RESOURCE_IDS)[number];

export const DIFFICULTY_IDS = ['easy', 'normal', 'hard'] as const;
export type DifficultyId = (typeof DIFFICULTY_IDS)[number];

export const SEASON_IDS = ['spring', 'summer', 'autumn', 'winter'] as const;
export type SeasonId = (typeof SEASON_IDS)[number];

export const AGE_IDS = ['primitive', 'agricultural', 'industrial', 'advanced'] as const;
export type AgeId = (typeof AGE_IDS)[number];
