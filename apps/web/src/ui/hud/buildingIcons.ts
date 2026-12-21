import type { BuildingCategoryId, BuildingId, ResourceId } from '@frontier/game-data';

/** A recognisable glyph for each building, shown in the build menu and above it in the world. */
export const BUILDING_ICONS: Record<BuildingId, string> = {
  camp: '🔥',
  shelter: '🛖',
  woodcutter: '🪓',
  quarry: '⛏️',
  forager: '🫐',
  fishingHut: '🎣',
  waterCollector: '💧',
  clayDigger: '🏺',
  toolWorkshop: '🔨',
  stockpileYard: '🪵',
  granary: '🌾',
  cistern: '🛢️',
  storehouse: '📦',
  field: '🌱',
  pen: '🐐',
  herbalist: '🌿',
  healer: '⚕️',
  watchfire: '🏮',
  outpost: '🚩',
  palisade: '🧱',
  gate: '🚪',
  watchtower: '🗼',
  guardhouse: '🛡️',
};

export const CATEGORY_ICONS: Record<BuildingCategoryId, string> = {
  camp: '🔥',
  housing: '🛖',
  gathering: '🪓',
  farming: '🌾',
  health: '⚕️',
  defence: '🛡️',
  territory: '🚩',
  workshop: '🔨',
  storage: '📦',
};

/** A glyph for each resource, shown beside its name in the resource bar. */
export const RESOURCE_ICONS: Record<ResourceId, string> = {
  wood: '🪵',
  stone: '🪨',
  iron: '⛓️',
  clay: '🧱',
  water: '💧',
  food: '🫐',
  grain: '🌾',
  meat: '🍖',
  vegetables: '🥕',
  fuel: '🔥',
  tools: '🛠️',
  medicine: '🌿',
  clothing: '🧥',
  steel: '⚙️',
};
