/**
 * The computer player of Madness Chess.
 *
 * `think` gets the same view of the game a human opponent would have, plus its own notes. The
 * other player's coins, storage and frustration are not in there, so it can only guess them.
 *
 * The chess engine looks for the best move. Every other action is then tried out on the board
 * and compared with that move, counting what the coins are worth.
 */
import { Chess, KING, PAWN, sideOf, type Move } from '@frontier/shared/chess';
import {
  BREAK_COST,
  MAX_BREAKS,
  MIN_WORTH,
  PATIENCE,
  reach,
  toolSquares,
  type MadAct,
  type MadView,
} from '@frontier/shared/madness-chess';
import { LEVEL_INFO, lookAhead, MATE, rankMoves, VALUE, type Level, type Ranked } from '../ai';
import { believe, bribeReach, positionKey, type Belief, type Notes, type Skill } from './notes';

type Rng = () => number;

interface Plan {
  skill: Skill;
  /** How often it does something on a whim, good or bad. */
  whim: number;
  /** How often it notices that a piece of its own could be bribed. */
  care: number;
  /** It also avoids moves that leave pieces open to a bribe. */
  wary: boolean;
  /** It only bribes when it is at least this sure. */
  sure: number;
  /** How keen it is to sell. */
  greed: number;
}

export const PLANS: Record<Level, Plan> = {
  easy: { skill: 'wild', whim: 0.14, care: 0.2, wary: false, sure: 0.35, greed: 1.8 },
  normal: { skill: 'typical', whim: 0.04, care: 0.6, wary: false, sure: 0.3, greed: 1.3 },
  difficult: { skill: 'learning', whim: 0, care: 1, wary: false, sure: 0.4, greed: 1 },
  hell: { skill: 'learning', whim: 0, care: 1, wary: true, sure: 0.45, greed: 1 },
};

/** How much better than its best move something must be, in centipawns, to be worth doing. */
const MARGIN = 25;
/**
 * Breaking a square is seldom the very best thing to do, but a game without it would be dull. So
 * now and then a computer with coins to spare is content with a little less.
 */
const SHOW = { chance: 0.12, coins: 45, bonus: 90 };
/** Rage comes once, so it waits for something good. */
const RAGE_MARGIN = 170;
/** Log entries between two offers, so it doesn't nag. */
const OFFER_REST = 9;

/** What a storage of `coins` is worth in centipawns: the first coins matter most. */
const purse = (coins: number) => 600 * (1 - Math.exp(-Math.max(0, coins) / 120));

/** What people ask for a piece, more or less, in coins. */
const asking = (piece: number) => VALUE[Math.abs(piece)]! / 6;

interface Idea {
  acts: MadAct[];
  /** Centipawns better than the best chess move. */
  gain: number;
  /** The position it leads to, with the other player to move, for spotting pieces at risk. */
  after: Chess;
  /** The chess moves it makes. */
  moves: Move[];
  spent: number;
}

const actOf = (m: Move, rage = false): MadAct => ({
  a: 'move',
  from: m.from,
  to: m.to,
  promo: m.promo,
  ...(rage ? { rage } : {}),
});

const after = (fen: string, change: (chess: Chess) => void): Chess => {
  const chess = new Chess(fen);
  change(chess);
  return chess;
};

/** One of the computer's own pieces that would take a bribe and can be reached. */
interface Risk {
  /** Where it stands before the moves. */
  sq: number;
  /** Coins it needs to calm down. */
  short: number;
  /** What leaving it like this costs on average, in centipawns. */
  cost: number;
}

/**
 * Pieces the other player could bribe in `chess`, reached by `moves`, where they are to move and
 * have about `budget` coins.
 */
function risks(chess: Chess, view: MadView, budget: number, moves: readonly Move[] = []): Risk[] {
  const near = reach(chess);
  const out: Risk[] = [];
  for (let sq = 0; sq < 64; sq++) {
    const p = chess.board[sq]!;
    if (sideOf(p) !== -chess.side || Math.abs(p) === KING || !near.has(sq)) continue;
    let from = sq;
    let steps = 0;
    for (const m of [...moves].reverse()) {
      if (m.to !== from) continue;
      from = m.from;
      steps++;
    }
    const worth = view.worth[from];
    // Just bribed or bought, so it has not moved yet; or a rook that castled.
    if (typeof worth !== 'number') continue;
    const moved = view.moved[from]! + steps;
    const short = moved * PATIENCE - worth;
    if (short <= 0) continue;
    // The more it has moved, the more likely the other player is to try.
    const odds = Math.min(0.5, 0.1 * moved) * (worth > budget ? 0.25 : 1);
    out.push({ sq: from, short, cost: 2 * VALUE[Math.abs(p)]! * odds });
  }
  return out.sort((a, b) => b.cost - a.cost);
}

/** Moves this much worse than the best one, in centipawns, get no exact score. */
const CUT = 160;
/** The most that being open to a bribe can count against a move: less than `CUT`. */
const MOST_WARY = 150;

/** How much the bribes that `chess` leaves open are worth avoiding, in centipawns. */
function exposure(
  chess: Chess,
  view: MadView,
  budget: number,
  moves: readonly Move[],
  spent = 0,
): number {
  const open = risks(chess, view, budget, moves);
  const left = view.storage - spent;
  // One of them can be calmed down with a donation in the same turn.
  let price = 0;
  const calm = view.donated ? -1 : open.findIndex((r) => r.short <= left);
  if (calm >= 0) {
    const [r] = open.splice(calm, 1);
    price = Math.min(r!.cost, purse(left) - purse(left - r!.short));
  }
  // The other player can bribe only one piece in a turn.
  return Math.min(MOST_WARY, price + (open[0]?.cost ?? 0));
}

/** What to do about an offer for one of the computer's pieces. */
function answer(view: MadView, notes: Notes, level: Level, rng: Rng, deadline: number): MadAct {
  const { sq, coins } = view.offer!;
  const plan = PLANS[level];
  const depth = Math.min(3, LEVEL_INFO[level].depth);
  const now = new Chess(view.fen);
  const sold = after(view.fen, (c) => {
    c.convert(sq);
    c.pass();
  });
  let keep = 0;
  let sell = 0;
  for (let d = 0; d <= depth; d++) {
    // The other player moves on after a no; after a yes it is the computer's turn.
    const a = lookAhead(now, d, deadline);
    const b = lookAhead(sold, d, deadline);
    if (a === null || b === null) break;
    keep = -a;
    sell = b;
  }
  // It could be bribed away for less.
  const budget = believe(view, notes, plan.skill, rng).storage;
  const risk = risks(now, view, budget).find((r) => r.sq === sq);
  if (risk) keep -= risk.cost;
  // Their coins are gone too, which is worth something.
  const price = purse(view.storage + coins) - purse(view.storage) + coins * 1.5;
  const mood = (rng() - 0.5) * 2 * LEVEL_INFO[level].noise;
  const lost = sell < MATE / -2 && keep > MATE / -2;
  return { a: 'answer', yes: !lost && sell + price * plan.greed + mood > keep + MARGIN };
}

/**
 * What the computer does next: one or more actions to do in this order. After an offer it is
 * asked again once the other player has answered.
 */
export function think(
  view: MadView,
  notes: Notes,
  level: Level,
  rng: Rng = Math.random,
  /** For tests and simulations: how long to think, in milliseconds. */
  ms: number = LEVEL_INFO[level].ms,
): MadAct[] {
  const start = performance.now();
  if (view.offer) return [answer(view, notes, level, rng, start + ms)];

  const info = LEVEL_INFO[level];
  const plan = PLANS[level];
  const chess = new Chess(view.fen);
  const belief = believe(view, notes, plan.skill, rng);
  const ranks = rankMoves(chess, info.depth, start + ms * 0.55, info.noise > 0 ? Infinity : CUT);
  const first = chess.moves()[0];
  if (!first) return [];
  const list: Ranked[] = ranks[ranks.length - 1] ?? [{ m: first, v: 0 }];
  /** The best score at each depth, to compare other ideas with. */
  const best = ranks.map((r) => Math.max(...r.map((x) => x.v)));
  const top = Math.max(...list.map((x) => x.v));

  // ── The best chess move, money included ──
  const judged = list.map(({ m, v }) => {
    if (v > MATE / 2) return { m, v };
    // Moves that are clearly worse have no exact score, so they only count if they save a draw.
    const good = info.noise > 0 || v > top - CUT;
    chess.make(m);
    const times = notes.seen[positionKey(chess.fen())] ?? 0;
    const open = plan.wary && good ? exposure(chess, view, belief.storage, [m]) : 0;
    chess.unmake();
    // The third time is a draw. While it is ahead, it avoids even the second.
    if (times > 1) return { m, v: 0 };
    if (!good || v < MATE / -2) return { m, v };
    if (times > 0 && v > 0) v = Math.max(0, v - 60);
    if (info.noise > 0) v += (rng() - 0.5) * 2 * info.noise;
    if (m.captured && !m.ep) v += 3 * belief.worth(m.to);
    return { m, v: v - open };
  });
  const pick = judged.reduce((a, b) => (b.v > a.v ? b : a));
  const played = after(view.fen, (c) => c.make(pick.m));
  let idea: Idea = {
    acts: [actOf(pick.m)],
    gain: Math.min(0, pick.v - top),
    after: played,
    moves: [pick.m],
    spent: 0,
  };
  const winning = pick.v > MATE / 2;

  if (!view.raging && !winning) {
    /** How much better than the best move a position is, as deep as there is time for. */
    const gainOf = (pos: Chess, until: number): number => {
      let gain = -MATE;
      for (let d = 0; d < best.length; d++) {
        const v = lookAhead(pos, d, d === 0 ? Infinity : until);
        if (v === null) break;
        gain = -v - best[d]!;
      }
      return gain;
    };
    const ideas: Idea[] = [];
    if (!view.check) {
      ideas.push(...bribes(view, plan, belief, gainOf, start + ms * 0.75));
      const smashes = breaks(view, gainOf, start + ms * 0.85);
      if (view.storage >= SHOW.coins && rng() < SHOW.chance)
        for (const i of smashes) i.gain += SHOW.bonus * (0.6 + 0.8 * rng());
      ideas.push(...smashes);
    }
    ideas.push(...rages(view, judged, gainOf, start + ms));

    if (rng() < plan.whim && ideas.length > 0) {
      idea = ideas[Math.floor(rng() * ideas.length)]!;
    } else {
      for (const i of ideas) {
        if (plan.wary) i.gain -= exposure(i.after, view, belief.storage, i.moves, i.spent);
        const needs = i.acts.length > 1 ? RAGE_MARGIN : MARGIN;
        if (i.gain > needs && i.gain > idea.gain + needs) idea = i;
      }
      const offer = view.check ? null : offers(view, notes, belief, gainOf, rng, start + ms * 1.1);
      // Asking costs nothing, and it can still do this when the answer is no.
      if (offer) return [offer];
    }
  }

  // ── Calm down a piece that could be bribed next turn ──
  if (!view.donated && !winning && rng() < plan.care) {
    const left = view.storage - idea.spent;
    const risk = risks(idea.after, view, belief.storage, idea.moves).find(
      (r) => r.short <= left && purse(left) - purse(left - r.short) < r.cost,
    );
    if (risk) {
      const spare = Math.min(left - risk.short, Math.floor(rng() * 4));
      return [{ a: 'donate', sq: risk.sq, coins: risk.short + spare }, ...idea.acts];
    }
  }
  return idea.acts;
}

type GainOf = (pos: Chess, until: number) => number;

function bribes(view: MadView, plan: Plan, belief: Belief, gainOf: GainOf, until: number): Idea[] {
  const refused = after(view.fen, (c) => c.pass());
  const targets = toolSquares(new Chess(view.fen), 'bribe')
    .map((sq) => ({ sq, odds: belief.chance(sq, view.storage) }))
    .filter((t) => t.odds >= plan.sure)
    .sort((a, b) => value(view, b.sq) * b.odds - value(view, a.sq) * a.odds)
    .slice(0, 5);
  if (!targets.length) return [];
  const failed = gainOf(refused, until);
  return targets.map(({ sq }) => {
    const won = after(view.fen, (c) => {
      c.convert(sq);
      c.pass();
    });
    const works = gainOf(won, until);
    let best = { coins: MIN_WORTH, gain: -MATE };
    const most = bribeReach(view.moved[sq]!, view.storage);
    for (let coins = MIN_WORTH; coins <= most; coins++) {
      const odds = belief.chance(sq, coins);
      if (odds < plan.sure) continue;
      const cost = purse(view.storage) - purse(view.storage - coins);
      const gain = odds * works + (1 - odds) * failed - cost;
      if (gain > best.gain) best = { coins, gain };
    }
    return {
      acts: [{ a: 'bribe', sq, coins: best.coins }],
      gain: best.gain,
      after: won,
      moves: [],
      spent: best.coins,
    };
  });
}

const value = (view: MadView, sq: number) => VALUE[Math.abs(view.board[sq]!)]!;

function breaks(view: MadView, gainOf: GainOf, until: number): Idea[] {
  if (view.breaks[view.me] >= MAX_BREAKS || view.storage < BREAK_COST) return [];
  const cost = purse(view.storage) - purse(view.storage - BREAK_COST);
  const broken = (sq: number) =>
    after(view.fen, (c) => {
      c.smash(sq);
      c.pass();
    });
  return toolSquares(new Chess(view.fen), 'break')
    .map((sq) => ({ sq, quick: gainOf(broken(sq), 0) }))
    .sort((a, b) => b.quick - a.quick)
    .slice(0, 4)
    .map(({ sq }) => {
      const pos = broken(sq);
      return {
        acts: [{ a: 'break', sq }],
        gain: gainOf(pos, until) - cost,
        after: pos,
        moves: [],
        spent: BREAK_COST,
      };
    });
}

/** Two moves in one turn. The first must not give check. */
function rages(view: MadView, judged: Ranked[], gainOf: GainOf, until: number): Idea[] {
  if (view.rage[view.me] !== 'ready') return [];
  const pairs: { a: Move; b: Move; quick: number }[] = [];
  const firsts = [...judged].sort((x, y) => y.v - x.v);
  for (const { m: a } of firsts) {
    if (performance.now() > until && pairs.length > 0) break;
    const mid = after(view.fen, (c) => c.make(a));
    if (mid.inCheck()) continue;
    mid.moveAgain();
    for (const b of mid.moves()) {
      mid.make(b);
      const quick = gainOf(mid, 0);
      mid.unmake();
      pairs.push({ a, b, quick });
    }
  }
  return pairs
    .sort((x, y) => y.quick - x.quick)
    .slice(0, 4)
    .map(({ a, b }) => {
      const pos = after(view.fen, (c) => {
        c.make(a);
        c.moveAgain();
        c.make(b);
      });
      return {
        acts: [actOf(a, true), actOf(b)],
        gain: gainOf(pos, until),
        after: pos,
        moves: [a, b],
        spent: 0,
      };
    });
}

/** An offer for an enemy piece, now and then, if the piece would be worth the price. */
function offers(
  view: MadView,
  notes: Notes,
  belief: Belief,
  gainOf: GainOf,
  rng: Rng,
  until: number,
): MadAct | null {
  const rested = view.log.length >= notes.offered + OFFER_REST && view.log.length >= 6;
  if (view.offered || !rested || rng() < 0.6) return null;
  let best: { sq: number; coins: number; gain: number } | null = null;
  const targets = toolSquares(new Chess(view.fen), 'offer')
    .filter((sq) => Math.abs(view.board[sq]!) !== PAWN || view.storage < 60)
    .sort((a, b) => value(view, b) - value(view, a));
  for (const sq of targets) {
    const piece = view.board[sq]!;
    const fair = asking(piece);
    // Not again for a price they have already turned down.
    const least = Math.max(belief.worth(sq), (notes.refused[Math.abs(piece)] ?? 0) * 1.2);
    const most = Math.floor(view.storage * 0.85);
    if (least + 1 > most) continue;
    let bought: number | null = null;
    for (let coins = Math.ceil(least + 1); coins <= most; coins += 3) {
      const odds = 1 / (1 + Math.exp((fair * 1.2 - coins) / (fair * 0.2)));
      if (odds < 0.15) continue;
      bought ??= gainOf(
        after(view.fen, (c) => {
          c.convert(sq);
          c.pass();
        }),
        until,
      );
      const cost = purse(view.storage) - purse(view.storage - coins) + coins * 1.5;
      const gain = odds * (bought - cost);
      if (bought - cost > MARGIN && gain > (best?.gain ?? 0)) best = { sq, coins, gain };
    }
  }
  return best && { a: 'offer', sq: best.sq, coins: best.coins };
}
