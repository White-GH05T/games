import type { GameData } from '@frontier/game-data';
import { footprintSize, levelDef, type Building } from '../buildings/buildings.js';
import type { World } from '../world/world.js';

/** What territory needs to know of a building (the simulation's or a client's view). */
export type ClaimSource = Pick<Building, 'id' | 'type' | 'x' | 'z' | 'rotation' | 'level'>;

/** Land one finished building claims: tiles whose centre is within `r` of (x, z). */
export interface Claim {
  readonly building: number;
  readonly x: number;
  readonly z: number;
  readonly r: number;
}

/**
 * The claims of finished buildings, in building order. A site still going up claims
 * nothing; a building being upgraded keeps the claim of the level it has.
 */
export function claimsOf(buildings: readonly ClaimSource[], data: GameData): Claim[] {
  const claims: Claim[] = [];
  for (const b of buildings) {
    if (b.level < 1) continue;
    const def = data.buildings[b.type];
    const r = levelDef(def, b.level)?.claim;
    if (!r) continue;
    const { w, d } = footprintSize(def, b.rotation);
    claims.push({ building: b.id, x: b.x + w / 2, z: b.z + d / 2, r });
  }
  return claims;
}

/** Changes whenever the claimed land could change. */
export const claimsKey = (claims: readonly Claim[]): string =>
  claims.map((c) => `${c.x},${c.z},${c.r}`).join(';');

/** Claimed tiles (1) of a world `size` tiles across, for the given claims. */
export function territoryMask(size: number, claims: readonly Claim[]): Uint8Array {
  const mask = new Uint8Array(size * size);
  for (const { x, z, r } of claims) {
    const r2 = r * r;
    const z0 = Math.max(0, Math.floor(z - r));
    const z1 = Math.min(size - 1, Math.floor(z + r));
    const x0 = Math.max(0, Math.floor(x - r));
    const x1 = Math.min(size - 1, Math.floor(x + r));
    for (let tz = z0; tz <= z1; tz++) {
      const dz = tz + 0.5 - z;
      for (let tx = x0; tx <= x1; tx++) {
        const dx = tx + 0.5 - x;
        if (dx * dx + dz * dz <= r2) mask[tz * size + tx] = 1;
      }
    }
  }
  return mask;
}

/** The settlement's land: the claimed mask and how many tiles it holds. */
export interface Territory {
  readonly key: string;
  readonly mask: Uint8Array;
  readonly tiles: number;
}

const cache = new WeakMap<World, Territory>();

/**
 * The territory claimed by the given buildings, remembered per world until the claims
 * change. The mask is shared: do not modify it.
 */
export function territoryOf(
  world: World,
  data: GameData,
  buildings: readonly ClaimSource[],
): Territory {
  const claims = claimsOf(buildings, data);
  const key = claimsKey(claims);
  const known = cache.get(world);
  if (known?.key === key) return known;
  const mask = territoryMask(world.size, claims);
  let tiles = 0;
  for (let i = 0; i < mask.length; i++) tiles += mask[i] as number;
  const territory = { key, mask, tiles };
  cache.set(world, territory);
  return territory;
}

/**
 * Tiles on the edge of the territory: claimed tiles with an unclaimed (or off-map)
 * neighbour on one of their four sides. Used to draw the border.
 */
export function borderTiles(mask: Uint8Array, size: number): number[] {
  const border: number[] = [];
  for (let z = 0; z < size; z++) {
    for (let x = 0; x < size; x++) {
      const i = z * size + x;
      if (mask[i] !== 1) continue;
      if (
        x === 0 ||
        z === 0 ||
        x === size - 1 ||
        z === size - 1 ||
        mask[i - 1] !== 1 ||
        mask[i + 1] !== 1 ||
        mask[i - size] !== 1 ||
        mask[i + size] !== 1
      ) {
        border.push(i);
      }
    }
  }
  return border;
}
