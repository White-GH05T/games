import { COINS, MIN_WORTH, SPLIT_KING, SPLIT_SIZE } from '@frontier/shared/madness-chess';

/** Rook, knight, bishop, queen, king, bishop, knight, rook, then the same for every pawn. */
const army = (r: number, n: number, b: number, q: number, pawn: number) => [
  ...[r, n, b, q, 0, b, n, r],
  ...new Array<number>(8).fill(pawn),
];

/** Ready-made ways to split the coins, as a starting point. */
export const SPLITS = {
  balanced: army(18, 14, 14, 32, 7),
  loyal: army(24, 19, 19, 46, 8),
  saver: army(10, 8, 8, 20, 5),
};
export type SplitId = keyof typeof SPLITS;

/** How much each place in a split matters: queen, rooks, bishops and knights, pawns. */
const CARE = [5, 3, 3, 9, 0, 3, 3, 5, ...new Array<number>(8).fill(1)];

/** A split nobody can guess: a random amount saved, the rest spread unevenly. */
export function randomSplit(rng: () => number = Math.random): number[] {
  const coins = Array.from({ length: SPLIT_SIZE }, (_, i) => (i === SPLIT_KING ? 0 : MIN_WORTH));
  const save = Math.floor(20 + rng() * 110);
  const spend = COINS - MIN_WORTH * (SPLIT_SIZE - 1) - save;
  const wish = CARE.map((c) => c * (0.3 + rng() * 1.7));
  const all = wish.reduce((a, b) => a + b, 0);
  return coins.map((n, i) => n + Math.floor((spend * wish[i]!) / all));
}

export const saved = (coins: readonly number[]) => COINS - coins.reduce((a, b) => a + b, 0);

/** Adds `step` coins to each picked place, or as many as there are left to share equally. */
export function adjust(coins: readonly number[], picked: readonly number[], step: number) {
  const each = step > 0 ? Math.min(step, Math.floor(saved(coins) / picked.length)) : step;
  return coins.map((n, i) => (picked.includes(i) ? Math.max(MIN_WORTH, n + each) : n));
}
