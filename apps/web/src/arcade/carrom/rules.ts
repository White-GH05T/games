import type { DiscKind, Side } from './physics';

/** Where the queen stands: on the board, pocketed but awaiting cover, or won. */
export type QueenState =
  { status: 'board' } | { status: 'pending'; by: Side } | { status: 'covered'; by: Side };

export interface ShotInput {
  shooter: Side;
  /** Coins (not the striker) that dropped during the shot, in order. */
  pocketed: readonly DiscKind[];
  strikerPocketed: boolean;
  queen: QueenState;
  /** Coins of each colour already off the board before this shot. */
  offBefore: Record<Side, number>;
}

export interface ShotResult {
  nextShooter: Side;
  queen: QueenState;
  /** Coins to put back in the centre (fouls, a queen that was not covered). */
  restore: DiscKind[];
  foul: boolean;
  message: string;
}

export const QUEEN_POINTS = 3;

export function other(side: Side): Side {
  return side === 'white' ? 'black' : 'white';
}

/**
 * Applies the (lightly simplified) rules of carrom to the outcome of one shot.
 * - Pocketing your own coin keeps your turn; the opponent's coins count for them.
 * - Pocketing the striker is a foul: coins of yours from this shot come back, plus one
 *   already-pocketed coin as a penalty, and the turn passes.
 * - The queen must be covered by pocketing one of your coins in the same or the next shot,
 *   otherwise she returns to the centre.
 */
export function resolveShot(input: ShotInput): ShotResult {
  const own = input.shooter;
  const opp = other(own);
  const ownThis = input.pocketed.filter((k) => k === own).length;
  const oppThis = input.pocketed.filter((k) => k === opp).length;
  const queenThis = input.pocketed.includes('queen');
  const restore: DiscKind[] = [];
  let queen = input.queen;

  if (input.strikerPocketed) {
    for (let i = 0; i < ownThis; i++) restore.push(own);
    if (input.offBefore[own] > 0) restore.push(own);
    if (queenThis || (queen.status === 'pending' && queen.by === own)) {
      restore.push('queen');
      queen = { status: 'board' };
    }
    return {
      nextShooter: opp,
      queen,
      restore,
      foul: true,
      message: 'Foul! The striker went in.',
    };
  }

  const parts: string[] = [];
  if (queen.status === 'pending' && queen.by === own) {
    if (ownThis > 0) {
      queen = { status: 'covered', by: own };
      parts.push('Queen covered!');
    } else {
      restore.push('queen');
      queen = { status: 'board' };
      parts.push('Queen not covered — back to the centre.');
    }
  }
  if (queenThis) {
    if (ownThis > 0) {
      queen = { status: 'covered', by: own };
      parts.push('Queen pocketed and covered!');
    } else {
      queen = { status: 'pending', by: own };
      parts.push('Queen pocketed — cover her with your next coin.');
    }
  }
  if (ownThis > 0 && !parts.length)
    parts.push(ownThis === 1 ? 'Nice pot!' : `${ownThis} coins in!`);
  if (oppThis > 0)
    parts.push(oppThis === 1 ? 'Potted an opponent coin.' : `Potted ${oppThis} opponent coins.`);

  const keepTurn = ownThis > 0 || (queen.status === 'pending' && queen.by === own);
  return {
    nextShooter: keepTurn ? own : opp,
    queen,
    restore,
    foul: false,
    message: parts.join(' '),
  };
}

/** Points for a side: one per coin pocketed, plus the queen if they covered her. */
export function sidePoints(off: number, queen: QueenState, side: Side): number {
  return off + (queen.status === 'covered' && queen.by === side ? QUEEN_POINTS : 0);
}
