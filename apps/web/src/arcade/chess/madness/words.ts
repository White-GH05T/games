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

/** How to speak about the two sides. */
export interface Cast {
  /** At the start of a sentence. */
  name(c: Color): string;
  to(c: Color): string;
  of(c: Color): string;
  /** After a refused offer by `c`, who still has their turn. */
  goesOn(c: Color): string;
}

/** Two people at the board: by colour. */
export const BY_COLOR: Cast = {
  name: sideName,
  to: sideName,
  of: (c) => `${sideName(c)}'s`,
  goesOn: (c) => ` ${sideName(c)} still has a turn.`,
};

/** One person against the computer, or against the friend with this name. */
export const against = (human: Color, friend?: string): Cast => ({
  name: (c) => (c === human ? 'You' : (friend ?? 'The computer')),
  to: (c) => (c === human ? 'you' : (friend ?? 'the computer')),
  of: (c) => (c === human ? 'your' : `${friend ?? 'the computer'}'s`),
  goesOn: (c) => {
    if (c === human) return ' You still have a turn.';
    // The computer goes on by itself, so nobody needs telling.
    return friend ? ` ${friend} still has a turn.` : '';
  },
});

/** Tells what just happened; plain moves speak for themselves. */
export function tell(e: MadEvent, cast: Cast = BY_COLOR): string {
  const them = e.by === 'w' ? 'b' : 'w';
  switch (e.t) {
    case 'bribe':
      return e.ok
        ? `The ${pieceAt(e.piece, e.sq)} took the bribe and joins ${cast.to(e.by)}!`
        : `The ${pieceAt(e.piece, e.sq)} refused ${cast.of(e.by)} bribe.`;
    case 'buy':
      return e.ok
        ? `${cast.name(e.by)} bought the ${pieceAt(e.piece, e.sq)} for ${coinsText(e.coins)}.`
        : `${cast.name(them)} said no.${cast.goesOn(e.by)}`;
    case 'break':
      return `${cast.name(e.by)} broke ${squareName(e.sq)}.`;
    case 'donate':
      return 'Coins given. It is still your turn.';
    default:
      return '';
  }
}
