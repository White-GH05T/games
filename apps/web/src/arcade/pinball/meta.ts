import { LEVELS, type Level } from './sim';

export type PinballMode = 'solo' | 'local' | 'online';

/** What pinball keeps between games: the last setup and the best score on each level. */
export interface PinballSave {
  mode: PinballMode;
  level: Level;
  best: Record<Level, number>;
}

const KEY = 'pinball.save';

type Storage = Pick<globalThis.Storage, 'getItem' | 'setItem'>;
const store = (): Storage | null => (typeof localStorage === 'undefined' ? null : localStorage);

export function emptySave(): PinballSave {
  return { mode: 'solo', level: 'normal', best: { easy: 0, normal: 0, difficult: 0, hell: 0 } };
}

export function loadSave(storage: Storage | null = store()): PinballSave {
  const save = emptySave();
  try {
    const d = JSON.parse(storage?.getItem(KEY) ?? 'null') as Partial<PinballSave> | null;
    if (!d) return save;
    if (d.mode === 'local' || d.mode === 'online') save.mode = d.mode;
    if (LEVELS.includes(d.level as Level)) save.level = d.level as Level;
    for (const l of LEVELS) save.best[l] = Math.max(0, Math.floor(Number(d.best?.[l]) || 0));
  } catch {
    return emptySave();
  }
  return save;
}

export function writeSave(save: PinballSave, storage: Storage | null = store()) {
  try {
    storage?.setItem(KEY, JSON.stringify(save));
  } catch {
    // Private mode or full storage: the best score just isn't kept.
  }
}
