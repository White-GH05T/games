import {
  JETS,
  MISSILES,
  MODES,
  NO_UPGRADES,
  PAINTS,
  UPGRADES,
  jetDef,
  loadout,
  missileDef,
  missileUpgradeCost,
  paintDef,
  upgradeCost,
  type JetId,
  type Loadout,
  type MissileId,
  type Mode,
  type PaintId,
  type UpgradeId,
  type Upgrades,
} from './content';

/** Everything kept between flights. */
export interface JetSave {
  credits: number;
  jets: JetId[];
  jet: JetId;
  /** Owned missiles and their levels. */
  missiles: Partial<Record<MissileId, number>>;
  missile: MissileId;
  paints: PaintId[];
  paint: PaintId;
  upgrades: Upgrades;
  mode: Mode;
  /** Highest mission the pilot may fly. */
  unlocked: number;
  /** Best stars for each mission, by its number. */
  stars: Record<number, number>;
  kills: number;
  landings: number;
  /** Stick back to climb, like in a real jet. */
  invert: boolean;
  /** The gun fires by itself when an enemy is in the sights. */
  autoGun: boolean;
}

const KEY = 'jet.save';

export function emptySave(): JetSave {
  return {
    credits: 0,
    jets: ['kestrel'],
    jet: 'kestrel',
    missiles: { viper: 1 },
    missile: 'viper',
    paints: ['navy'],
    paint: 'navy',
    upgrades: { ...NO_UPGRADES },
    mode: 'easy',
    unlocked: 1,
    stars: {},
    kills: 0,
    landings: 0,
    invert: false,
    autoGun: true,
  };
}

const int = (v: unknown, min = 0, max = Number.MAX_SAFE_INTEGER) =>
  Math.min(max, Math.max(min, Math.floor(Number(v) || 0)));

/** The known ids in a stored list, always starting with the free one. */
function owned<T extends string>(list: unknown, all: readonly { id: T }[], free: T): T[] {
  const stored = Array.isArray(list) ? list : [];
  return [free, ...all.map((d) => d.id).filter((id) => id !== free && stored.includes(id))];
}

export function loadSave(storage: Pick<Storage, 'getItem'> | null = safeStorage()): JetSave {
  const save = emptySave();
  try {
    const raw = storage?.getItem(KEY);
    if (!raw) return save;
    const data = JSON.parse(raw) as Partial<JetSave>;
    save.credits = int(data.credits);
    save.unlocked = int(data.unlocked, 1);
    save.kills = int(data.kills);
    save.landings = int(data.landings);
    save.jets = owned(data.jets, JETS, 'kestrel');
    if (data.jet && save.jets.includes(data.jet)) save.jet = data.jet;
    save.paints = owned(data.paints, PAINTS, 'navy');
    if (data.paint && save.paints.includes(data.paint)) save.paint = data.paint;
    for (const m of MISSILES) {
      const level = int(data.missiles?.[m.id]);
      if (level > 0) save.missiles[m.id] = level;
    }
    if (data.missile && save.missiles[data.missile]) save.missile = data.missile;
    for (const u of UPGRADES) save.upgrades[u.id] = int(data.upgrades?.[u.id]);
    if (MODES.some((m) => m.id === data.mode)) save.mode = data.mode!;
    for (const [n, stars] of Object.entries(data.stars ?? {})) {
      const mission = int(n);
      if (mission > 0) save.stars[mission] = int(stars, 0, 3);
    }
    save.invert = data.invert === true;
    save.autoGun = data.autoGun !== false;
  } catch {
    // A damaged save just starts fresh.
  }
  return save;
}

export function writeSave(
  save: JetSave,
  storage: Pick<Storage, 'setItem'> | null = safeStorage(),
): void {
  try {
    storage?.setItem(KEY, JSON.stringify(save));
  } catch {
    // Private mode or full storage: progress just isn't kept.
  }
}

function spend(save: JetSave, cost: number): boolean {
  if (save.credits < cost) return false;
  save.credits -= cost;
  return true;
}

/** Buys a jet, or picks it if already owned. */
export function buyJet(save: JetSave, id: JetId): boolean {
  if (!save.jets.includes(id)) {
    if (!spend(save, jetDef(id).cost)) return false;
    save.jets.push(id);
  }
  save.jet = id;
  return true;
}

/** Buys a missile, or loads it if already owned. */
export function buyMissile(save: JetSave, id: MissileId): boolean {
  if (!save.missiles[id]) {
    if (!spend(save, missileDef(id).cost)) return false;
    save.missiles[id] = 1;
  }
  save.missile = id;
  return true;
}

/** Raises an owned missile by one level. Levels never run out. */
export function upgradeMissile(save: JetSave, id: MissileId): boolean {
  const level = save.missiles[id];
  if (!level || !spend(save, missileUpgradeCost(id, level))) return false;
  save.missiles[id] = level + 1;
  return true;
}

/** Buys a paint, or puts it on if already owned. */
export function buyPaint(save: JetSave, id: PaintId): boolean {
  if (!save.paints.includes(id)) {
    if (!spend(save, paintDef(id).cost)) return false;
    save.paints.push(id);
  }
  save.paint = id;
  return true;
}

export function buyUpgrade(save: JetSave, id: UpgradeId): boolean {
  if (!spend(save, upgradeCost(id, save.upgrades[id]))) return false;
  save.upgrades[id] += 1;
  return true;
}

export function saveLoadout(save: JetSave): Loadout {
  return loadout(save.jet, save.missile, save.missiles[save.missile] ?? 1, save.upgrades);
}

function safeStorage(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}
