import type { EconomyDef } from '../economy-schemas.js';

/**
 * Settlement upkeep. With 8 survivors on Normal the camp eats 48 nutrition (16 forage) and
 * drinks 16 water a day, and burns roughly 5–13 fuel a night depending on the season.
 */
export const economy: EconomyDef = {
  campStorage: { stockpile: 400, granary: 300, warehouse: 100, cistern: 150 },
  needs: {
    nutritionPerSurvivorPerDay: 6,
    waterPerSurvivorPerDay: 2,
    mealHours: [7, 12, 19],
  },
  heating: { fuels: ['fuel', 'wood'] },
};
