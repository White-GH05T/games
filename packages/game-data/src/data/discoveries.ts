import type { PoiKindId } from '../ids.js';
import type { SiteDef } from '../discovery-schemas.js';

/**
 * Balance notes: one person searches a ruin in about two working days, three people in
 * under one. Most ruins hold something worth the walk; about one in eight holds nothing,
 * and one in ten a stranger or two who join. Loose masonry hurts a searcher about once in
 * every five ruins searched by one person.
 */
export const sites: Partial<Record<PoiKindId, SiteDef>> = {
  ruins: {
    kind: 'ruins',
    searchHours: 20,
    skill: 'crafting',
    injuryChancePerHour: 0.01,
    findings: [
      {
        type: 'goods',
        id: 'salvage',
        name: 'Salvage',
        description: 'Sound timber and dressed stone from the fallen houses.',
        weight: 5,
        goods: [
          { resource: 'wood', amount: { min: 15, max: 30 } },
          { resource: 'stone', amount: { min: 10, max: 20 } },
        ],
      },
      {
        type: 'goods',
        id: 'toolChest',
        name: "A toolmaker's chest",
        description: 'Tools wrapped in oiled cloth, and bar iron beneath them.',
        weight: 3,
        goods: [
          { resource: 'tools', amount: { min: 3, max: 6 } },
          { resource: 'iron', amount: { min: 2, max: 5 } },
        ],
      },
      {
        type: 'goods',
        id: 'seedStore',
        name: 'A sealed seed store',
        description: 'Jars of seed grain and dried vegetables, still dry after all these years.',
        weight: 3,
        goods: [
          { resource: 'grain', amount: { min: 15, max: 30 } },
          { resource: 'vegetables', amount: { min: 5, max: 12 } },
        ],
      },
      {
        type: 'goods',
        id: 'apothecary',
        name: "An apothecary's cupboard",
        description: 'Remedies in stoppered bottles, and bolts of clean linen.',
        weight: 2,
        goods: [
          { resource: 'medicine', amount: { min: 4, max: 8 } },
          { resource: 'clothing', amount: { min: 2, max: 5 } },
        ],
      },
      {
        type: 'survivors',
        id: 'strangers',
        name: 'People hiding in the ruins',
        description: 'Wary at first, they agree to come back to the settlement.',
        weight: 2,
        count: { min: 1, max: 2 },
      },
      {
        type: 'map',
        id: 'oldMap',
        name: 'An old map',
        description: 'Scratched on hide, it marks places out in the wild.',
        weight: 2,
        sites: 2,
        radius: 6,
      },
      {
        type: 'nothing',
        id: 'nothing',
        name: 'Nothing',
        description: 'Picked clean long ago.',
        weight: 2,
      },
    ],
  },
};
