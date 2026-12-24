import {
  BASELINE_MAX,
  BASELINE_MIN,
  BOARD,
  COIN_R,
  baselineY,
  cloneDiscs,
  freeSpotNearCentre,
  initialDiscs,
  MAX_SHOT_SPEED,
  simulateToRest,
  type Disc,
  type DiscKind,
  type Side,
} from './physics';
import { other, resolveShot, type QueenState } from './rules';

export const COINS_PER_SIDE = 9;

export function offCounts(discs: readonly Disc[]): Record<Side, number> {
  const off = { white: 0, black: 0 };
  for (const d of discs)
    if (d.pocketed && (d.kind === 'white' || d.kind === 'black')) off[d.kind]++;
  return off;
}

/** Puts a pocketed coin back on the board, as near the centre as it fits. */
function restore(discs: Disc[], kind: DiscKind) {
  const disc = discs.find((d) => d.kind === kind && d.pocketed);
  if (!disc) return;
  const spot = freeSpotNearCentre(
    discs.filter((d) => d.kind !== 'striker'),
    COIN_R,
  );
  Object.assign(disc, { pocketed: false, x: spot.x, y: spot.y, vx: 0, vy: 0 });
}

export interface Settled {
  queen: QueenState;
  next: Side;
  winner: Side | null;
  message: string;
}

/** Applies the rules once a shot has come to rest, returning coins to `discs` as needed. */
export function settle(
  discs: Disc[],
  shot: { shooter: Side; queen: QueenState; offBefore: Record<Side, number>; dropped: Disc[] },
): Settled {
  const { shooter, queen, offBefore, dropped } = shot;
  const result = resolveShot({
    shooter,
    pocketed: dropped.filter((d) => d.kind !== 'striker').map((d) => d.kind),
    strikerPocketed: dropped.some((d) => d.kind === 'striker'),
    queen,
    offBefore,
  });
  for (const kind of result.restore) restore(discs, kind);
  const off = offCounts(discs);
  const winner =
    off[shooter] >= COINS_PER_SIDE
      ? shooter
      : off[other(shooter)] >= COINS_PER_SIDE
        ? other(shooter)
        : null;
  return { queen: result.queen, next: result.nextShooter, winner, message: result.message };
}

/** Everything about the table between two shots, small enough to send to the other device. */
export interface TableState {
  /** Coins in the order `initialDiscs` makes them: x, y and 1 once pocketed. */
  coins: [x: number, y: number, out: 0 | 1][];
  queen: QueenState;
  turn: Side;
  winner: Side | null;
}

/** An online shot, with how it ends on the shooter's device. */
export interface OnlineShot {
  /** Where on the baseline the striker stood. */
  x: number;
  angle: number;
  speed: number;
  after: TableState;
}

const round = (v: number) => Math.round(v * 100) / 100;

export function readTable(
  discs: readonly Disc[],
  rest: Pick<TableState, 'queen' | 'turn' | 'winner'>,
): TableState {
  return {
    coins: discs
      .filter((d) => d.kind !== 'striker')
      .map((d) => [round(d.x), round(d.y), d.pocketed ? 1 : 0]),
    ...rest,
  };
}

/** Moves the coins to where `state` has them. */
export function applyTable(discs: Disc[], state: TableState) {
  discs
    .filter((d) => d.kind !== 'striker')
    .forEach((d, i) => {
      const [x, y, out] = state.coins[i]!;
      Object.assign(d, { x, y, pocketed: out === 1, vx: 0, vy: 0 });
    });
}

/**
 * Works out how a shot ends before it is animated. The board animates with the same steps, so
 * on this device the animation arrives at exactly this result.
 */
export function outcome(
  discs: readonly Disc[],
  shot: { shooter: Side; queen: QueenState; x: number; angle: number; speed: number },
): TableState {
  const copy = cloneDiscs(discs);
  const striker = copy.find((d) => d.kind === 'striker')!;
  Object.assign(striker, {
    pocketed: false,
    x: shot.x,
    y: baselineY(shot.shooter),
    vx: Math.cos(shot.angle) * shot.speed,
    vy: Math.sin(shot.angle) * shot.speed,
  });
  const offBefore = offCounts(copy);
  const dropped = simulateToRest(copy, 60);
  const { queen, next, winner } = settle(copy, {
    shooter: shot.shooter,
    queen: shot.queen,
    offBefore,
    dropped,
  });
  return readTable(copy, { queen, turn: next, winner });
}

const isSide = (v: unknown): v is Side => v === 'white' || v === 'black';
const within = (v: unknown, lo: number, hi: number): v is number =>
  typeof v === 'number' && v >= lo && v <= hi;

function readQueen(q: unknown): QueenState | null {
  if (typeof q !== 'object' || q === null) return null;
  const { status, by } = q as { status?: unknown; by?: unknown };
  if (status === 'board') return { status };
  return (status === 'pending' || status === 'covered') && isSide(by) ? { status, by } : null;
}

const COINS = initialDiscs().filter((d) => d.kind !== 'striker').length;

/** Checks a shot that arrived from another device; null if it could not be a real one. */
export function readShot(d: unknown): OnlineShot | null {
  if (typeof d !== 'object' || d === null) return null;
  const { x, angle, speed, after } = d as Partial<Record<keyof OnlineShot, unknown>>;
  if (!within(x, BASELINE_MIN, BASELINE_MAX) || !within(angle, -7, 7)) return null;
  if (!within(speed, 0, MAX_SHOT_SPEED) || typeof after !== 'object' || after === null) return null;
  const { coins, queen: q, turn, winner } = after as Partial<Record<keyof TableState, unknown>>;
  const queen = readQueen(q);
  if (!queen || !isSide(turn) || (winner !== null && !isSide(winner))) return null;
  if (!Array.isArray(coins) || coins.length !== COINS) return null;
  for (const c of coins as unknown[])
    if (
      !Array.isArray(c) ||
      !within(c[0], 0, BOARD) ||
      !within(c[1], 0, BOARD) ||
      (c[2] !== 0 && c[2] !== 1)
    )
      return null;
  return { x, angle, speed, after: { coins: coins as TableState['coins'], queen, turn, winner } };
}
