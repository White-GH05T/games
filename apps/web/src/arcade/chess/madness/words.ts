import { squareName, typeOf, type Color, type PieceType } from '@frontier/shared/chess';
import type { MadEvent } from '@frontier/shared/madness-chess';

export const PIECE_NAMES: Record<PieceType, string> = {
  p: 'pawn',
  n: 'knight',
  b: 'bishop',
  r: 'rook',
  q: 'queen',
  k: 'king',
};

export const sideName = (c: Color) => (c === 'w' ? 'White' : 'Black');
export const coinsText = (n: number) => `${n} ${n === 1 ? 'coin' : 'coins'}`;

/** e.g. "black knight on f6" */
export function pieceAt(piece: number, sq: number): string {
  return `${piece > 0 ? 'white' : 'black'} ${PIECE_NAMES[typeOf(piece)]} on ${squareName(sq)}`;
}

/** Tells both players what just happened; plain moves speak for themselves. */
export function tell(e: MadEvent): string {
  const other = (c: Color) => sideName(c === 'w' ? 'b' : 'w');
  switch (e.t) {
    case 'bribe':
      return e.ok
        ? `The ${pieceAt(e.piece, e.sq)} took the bribe and joins ${sideName(e.by)}!`
        : `The ${pieceAt(e.piece, e.sq)} refused ${sideName(e.by)}'s bribe.`;
    case 'buy':
      return e.ok
        ? `${sideName(e.by)} bought the ${pieceAt(e.piece, e.sq)} for ${coinsText(e.coins)}.`
        : `${other(e.by)} said no. ${sideName(e.by)} still has a turn.`;
    case 'break':
      return `${sideName(e.by)} broke ${squareName(e.sq)}.`;
    case 'donate':
      return 'Coins given. It is still your turn.';
    default:
      return '';
  }
}
