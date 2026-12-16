import type { WildlifeDef } from '../wildlife-schemas.js';

export const wildlife: WildlifeDef = {
  wolves: {
    packSize: { min: 2, max: 4 },
    denRange: 70,
    huntRadius: 40,
    chancePerHour: 0.004,
    nightFactor: 4,
    seasons: { spring: 0.6, summer: 0.4, autumn: 1.2, winter: 3 },
    walkTilesPerHour: 45,
    restHours: 30,
    giveUpHours: 4,
    attackRange: 1.5,
    attack: { harm: { min: 20, max: 45 }, days: { min: 3, max: 7 }, animals: { min: 1, max: 2 } },
  },
};
