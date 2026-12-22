import {
  DIFFICULTIES,
  FORGE,
  FORGE_IDS,
  STARTERS,
  baseStats,
  forgeCost,
  type Difficulty,
  type ForgeId,
  type PlayerStats,
  type WeaponId,
} from './content';

/** A personal best: longest survival and most kills in one mode. */
export interface Best {
  time: number;
  kills: number;
}

/** What carries over between runs: banked gold, Forge levels, the chosen mode and bests. */
export interface StickySave {
  gold: number;
  forge: Record<ForgeId, number>;
  difficulty: Difficulty;
  /** The melee weapon runs start with. */
  starter: WeaponId;
  best: Record<Difficulty, Best>;
}

const KEY = 'sticky.save';

export function emptySave(): StickySave {
  const forge = {} as Record<ForgeId, number>;
  for (const id of FORGE_IDS) forge[id] = 0;
  const best = {} as Record<Difficulty, Best>;
  for (const d of DIFFICULTIES) best[d] = { time: 0, kills: 0 };
  return { gold: 0, forge, difficulty: 'normal', starter: 'blade', best };
}

export function loadSave(storage: Pick<Storage, 'getItem'> | null = safeStorage()): StickySave {
  const save = emptySave();
  try {
    const raw = storage?.getItem(KEY);
    if (!raw) return save;
    const data = JSON.parse(raw) as Partial<StickySave> & { bestTime?: number; bestKills?: number };
    save.gold = Math.max(0, Math.floor(Number(data.gold) || 0));
    if (DIFFICULTIES.includes(data.difficulty as Difficulty))
      save.difficulty = data.difficulty as Difficulty;
    if (STARTERS.includes(data.starter as WeaponId)) save.starter = data.starter as WeaponId;
    for (const d of DIFFICULTIES) {
      // Saves from before modes kept one best, which was set in Normal.
      const old = d === 'normal' ? { time: data.bestTime, kills: data.bestKills } : undefined;
      const b = data.best?.[d] ?? old;
      save.best[d] = {
        time: Math.max(0, Number(b?.time) || 0),
        kills: Math.max(0, Math.floor(Number(b?.kills) || 0)),
      };
    }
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
