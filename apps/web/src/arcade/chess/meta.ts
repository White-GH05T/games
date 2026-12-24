import { LEVEL_INFO, LEVELS, type Level } from './ai';

export type Opponent = 'cpu' | 'local' | 'online';
/** Madness Chess: who plays the other side. */
export type MadOpponent = 'cpu' | 'local' | 'online';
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
  /** The same for Madness Chess; the level, the side and the crowns are shared. */
  madOpponent: MadOpponent;
  madRecord: Record<Level, Record3>;
}

const KEY = 'chess.save';

function readRecord(from?: Partial<Record<Level, Partial<Record3>>>): Record<Level, Record3> {
  const record = {} as Record<Level, Record3>;
  for (const l of LEVELS) {
    const r = from?.[l];
    record[l] = { won: count(r?.won), lost: count(r?.lost), drawn: count(r?.drawn) };
  }
  return record;
}

export function emptySave(): ChessSave {
  return {
    opponent: 'cpu',
    level: 'normal',
    side: 'w',
    rotate: true,
    crowns: 0,
    record: readRecord(),
    madOpponent: 'cpu',
    madRecord: readRecord(),
  };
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
    save.record = readRecord(d.record);
    if (d.madOpponent === 'local' || d.madOpponent === 'online') save.madOpponent = d.madOpponent;
    save.madRecord = readRecord(d.madRecord);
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

/** The colour the player gets, with "random" decided now. */
export function pickSide(side: SidePick, rng: () => number = Math.random): 'w' | 'b' {
  return side === 'random' ? (rng() < 0.5 ? 'w' : 'b') : side;
}

/** Counts a finished game against the computer and returns the crowns won with it. */
export function countResult(
  save: ChessSave,
  kind: 'record' | 'madRecord',
  level: Level,
  result: keyof Record3,
): number {
  const { prize } = LEVEL_INFO[level];
  const earned = result === 'won' ? prize : result === 'drawn' ? Math.floor(prize / 3) : 0;
  save[kind][level][result]++;
  save.crowns += earned;
  writeSave(save);
  return earned;
}
