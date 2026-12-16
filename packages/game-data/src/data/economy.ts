import type { EconomyDef } from '../economy-schemas.js';

/**
 * Settlement upkeep. With 8 survivors on Normal the camp eats 48 nutrition (16 forage) and
 * drinks 16 water a day. Heating depends on the temperature: nothing on a summer night, a
 * few units on a spring or autumn night, 20–30 on a winter night and more in a cold snap.
 */
export const economy: EconomyDef = {
  needs: {
    nutritionPerSurvivorPerDay: 6,
    waterPerSurvivorPerDay: 2,
    mealHours: [7, 12, 19],
  },
  heating: { fuels: ['fuel', 'wood'], comfortC: 10, fuelPerDegreeHour: 0.07, exposureC: -10 },
};
