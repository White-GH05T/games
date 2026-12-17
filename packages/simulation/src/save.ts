import type { GameData } from '@frontier/game-data';
import type { RngState } from './rng.js';
import type { SimState } from './state.js';

/**
 * Version of the save format. Bump it whenever `SimState` changes shape, and add a
 * migration from the previous version to `MIGRATIONS`, so older saves keep loading.
 * Balance changes to game data alone do not need a bump.
 */
export const SAVE_VERSION = 12;

/** A complete, restorable game: the authoritative state plus every RNG stream. */
export interface SaveGame {
  readonly saveVersion: number;
  readonly gameDataVersion: number;
  /** Identifies the generated world; loading regenerates it from the seed and compares. */
  readonly world: { readonly size: string; readonly version: number; readonly hash: string };
  readonly state: SimState;
  readonly rng: Readonly<Record<string, RngState>>;
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

type Migration = (save: Record<string, unknown>, data: GameData) => Record<string, unknown>;

/** `MIGRATIONS[n]` upgrades a version-n save to version n + 1. */
const MIGRATIONS: Readonly<Record<number, Migration>> = {
  // 1 → 2: buildings gained the auto-move setting (on for gathering buildings).
  1: (save, data) => {
    if (!isRecord(save.state)) return save;
    const state = save.state as { buildings?: { list?: Record<string, unknown>[] } };
    const list = state.buildings?.list;
    if (!Array.isArray(list)) return save;
    const buildings = list.map((b) => ({
      ...b,
      autoRelocate:
        data.buildings[b.type as keyof GameData['buildings']]?.levels[0]?.production?.type ===
        'gather',
      relocateBlocked: null,
    }));
    return { ...save, state: { ...state, buildings: { ...state.buildings, list: buildings } } };
  },
  // 2 → 3: survivors gained health conditions and the medicine skill; meals track variety.
  2: (save) => {
    if (!isRecord(save.state)) return save;
    const state = save.state as { survivors?: { list?: Record<string, unknown>[] } };
    const list = state.survivors?.list;
    if (!Array.isArray(list)) return save;
    const survivors = list.map((s) => ({
      ...s,
      experience: { medicine: 0, ...(isRecord(s.experience) ? s.experience : {}) },
      condition: null,
      patientAt: null,
    }));
    return {
      ...save,
      state: {
        ...state,
        survivors: { ...state.survivors, list: survivors, foodsToday: [], variety: 1 },
      },
    };
  },
  // 3 → 4: the auto-skip-night setting.
  3: (save) =>
    isRecord(save.state) ? { ...save, state: { ...save.state, autoSkipNight: false } } : save,
  // 4 → 5: wolf packs (none out yet).
  4: (save) =>
    isRecord(save.state)
      ? {
          ...save,
          state: { ...save.state, wildlife: { packs: [], nextId: 1, revision: 0, rested: {} } },
        }
      : save,
  // 5 → 6: the fog of war (revealed about the camp, buildings and survivors on loading)
  // and scouting.
  5: (save) => {
    if (!isRecord(save.state) || !isRecord(save.state.survivors)) return save;
    const list = Array.isArray(save.state.survivors.list) ? save.state.survivors.list : [];
    return {
      ...save,
      state: {
        ...save.state,
        exploration: isRecord(save.state.exploration)
          ? save.state.exploration
          : { words: [], count: 0, layout: '' },
        survivors: {
          ...save.state.survivors,
          list: list.map((s) => (isRecord(s) ? { ...s, scout: s.scout ?? null } : s)),
        },
      },
    };
  },
  // 6 → 7: expeditions; nobody is away.
  6: (save) => {
    if (!isRecord(save.state)) return save;
    return {
      ...save,
      state: {
        ...save.state,
        expeditions: isRecord(save.state.expeditions)
          ? save.state.expeditions
          : { list: [], nextId: 1, revision: 0 },
      },
    };
  },
  // 7 → 8: sites can be searched; none has been, and nobody is searching.
  7: (save) => {
    if (!isRecord(save.state)) return save;
    const withSearch = (s: unknown) => (isRecord(s) ? { ...s, search: s.search ?? null } : s);
    const survivors = isRecord(save.state.survivors) ? save.state.survivors : {};
    const list = Array.isArray(survivors.list) ? survivors.list : [];
    const expeditions = isRecord(save.state.expeditions) ? save.state.expeditions : {};
    const parties = Array.isArray(expeditions.list) ? expeditions.list : [];
    return {
      ...save,
      state: {
        ...save.state,
        survivors: { ...survivors, list: list.map(withSearch) },
        expeditions: {
          ...expeditions,
          list: parties.map((e) =>
            isRecord(e) && Array.isArray(e.members)
              ? { ...e, members: e.members.map(withSearch) }
              : e,
          ),
        },
        discoveries: isRecord(save.state.discoveries)
          ? save.state.discoveries
          : { progress: {}, searched: {}, revision: 0 },
      },
    };
  },
  // 8 → 9: bandits raid; no band is out, and every camp is rested.
  8: (save) => {
    if (!isRecord(save.state)) return save;
    return {
      ...save,
      state: {
        ...save.state,
        combat: isRecord(save.state.combat)
          ? save.state.combat
          : { raids: [], nextId: 1, revision: 0, rested: {} },
      },
    };
  },
  // 9 → 10: walls and watchtowers; bands out are making for no wall and plan their way
  // again, and no tower is manned.
  9: (save) => {
    if (!isRecord(save.state) || !isRecord(save.state.combat)) return save;
    const combat = save.state.combat;
    const raids = Array.isArray(combat.raids) ? combat.raids : [];
    return {
      ...save,
      state: {
        ...save.state,
        combat: {
          ...combat,
          raids: raids.map((r) => (isRecord(r) ? { breach: null, plan: '', ...r } : r)),
          posts: isRecord(combat.posts) ? combat.posts : {},
        },
      },
    };
  },
  // 10 → 11: survivors learn to fight; no one has any combat practice yet.
  10: (save) => {
    if (!isRecord(save.state) || !isRecord(save.state.survivors)) return save;
    const survivors = save.state.survivors;
    const list = Array.isArray(survivors.list) ? survivors.list : [];
    return {
      ...save,
      state: {
        ...save.state,
        survivors: {
          ...survivors,
          list: list.map((s) =>
            isRecord(s) && isRecord(s.experience)
              ? { ...s, experience: { combat: 0, ...s.experience } }
              : s,
          ),
        },
      },
    };
  },
  // 11 → 12: parties can clear lairs; none is out and nothing is cleared yet.
  11: (save) => {
    if (!isRecord(save.state) || !isRecord(save.state.combat)) return save;
    const combat = save.state.combat;
    return {
      ...save,
      state: {
        ...save.state,
        combat: {
          ...combat,
          assaults: Array.isArray(combat.assaults) ? combat.assaults : [],
          cleared: isRecord(combat.cleared) ? combat.cleared : {},
        },
      },
    };
  },
};

export class SaveError extends Error {
  override readonly name = 'SaveError';
}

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
    save = { ...migrate(save, data), saveVersion: from + 1 };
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
