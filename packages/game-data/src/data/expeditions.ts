import type { ExpeditionsDef } from '../expedition-schemas.js';

/**
 * Balance notes: a short trip to the meadows with two people and five days of rations is
 * nearly safe and brings back a few days of food and some herbs. The empty town is four
 * days' walk there and back plus three of searching; it is where tools, cloth and metal
 * are, and something goes wrong on about one day in eight. Winter makes every road twice
 * as dangerous. A skilled leader and a bigger party cut the danger; a party that runs
 * short of rations turns back, and one that runs out starts to starve on the road.
 */
export const expeditions: ExpeditionsDef = {
  maxParty: 5,
  maxActive: 2,
  maxSupplyDays: 20,
  carryPerMember: 25,
  seasonDanger: { spring: 1, summer: 0.9, autumn: 1.2, winter: 2 },
  skillSafety: 0.08,
  partySafety: 0.06,
  mishaps: {
    injury: { id: 'injury', weight: 4 },
    illness: { id: 'illness', weight: 2 },
    lostSupplies: { id: 'lostSupplies', weight: 2 },
    attack: { id: 'attack', weight: 1 },
    delay: { id: 'delay', weight: 2 },
  },
  illnesses: ['chill', 'fever', 'flux'],
  attackHarm: { min: 5, max: 30 },
  suppliesLost: { min: 0.25, max: 0.5 },
  delayDays: 1,
  hungerHarmPerDay: 15,
  thirstHarmPerDay: 30,
  turnBackHealth: 35,
  successMorale: 12,
  practice: 0.5,
  destinations: {
    riverMeadows: {
      id: 'riverMeadows',
      name: 'The river meadows',
      description:
        'Wet meadows a day downriver, thick with roots, berries and healing herbs. Hardly dangerous.',
      travelDays: 1,
      searchDays: 2,
      danger: 0.04,
      skill: 'foraging',
      finds: [
        { resource: 'food', chance: 0.9, perMember: { min: 3, max: 6 } },
        { resource: 'vegetables', chance: 0.5, perMember: { min: 1, max: 3 } },
        { resource: 'medicine', chance: 0.3, perMember: { min: 0, max: 1 } },
      ],
    },
    oldQuarry: {
      id: 'oldQuarry',
      name: 'The old quarry',
      description:
        'A worked-out quarry in the hills, with cut stone left lying and seams of iron. Loose rock makes it risky.',
      travelDays: 1.5,
      searchDays: 2,
      danger: 0.07,
      skill: 'mining',
      finds: [
        { resource: 'stone', chance: 0.9, perMember: { min: 4, max: 8 } },
        { resource: 'iron', chance: 0.5, perMember: { min: 1, max: 3 } },
        { resource: 'tools', chance: 0.2, perMember: { min: 0, max: 1 } },
      ],
    },
    farWoods: {
      id: 'farWoods',
      name: 'The far woods',
      description:
        'Old forest beyond the ridge, full of game. Good hunting, but wolves and bears hunt there too.',
      travelDays: 2,
      searchDays: 3,
      danger: 0.09,
      skill: 'foraging',
      finds: [
        { resource: 'meat', chance: 0.7, perMember: { min: 2, max: 5 } },
        { resource: 'fuel', chance: 0.5, perMember: { min: 1, max: 3 } },
        { resource: 'clothing', chance: 0.25, perMember: { min: 0, max: 1 } },
        { resource: 'medicine', chance: 0.25, perMember: { min: 0, max: 1 } },
      ],
    },
    emptyTown: {
      id: 'emptyTown',
      name: 'The empty town',
      description:
        'A town that emptied long ago, two days away. Tools, cloth, medicine and metal for those who search well, and danger in every cellar.',
      travelDays: 2,
      searchDays: 3,
      danger: 0.13,
      skill: 'crafting',
      finds: [
        { resource: 'tools', chance: 0.6, perMember: { min: 1, max: 2 } },
        { resource: 'clothing', chance: 0.5, perMember: { min: 1, max: 2 } },
        { resource: 'medicine', chance: 0.4, perMember: { min: 1, max: 2 } },
        { resource: 'iron', chance: 0.5, perMember: { min: 1, max: 3 } },
        { resource: 'steel', chance: 0.15, perMember: { min: 0, max: 1 } },
      ],
    },
  },
};
