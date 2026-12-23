import {
  COSTUMES,
  COSTUME_IDS,
  DIFFICULTIES,
  FORGE,
  FORGE_IDS,
  MAX_WEAPON_LEVEL,
  STARTERS,
  WEAPON_IDS,
  armoryCost,
  baseStats,
  forgeCost,
  type CostumeId,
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
  /** Fighting alone, or two on this device. Co-op keeps its own bests. */
  players: 1 | 2;
  bestCoop: Record<Difficulty, Best>;
  /** What player 2 fights with and wears, from the same Wardrobe. */
  starter2: WeaponId;
  costume2: CostumeId;
  /** Costumes bought in the Wardrobe, and the one being worn. */
  costumes: CostumeId[];
  costume: CostumeId;
  /** Armory: the level each bought skill starts every run at. */
  armory: Partial<Record<WeaponId, number>>;
  /** Bought skills the player chose to leave out of their runs. */
  benched: WeaponId[];
}

const KEY = 'sticky.save';

export function emptySave(): StickySave {
  const forge = {} as Record<ForgeId, number>;
  for (const id of FORGE_IDS) forge[id] = 0;
  const noBests = () =>
    Object.fromEntries(DIFFICULTIES.map((d) => [d, { time: 0, kills: 0 }])) as Record<
      Difficulty,
      Best
    >;
  return {
    gold: 0,
    forge,
    difficulty: 'normal',
    starter: 'blade',
    best: noBests(),
    players: 1,
    bestCoop: noBests(),
    starter2: 'axe',
    costume2: 'classic',
    costumes: ['classic'],
    costume: 'classic',
    armory: {},
    benched: [],
  };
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
    if (STARTERS.includes(data.starter2 as WeaponId)) save.starter2 = data.starter2 as WeaponId;
    if (data.players === 2) save.players = 2;
    const readBest = (b: Partial<Best> | undefined): Best => ({
      time: Math.max(0, Number(b?.time) || 0),
      kills: Math.max(0, Math.floor(Number(b?.kills) || 0)),
    });
    for (const d of DIFFICULTIES) {
      // Saves from before modes kept one best, which was set in Normal.
      const old = d === 'normal' ? { time: data.bestTime, kills: data.bestKills } : undefined;
      save.best[d] = readBest(data.best?.[d] ?? old);
      save.bestCoop[d] = readBest(data.bestCoop?.[d]);
    }
    for (const id of FORGE_IDS) {
      const level = Math.floor(Number(data.forge?.[id]) || 0);
      save.forge[id] = Math.max(0, Math.min(FORGE[id].max, level));
    }
    if (Array.isArray(data.costumes))
      for (const id of data.costumes)
        if (COSTUME_IDS.includes(id) && !save.costumes.includes(id)) save.costumes.push(id);
    if (save.costumes.includes(data.costume as CostumeId)) save.costume = data.costume as CostumeId;
    if (save.costumes.includes(data.costume2 as CostumeId))
      save.costume2 = data.costume2 as CostumeId;
    for (const id of WEAPON_IDS) {
      const level = Math.floor(Number(data.armory?.[id]) || 0);
      if (level > 0) save.armory[id] = Math.min(MAX_WEAPON_LEVEL, level);
    }
    if (Array.isArray(data.benched))
      for (const id of data.benched)
        if (save.armory[id] && !save.benched.includes(id)) save.benched.push(id);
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

/** True once every Forge upgrade is at its max level. */
export function forgeComplete(save: StickySave): boolean {
  return FORGE_IDS.every((id) => save.forge[id] >= FORGE[id].max);
}

/**
 * Wears a costume: one already owned is just put on; a new one is bought first if there is
 * enough gold. `player` 1 dresses player 2. Returns true if that fighter is now wearing it.
 */
export function wearCostume(save: StickySave, id: CostumeId, player = 0): boolean {
  if (!COSTUME_IDS.includes(id)) return false;
  if (!save.costumes.includes(id)) {
    const cost = COSTUMES[id].cost;
    if (save.gold < cost) return false;
    save.gold -= cost;
    save.costumes.push(id);
  }
  if (player === 1) save.costume2 = id;
  else save.costume = id;
  return true;
}

/** Buys a skill in the Armory, or raises its starting level. Returns true on success. */
export function buyArmory(save: StickySave, id: WeaponId): boolean {
  if (!WEAPON_IDS.includes(id)) return false;
  const level = save.armory[id] ?? 0;
  if (level >= MAX_WEAPON_LEVEL) return false;
  const cost = armoryCost(id, level);
  if (save.gold < cost) return false;
  save.gold -= cost;
  save.armory[id] = level + 1;
  return true;
}

/** Takes a bought skill out of runs, or puts it back in. */
export function toggleBench(save: StickySave, id: WeaponId): void {
  if (!save.armory[id]) return;
  const i = save.benched.indexOf(id);
  if (i === -1) save.benched.push(id);
  else save.benched.splice(i, 1);
}

/** The skills a run starts with from the Armory, at their bought levels. */
export function loadout(save: StickySave): { id: WeaponId; level: number }[] {
  const out: { id: WeaponId; level: number }[] = [];
  for (const id of WEAPON_IDS) {
    const level = save.armory[id] ?? 0;
    if (level > 0 && !save.benched.includes(id)) out.push({ id, level });
  }
  return out;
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
