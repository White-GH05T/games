/**
 * What the computer knows about its opponent's money. It never sees their coins: it keeps notes
 * on what anyone at the board could see (moves, captures, bribes and offers) and guesses the
 * rest, the way a player would.
 */
import { sideOf, type Color } from '@frontier/shared/chess';
import {
  BREAK_COST,
  COINS,
  homeSquare,
  MIN_WORTH,
  PATIENCE,
  SPLIT_SIZE,
  type MadView,
} from '@frontier/shared/madness-chess';
import { randomSplit, SPLITS } from './splits';

type Rng = () => number;

/** One piece on the board, as far as the computer knows. */
interface Known {
  /** Whose split it was part of, and its place there. */
  home: Color;
  place: number;
  /** Its worth when it last played for the computer, or null if it never has. */
  worth: number | null;
  /** It refused a bribe that would have worked for this much or less. */
  above: number;
}

/** Plain data, so that it can be sent to a worker. */
export interface Notes {
  me: Color;
  /** How much of the game's log is in here already. */
  read: number;
  pieces: (Known | null)[];
  /** Pieces of the other player's split whose worth came out. */
  found: { place: number; worth: number }[];
  /** The best price the other player has turned down for each kind of piece. */
  refused: number[];
  /** What the other player's storage has gained or lost since the start, as far as it shows. */
  theirs: number;
  /** The computer's bribes so far that worked, and that were refused. */
  worked: number;
  failed: number;
  /** How far the log was at the computer's last offer. */
  offered: number;
  /** How often each position has come up. */
  seen: Record<string, number>;
}

export function startNotes(me: Color): Notes {
  const pieces = new Array<Known | null>(64).fill(null);
  for (const home of ['w', 'b'] as const)
    for (let place = 0; place < SPLIT_SIZE; place++)
      pieces[homeSquare(home, place)] = { home, place, worth: null, above: 0 };
  return {
    me,
    read: 0,
    pieces,
    found: [],
    refused: [],
    theirs: 0,
    worked: 0,
    failed: 0,
    offered: -99,
    seen: {},
  };
}

/** A position as the repetition rule sees it. */
export const positionKey = (fen: string) => fen.split(' ').slice(0, 4).join(' ');

/**
 * Brings the notes up to date after something happened. `view` is the game as the computer may
 * see it; `paid` is what the computer has just offered as a bribe.
 */
export function takeNotes(notes: Notes, view: MadView, paid = 0): void {
  const { me, pieces } = notes;
  /** A piece came over to the computer or was captured by it: now it knows the worth. */
  const reveal = (k: Known | null) => {
    if (k && k.home !== me && k.worth === null && view.gain)
      notes.found.push({ place: k.place, worth: view.gain.coins });
  };
  const fresh = view.log.slice(notes.read);
  for (const e of fresh) {
    if (e.t === 'move') {
      const { from, to, captured, ep, castle } = e.move;
      if (captured) {
        const at = ep ? to - 8 * (e.by === 'w' ? 1 : -1) : to;
        if (e.by === me) reveal(pieces[at]!);
        else notes.theirs += pieces[at]?.worth ?? 0;
        pieces[at] = null;
      }
      pieces[to] = pieces[from]!;
      pieces[from] = null;
      if (castle) {
        const [rookFrom, rookTo] = to > from ? [from + 3, from + 1] : [from - 4, from - 1];
        pieces[rookTo] = pieces[rookFrom]!;
        pieces[rookFrom] = null;
      }
    } else if (e.t === 'bribe') {
      const k = pieces[e.sq];
      if (e.by !== me) notes.theirs -= e.ok ? (k?.worth ?? MIN_WORTH) : MIN_WORTH * 2;
      else if (e.ok) {
        reveal(k!);
        notes.worked++;
      } else {
        // It was either worth more than the bribe, or not frustrated yet.
        if (k) k.above = Math.max(k.above, bribeReach(view.moved[e.sq]!, paid));
        notes.failed++;
      }
    } else if (e.t === 'buy') {
      const type = Math.abs(e.piece);
      if (e.ok) {
        notes.theirs += e.by === me ? e.coins : -e.coins;
        if (e.by === me) reveal(pieces[e.sq]!);
      } else if (e.by === me) notes.refused[type] = Math.max(notes.refused[type] ?? 0, e.coins);
      if (e.by === me) notes.offered = view.log.length;
    } else if (e.t === 'break' && e.by !== me) notes.theirs -= BREAK_COST;
  }
  notes.read = view.log.length;
  // The computer always knows its own pieces.
  view.worth.forEach((worth, sq) => {
    const k = pieces[sq];
    if (k && worth !== null) {
      k.worth = worth;
      k.above = 0;
    }
  });
  if (fresh.some((e) => e.t !== 'donate')) {
    const key = positionKey(view.fen);
    notes.seen[key] = (notes.seen[key] ?? 0) + 1;
  }
}

/** The most a piece can be worth for a bribe of `coins` to work after `moved` moves. */
export const bribeReach = (moved: number, coins: number) => Math.min(coins, moved * PATIENCE - 1);

/** How well the computer guesses. */
export type Skill =
  /** Misjudges every piece, differently each time it looks. */
  | 'wild'
  /** Knows how people usually split their coins. */
  | 'typical'
  /** Also learns from every worth that comes out during the game. */
  | 'learning';

export interface Belief {
  /** How likely the piece on `sq` is to take a bribe of `coins`. */
  chance(sq: number, coins: number): number;
  /** The likely worth of the piece on `sq`. */
  worth(sq: number): number;
  /** What the other player probably has in storage. */
  storage: number;
}

/** A split someone might have made. */
function imagine(rng: Rng): number[] {
  const pick = rng();
  if (pick > 0.7) return randomSplit(rng);
  const base = pick < 0.3 ? SPLITS.balanced : pick < 0.5 ? SPLITS.loyal : SPLITS.saver;
  // Many people start from a ready-made split and then change a few pieces.
  if (rng() < 0.4) return base;
  return base.map((n) =>
    n === 0 || rng() < 0.6 ? n : Math.max(MIN_WORTH, Math.round(n * (0.5 + rng() * 1.5))),
  );
}

/** Weighs many splits the other player could have made against what the notes say. */
export function believe(view: MadView, notes: Notes, skill: Skill, rng: Rng): Belief {
  const learns = skill === 'learning';
  const off = Array.from({ length: SPLIT_SIZE }, () => (skill === 'wild' ? 0.25 + rng() * 1.5 : 1));
  const samples = Array.from({ length: learns ? 600 : 200 }, () => {
    const split = imagine(rng).map((n, i) => Math.round(n * off[i]!));
    let weight = 1;
    if (learns) {
      for (const f of notes.found) {
        const spread = 1.5 + 0.15 * f.worth;
        weight *= 0.01 + Math.exp(-(((split[f.place]! - f.worth) / spread) ** 2) / 2);
      }
      // A piece that refused a bribe is worth more than it reached, unless it got a donation.
      for (const k of notes.pieces)
        if (k && k.home !== notes.me && k.worth === null && split[k.place]! <= k.above)
          weight *= 0.15;
    }
    return { split, weight };
  });
  // Refusals are a sign that the other player donates to pieces at risk.
  const trust = learns ? (3 + notes.worked) / (3 + notes.worked + 1.5 * notes.failed) : 1;
  const total = samples.reduce((sum, s) => sum + s.weight, 0);
  const mean = (of: (split: number[]) => number) =>
    samples.reduce((sum, s) => sum + of(s.split) * s.weight, 0) / total;
  const theirs = (sq: number) => {
    const p = view.board[sq]!;
    return sideOf(p) === (notes.me === 'w' ? -1 : 1) ? notes.pieces[sq]! : null;
  };
  return {
    chance(sq, coins) {
      const k = theirs(sq);
      if (!k) return 0;
      const reach = bribeReach(view.moved[sq]!, coins);
      if (reach < MIN_WORTH || reach <= k.above) return 0;
      // A piece it once owned: the worth is known, unless coins were added since.
      if (k.worth !== null) return reach >= k.worth ? 0.9 * trust : 0;
      return (
        0.95 *
        trust *
        mean((split) => (split[k.place]! > k.above && split[k.place]! <= reach ? 1 : 0))
      );
    },
    worth(sq) {
      const k = theirs(sq);
      if (!k) return 0;
      return k.worth ?? Math.max(k.above + 1, Math.round(mean((split) => split[k.place]!)));
    },
    storage: Math.max(
      0,
      Math.round(COINS - mean((split) => split.reduce((a, b) => a + b, 0)) + notes.theirs),
    ),
  };
}
