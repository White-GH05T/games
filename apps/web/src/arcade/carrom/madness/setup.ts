import { COLORS } from './art';
import { MAX_PLAYERS, MIN_PLAYERS } from './board';
import { MAD_LEVELS, type MadLevel } from './powers';
import type { MadPlayer, MadState } from './sim';

/** What Madness keeps between visits: the table as it was set up, trophies and an open game. */
export interface MadSave {
  count: number;
  level: MadLevel;
  /** Always eight; the first `count` play. */
  seats: MadPlayer[];
  trophies: number;
  /** Computer turns run faster. */
  fast: boolean;
  game: MadState | null;
}

const KEY = 'carrom.madness';
export const NAME_LENGTH = 12;

type Storage = Pick<globalThis.Storage, 'getItem' | 'setItem'>;
const store = (): Storage | null => (typeof localStorage === 'undefined' ? null : localStorage);

const BOTS = ['', 'Rocky', 'Luna', 'Zara', 'Leo', 'Ivy', 'Max', 'Nina'];
/** The first colours handed out are the easiest to tell apart. */
export const FIRST_COLORS = [0, 4, 2, 6, 1, 8, 3, 7];

export const defaultName = (seat: number, computer: boolean) =>
  computer ? BOTS[seat] || 'Robo' : `Player ${seat + 1}`;

export function emptyMadSave(): MadSave {
  return {
    count: 3,
    level: 'normal',
    seats: Array.from({ length: MAX_PLAYERS }, (_, i) => ({
      name: defaultName(i, i > 0),
      color: FIRST_COLORS[i]!,
      computer: i > 0,
    })),
    trophies: 0,
    fast: false,
    game: null,
  };
}

/** Tidies a name as it is typed. */
export const tidyName = (name: string) => name.replace(/\s+/g, ' ').slice(0, NAME_LENGTH);

const isColor = (c: unknown): c is number =>
  Number.isInteger(c) && (c as number) >= 0 && (c as number) < COLORS.length;

export function loadMadSave(storage: Storage | null = store()): MadSave {
  const save = emptyMadSave();
  try {
    const d = JSON.parse(storage?.getItem(KEY) ?? 'null') as Partial<MadSave> | null;
    if (!d) return save;
    if (Number.isInteger(d.count))
      save.count = Math.max(MIN_PLAYERS, Math.min(MAX_PLAYERS, d.count!));
    if (MAD_LEVELS.includes(d.level as MadLevel)) save.level = d.level as MadLevel;
    save.trophies = Math.max(0, Math.floor(Number(d.trophies) || 0));
    save.fast = d.fast === true;
    const colors = d.seats?.map((s) => s.color) ?? [];
    if (
      colors.length === MAX_PLAYERS &&
      colors.every(isColor) &&
      new Set(colors).size === MAX_PLAYERS
    )
      save.seats = d.seats!.map((s, i) => ({
        name: tidyName(String(s.name)) || defaultName(i, s.computer === true),
        color: s.color,
        computer: s.computer === true,
      }));
    if (d.game?.v === 1 && Array.isArray(d.game.discs)) save.game = d.game;
  } catch {
    return emptyMadSave();
  }
  return save;
}

export function writeMadSave(save: MadSave, storage: Storage | null = store()) {
  try {
    storage?.setItem(KEY, JSON.stringify(save));
  } catch {
    // Private mode or full storage: it lasts for this visit only.
  }
}

/** Gives a seat a colour. Whoever had it takes this seat's old one, so no two are the same. */
export function paintSeat(seats: readonly MadPlayer[], seat: number, color: number): MadPlayer[] {
  const old = seats[seat]!.color;
  return seats.map((s, i) =>
    i === seat ? { ...s, color } : s.color === color ? { ...s, color: old } : s,
  );
}
