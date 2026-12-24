import { LEVELS, type Level } from './ai';

export type Opponent = 'cpu' | 'local' | 'online';
export type SidePick = 'w' | 'b' | 'random';

export interface Record3 {
  won: number;
  lost: number;
  drawn: number;
}

/** What chess keeps between games: the last setup, crowns won and a record per level. */
export interface ChessSave {
  opponent: Opponent;
  level: Level;
  side: SidePick;
  /** In 2-player games, turn the board to face whoever is to move. */
  rotate: boolean;
  crowns: number;
  record: Record<Level, Record3>;
}

const KEY = 'chess.save';

export function emptySave(): ChessSave {
  const record = {} as Record<Level, Record3>;
  for (const l of LEVELS) record[l] = { won: 0, lost: 0, drawn: 0 };
  return { opponent: 'cpu', level: 'normal', side: 'w', rotate: true, crowns: 0, record };
}

type Storage = Pick<globalThis.Storage, 'getItem' | 'setItem'>;

const store = (): Storage | null => (typeof localStorage === 'undefined' ? null : localStorage);

const count = (v: unknown) => Math.max(0, Math.floor(Number(v) || 0));

export function loadSave(storage: Storage | null = store()): ChessSave {
  const save = emptySave();
  try {
    const raw = storage?.getItem(KEY);
    if (!raw) return save;
    const d = JSON.parse(raw) as Partial<ChessSave>;
    if (d.opponent === 'local' || d.opponent === 'online') save.opponent = d.opponent;
    if (LEVELS.includes(d.level as Level)) save.level = d.level as Level;
    if (d.side === 'w' || d.side === 'b' || d.side === 'random') save.side = d.side;
    if (typeof d.rotate === 'boolean') save.rotate = d.rotate;
    save.crowns = count(d.crowns);
    for (const l of LEVELS) {
      const r = d.record?.[l];
      save.record[l] = { won: count(r?.won), lost: count(r?.lost), drawn: count(r?.drawn) };
    }
  } catch {
    return emptySave();
  }
  return save;
}

export function writeSave(save: ChessSave, storage: Storage | null = store()) {
  try {
    storage?.setItem(KEY, JSON.stringify(save));
  } catch {
    // Private mode or full storage: progress just isn't kept.
  }
}
