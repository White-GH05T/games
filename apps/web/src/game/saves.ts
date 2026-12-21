import type { DifficultyId, WorldSizeId } from '@frontier/game-data';
import { gameData } from '@frontier/game-data';
import { calendarAt, type SaveGame } from '@frontier/simulation';

/**
 * Saved games, kept in the browser's local storage: one slot per game (each game keeps
 * saving over its own slot) plus an index of summaries for the load screen. Saves stay on
 * this device and browser; cloud saves arrive with accounts.
 */

export interface SaveSummary {
  readonly id: string;
  readonly seed: string;
  readonly difficulty: DifficultyId;
  readonly worldSize: WorldSizeId;
  readonly tick: number;
  readonly survivors: number;
  /** Food in store, in whole units (absent in saves listed before it was recorded). */
  readonly food?: number;
  /** Completed buildings (absent in older index entries). */
  readonly buildings?: number;
  /** Real time of the save, in ms since the epoch. */
  readonly savedAt: number;
}

export type SaveStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

const INDEX_KEY = 'frontier.saves.v1';
const slotKey = (id: string) => `frontier.save.${id}`;

export class SaveStorageError extends Error {
  override readonly name = 'SaveStorageError';
}

/** The browser's storage, or null where it is unavailable (private mode, blocked). */
export function browserStorage(): SaveStorage | null {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

const isSummary = (v: unknown): v is SaveSummary =>
  typeof v === 'object' &&
  v !== null &&
  typeof (v as SaveSummary).id === 'string' &&
  typeof (v as SaveSummary).seed === 'string' &&
  typeof (v as SaveSummary).tick === 'number' &&
  typeof (v as SaveSummary).savedAt === 'number';

/** Every save, newest first. A damaged index reads as empty rather than failing. */
export function listSaves(storage: SaveStorage | null = browserStorage()): SaveSummary[] {
  if (!storage) return [];
  try {
    const parsed: unknown = JSON.parse(storage.getItem(INDEX_KEY) ?? '[]');
    return Array.isArray(parsed)
      ? parsed.filter(isSummary).sort((a, b) => b.savedAt - a.savedAt)
      : [];
  } catch {
    return [];
  }
}

const writeIndex = (storage: SaveStorage, saves: readonly SaveSummary[]) =>
  storage.setItem(INDEX_KEY, JSON.stringify(saves));

/** Whole units of every food resource in a save's stores. */
function foodInStore(save: SaveGame): number {
  let milli = 0;
  for (const [id, amount] of Object.entries(save.state.economy.stock)) {
    if (gameData.resources[id as keyof typeof gameData.resources]?.category === 'food') {
      milli += amount;
    }
  }
  return Math.floor(milli / 1000);
}

/** Writes a game to its slot (replacing the previous save of that game). */
export function writeSave(
  id: string,
  save: SaveGame,
  savedAt: number,
  storage: SaveStorage | null = browserStorage(),
): SaveSummary {
  if (!storage) throw new SaveStorageError('This browser does not allow saving.');
  const summary: SaveSummary = {
    id,
    seed: save.state.seed,
    difficulty: save.state.difficulty,
    worldSize: save.state.worldSize,
    tick: save.state.tick,
    survivors: save.state.survivors.list.length,
    food: foodInStore(save),
    buildings: save.state.buildings.list.filter((b) => b.level > 0).length,
    savedAt,
  };
  try {
    storage.setItem(slotKey(id), JSON.stringify(save));
    writeIndex(storage, [summary, ...listSaves(storage).filter((s) => s.id !== id)]);
  } catch {
    throw new SaveStorageError(
      'The browser has no room left for saves. Delete an old save and try again.',
    );
  }
  return summary;
}

/** The stored save for a slot (still to be checked by the simulation), or null. */
export function readSave(id: string, storage: SaveStorage | null = browserStorage()): unknown {
  const text = storage?.getItem(slotKey(id));
  if (!text) return null;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return null;
  }
}

export function deleteSave(id: string, storage: SaveStorage | null = browserStorage()): void {
  if (!storage) return;
  storage.removeItem(slotKey(id));
  writeIndex(
    storage,
    listSaves(storage).filter((s) => s.id !== id),
  );
}

/** A new, unique slot id for a game. */
export const newSaveId = (): string =>
  globalThis.crypto?.randomUUID?.() ??
  `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;

/** "Summer · day 4 · year 2" for a save's in-game date. */
export function describeSaveDate(tick: number): string {
  const calendar = calendarAt(tick, gameData);
  const season = gameData.seasons[calendar.seasonIndex]?.name ?? calendar.season;
  return `${season} · day ${calendar.dayOfSeason} · year ${calendar.year}`;
}
