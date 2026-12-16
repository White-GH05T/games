import type { GameData } from '@frontier/game-data';
import type { RngState } from './rng.js';
import type { SimState } from './state.js';

/**
 * Version of the save format. Bump it whenever `SimState` changes shape, and add a
 * migration from the previous version to `MIGRATIONS`, so older saves keep loading.
 * Balance changes to game data alone do not need a bump.
 */
export const SAVE_VERSION = 1;

/** A complete, restorable game: the authoritative state plus every RNG stream. */
export interface SaveGame {
  readonly saveVersion: number;
  readonly gameDataVersion: number;
  /** Identifies the generated world; loading regenerates it from the seed and compares. */
  readonly world: { readonly size: string; readonly version: number; readonly hash: string };
  readonly state: SimState;
  readonly rng: Readonly<Record<string, RngState>>;
}

type Migration = (save: Record<string, unknown>) => Record<string, unknown>;

/** `MIGRATIONS[n]` upgrades a version-n save to version n + 1. */
const MIGRATIONS: Readonly<Record<number, Migration>> = {};

export class SaveError extends Error {
  override readonly name = 'SaveError';
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

/**
 * Checks a save read back from storage and brings it up to the current version. Throws a
 * `SaveError` with a player-facing message when it cannot be loaded.
 */
export function migrateSave(value: unknown, data: GameData): SaveGame {
  if (!isRecord(value) || typeof value.saveVersion !== 'number') {
    throw new SaveError('This save is damaged and cannot be loaded.');
  }
  let save = value;
  if ((save.saveVersion as number) > SAVE_VERSION) {
    throw new SaveError('This save was made by a newer version of the game. Reload the page.');
  }
  while ((save.saveVersion as number) < SAVE_VERSION) {
    const from = save.saveVersion as number;
    const migrate = MIGRATIONS[from];
    if (!migrate) throw new SaveError('This save is too old to be loaded.');
    save = { ...migrate(save), saveVersion: from + 1 };
  }
  const { state, rng, world } = save;
  if (
    !isRecord(state) ||
    !isRecord(rng) ||
    !isRecord(world) ||
    typeof state.seed !== 'string' ||
    typeof state.tick !== 'number' ||
    !isRecord(state.buildings) ||
    !Array.isArray(state.buildings.list) ||
    !isRecord(state.survivors) ||
    !Array.isArray(state.survivors.list)
  ) {
    throw new SaveError('This save is damaged and cannot be loaded.');
  }
  for (const b of state.buildings.list as { type?: unknown; farm?: { crop?: unknown } | null }[]) {
    if (typeof b.type !== 'string' || !(b.type in data.buildings)) {
      throw new SaveError('This save uses buildings this version of the game no longer has.');
    }
    if (b.farm && !(String(b.farm.crop) in data.crops)) {
      throw new SaveError('This save uses crops this version of the game no longer has.');
    }
  }
  return save as unknown as SaveGame;
}
