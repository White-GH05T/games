/** Rules for the black hole: what it can swallow and how it grows. */

export const START_RADIUS = 24;
export const ROUND_SECONDS = 120;
/** Share of an eaten object's footprint area the hole gains. */
const GROWTH = 0.055;

/** True once the hole is wide enough and close enough to pull the object in. */
export function canSwallow(holeR: number, objR: number, distance: number): boolean {
  return objR < holeR * 0.92 && distance + objR * 0.35 < holeR;
}

/** New radius after eating something with bounding radius `objR`. */
export function grow(holeR: number, objR: number): number {
  return Math.sqrt(holeR * holeR + objR * objR * GROWTH);
}

/** Movement speed in world units per second; bigger holes roam faster. */
export function speedFor(holeR: number): number {
  return 190 + holeR * 0.8;
}

/** Size level shown in the HUD: 1 at the start, +1 for each 40 % of growth. */
export function sizeLevel(holeR: number): number {
  return 1 + Math.max(0, Math.floor(Math.log(holeR / START_RADIUS) / Math.log(1.4)));
}
