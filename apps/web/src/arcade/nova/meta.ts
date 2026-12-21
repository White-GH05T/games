import {
  NO_UPGRADES,
  SHIPS,
  UPGRADES,
  WEAPONS,
  loadout,
  shipDef,
  upgradeCost,
  weaponDef,
  weaponUpgradeCost,
  type Loadout,
  type ShipId,
  type UpgradeId,
  type Upgrades,
  type WeaponId,
} from './content';

/** Everything kept between flights: coins, the hangar and how far the pilot has got. */
export interface NovaSave {
  coins: number;
  ships: ShipId[];
  ship: ShipId;
  /** Owned weapons and their levels. */
  weapons: Partial<Record<WeaponId, number>>;
  weapon: WeaponId;
  upgrades: Upgrades;
  /** Highest level the pilot may launch. */
  unlocked: number;
  /** Highest level cleared. */
  best: number;
  kills: number;
}

const KEY = 'nova.save';

export function emptySave(): NovaSave {
  return {
    coins: 0,
    ships: ['falcon'],
    ship: 'falcon',
    weapons: { blaster: 1 },
    weapon: 'blaster',
    upgrades: { ...NO_UPGRADES },
    unlocked: 1,
    best: 0,
    kills: 0,
  };
}

const int = (v: unknown, min = 0) => Math.max(min, Math.floor(Number(v) || 0));

export function loadSave(storage: Pick<Storage, 'getItem'> | null = safeStorage()): NovaSave {
  const save = emptySave();
  try {
    const raw = storage?.getItem(KEY);
    if (!raw) return save;
    const data = JSON.parse(raw) as Partial<NovaSave>;
    save.coins = int(data.coins);
    save.unlocked = int(data.unlocked, 1);
    save.best = int(data.best);
    save.kills = int(data.kills);
    if (Array.isArray(data.ships)) {
      const ids = new Set(SHIPS.map((s) => s.id));
      save.ships = [
        'falcon',
        ...data.ships.filter((s): s is ShipId => ids.has(s) && s !== 'falcon'),
      ];
    }
    if (data.ship && save.ships.includes(data.ship)) save.ship = data.ship;
    if (data.weapons && typeof data.weapons === 'object') {
      for (const w of WEAPONS) {
        const level = int(data.weapons[w.id]);
        if (level > 0) save.weapons[w.id] = level;
      }
      save.weapons.blaster = Math.max(1, save.weapons.blaster ?? 1);
    }
    if (data.weapon && save.weapons[data.weapon]) save.weapon = data.weapon;
    for (const u of UPGRADES) save.upgrades[u.id] = int(data.upgrades?.[u.id]);
  } catch {
    // A damaged save just starts fresh.
  }
  return save;
}

export function writeSave(
  save: NovaSave,
  storage: Pick<Storage, 'setItem'> | null = safeStorage(),
): void {
  try {
    storage?.setItem(KEY, JSON.stringify(save));
  } catch {
    // Private mode or full storage: progress just isn't kept.
  }
}

function spend(save: NovaSave, cost: number): boolean {
  if (save.coins < cost) return false;
  save.coins -= cost;
  return true;
}

/** Buys a ship, or selects it if already owned. */
export function buyShip(save: NovaSave, id: ShipId): boolean {
  if (save.ships.includes(id)) {
    save.ship = id;
    return true;
  }
  if (!spend(save, shipDef(id).cost)) return false;
  save.ships.push(id);
  save.ship = id;
  return true;
}

/** Buys a weapon, or selects it if already owned. */
export function buyWeapon(save: NovaSave, id: WeaponId): boolean {
  if (save.weapons[id]) {
    save.weapon = id;
    return true;
  }
  if (!spend(save, weaponDef(id).cost)) return false;
  save.weapons[id] = 1;
  save.weapon = id;
  return true;
}

/** Raises an owned weapon by one level. Levels never run out. */
export function upgradeWeapon(save: NovaSave, id: WeaponId): boolean {
  const level = save.weapons[id];
  if (!level) return false;
  if (!spend(save, weaponUpgradeCost(id, level))) return false;
  save.weapons[id] = level + 1;
  return true;
}

export function buyUpgrade(save: NovaSave, id: UpgradeId): boolean {
  if (!spend(save, upgradeCost(id, save.upgrades[id]))) return false;
  save.upgrades[id] += 1;
  return true;
}

export function saveLoadout(save: NovaSave): Loadout {
  return loadout(save.ship, save.weapon, save.weapons[save.weapon] ?? 1, save.upgrades);
}

function safeStorage(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}
