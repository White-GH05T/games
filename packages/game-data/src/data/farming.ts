import type { CropId } from '../ids.js';
import type { CropDef, FarmingDef } from '../farm-schemas.js';

/**
 * Balance: a 4×4 field of wheat on average soil yields about 96 grain (384 nutrition), eight
 * days' food for eight survivors. Planted at the start of spring it is ripe in about ten days
 * and can be planted again in summer; anything still in the ground at the first hard frost
 * is lost. Vegetables grow faster, yield less and can be sown into autumn.
 */
export const crops: Record<CropId, CropDef> = {
  wheat: {
    id: 'wheat',
    name: 'Wheat',
    description: 'Slow to grow but stores well. Plant in spring or summer.',
    resource: 'grain',
    growDays: 12,
    yieldPerTile: 6,
    plantHoursPerTile: 0.5,
    harvestHoursPerTile: 0.75,
    plantSeasons: ['spring', 'summer'],
    frostKillC: -3,
    colors: { young: '#6f9a3c', ripe: '#d8b24a' },
  },
  vegetables: {
    id: 'vegetables',
    name: 'Vegetables',
    description: 'Quick to grow, keeps survivors healthy, spoils sooner. Plant spring to autumn.',
    resource: 'vegetables',
    growDays: 7,
    yieldPerTile: 4,
    plantHoursPerTile: 0.6,
    harvestHoursPerTile: 0.6,
    plantSeasons: ['spring', 'summer', 'autumn'],
    frostKillC: -1,
    colors: { young: '#4f8f3a', ripe: '#cf6f2e' },
  },
};

export const farming: FarmingDef = {
  minFertility: 25,
  yieldAtMinFertility: 0.6,
  yieldAtMaxFertility: 1.4,
  ripeLossPerDay: 0.1,
};
