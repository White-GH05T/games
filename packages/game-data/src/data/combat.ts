import type { CombatDef } from '../combat-schemas.js';

/**
 * Balance notes: a first raid of 3–5 (Normal) against 10 defenders at full health ends in
 * the band breaking after a few rounds, with a wound or two among the defenders. Left
 * unopposed, five raiders carry off 100 units of food and goods.
 */
export const combat: CombatDef = {
  raids: {
    range: 140,
    firstDay: 8,
    minSurvivors: 10,
    chancePerDay: 0.12,
    nightFactor: 2,
    restDays: 6,
    size: { min: 3, max: 5 },
    survivorsPerExtraRaider: 5,
    walkTilesPerHour: 40,
    alarmRange: 26,
    lootRange: 3,
    carry: 20,
    loot: ['meat', 'grain', 'vegetables', 'food', 'tools', 'medicine', 'clothing', 'iron', 'steel'],
    giveUpHours: 10,
    raider: {
      health: 40,
      hitChance: 0.3,
      harm: { min: 8, max: 18 },
      wallDamage: { min: 3, max: 8 },
    },
    wallDetour: 20,
    breakShare: 0.5,
  },
  fight: {
    roundMinutes: 10,
    engageRange: 3,
    rallyDistance: 4,
    minHealth: 40,
    defender: { hitChance: 0.35, damage: { min: 10, max: 22 } },
    woundedHealth: 30,
    skill: { hitPerLevel: 0.02, damagePerLevel: 0.04 },
    practiceFactor: 3,
    woundDays: { min: 2, max: 5 },
  },
  arms: [
    {
      resource: 'steel',
      name: 'Steel blades',
      perFighter: 1,
      hit: 0.15,
      damage: 1,
      breakChance: 0.005,
    },
    {
      resource: 'iron',
      name: 'Iron spears',
      perFighter: 1,
      hit: 0.1,
      damage: 0.6,
      breakChance: 0.01,
    },
    {
      resource: 'tools',
      name: 'Axes and picks',
      perFighter: 1,
      hit: 0.05,
      damage: 0.3,
      breakChance: 0.02,
    },
  ],
  assault: {
    maxParty: 12,
    engageRange: 2.5,
    wolfDen: {
      foes: 'wolves',
      count: { min: 4, max: 6 },
      health: 30,
      hitChance: 0.35,
      harm: { min: 6, max: 14 },
      spoils: { meat: 25, clothing: 4 },
    },
    banditCamp: {
      foes: 'bandits',
      count: { min: 5, max: 8 },
      health: 40,
      hitChance: 0.3,
      harm: { min: 8, max: 18 },
      spoils: { food: 60, tools: 8, iron: 6, medicine: 4, clothing: 6 },
    },
  },
};
