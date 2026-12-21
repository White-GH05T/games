import { FORGE, FORGE_IDS, baseStats, forgeCost, type ForgeId, type PlayerStats } from './content';

/** What carries over between runs: banked gold, Forge levels and personal bests. */
export interface StickySave {
  gold: number;
  forge: Record<ForgeId, number>;
  bestTime: number;
  bestKills: number;
}

const KEY = 'sticky.save';

export function emptySave(): StickySave {
  const forge = {} as Record<ForgeId, number>;
  for (const id of FORGE_IDS) forge[id] = 0;
  return { gold: 0, forge, bestTime: 0, bestKills: 0 };
}

export function loadSave(storage: Pick<Storage, 'getItem'> | null = safeStorage()): StickySave {
  const save = emptySave();
  try {
    const raw = storage?.getItem(KEY);
    if (!raw) return save;
    const data = JSON.parse(raw) as Partial<StickySave>;
    save.gold = Math.max(0, Math.floor(Number(data.gold) || 0));
    save.bestTime = Math.max(0, Number(data.bestTime) || 0);
    save.bestKills = Math.max(0, Math.floor(Number(data.bestKills) || 0));
    for (const id of FORGE_IDS) {
      const level = Math.floor(Number(data.forge?.[id]) || 0);
      save.forge[id] = Math.max(0, Math.min(FORGE[id].max, level));
    }
  } catch {
    // A damaged save just starts fresh.
  }
  return save;
}

export function writeSave(
  save: StickySave,
  storage: Pick<Storage, 'setItem'> | null = safeStorage(),
): void {
  try {
    storage?.setItem(KEY, JSON.stringify(save));
  } catch {
    // Private mode or full storage: progress just isn't kept.
  }
}

/** Buys the next level of a Forge upgrade if there is enough gold. Returns true on success. */
export function buyForge(save: StickySave, id: ForgeId): boolean {
  const level = save.forge[id];
  if (level >= FORGE[id].max) return false;
  const cost = forgeCost(id, level);
  if (save.gold < cost) return false;
  save.gold -= cost;
  save.forge[id] = level + 1;
  return true;
}

/** Starting stats for a run, with every Forge upgrade applied. */
export function startingStats(save: StickySave): PlayerStats {
  const stats = baseStats();
  for (const id of FORGE_IDS) {
    const level = save.forge[id];
    if (level > 0) FORGE[id].apply(stats, level);
  }
  return stats;
}

function safeStorage(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}
