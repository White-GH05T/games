import { cleanName } from '@frontier/shared/rooms';
import { COLORS } from './art';
import { makeBoard, MAX_PLAYERS, MIN_PLAYERS, type Point } from './board';
import { MAD_LEVELS, POWERS, TASKS, type MadLevel, type PowerId, type TaskKind } from './powers';
import {
  COINS_EACH,
  type Effect,
  type MadEvent,
  type MadMove,
  type MadPhase,
  type MadPlayer,
  type MadState,
  type Task,
} from './sim';

/**
 * Checks games and moves that come from storage or from another device before they reach the
 * table, so that damaged or made-up ones are turned away instead of breaking the game.
 */

type Loose = Record<string, unknown>;
const isObject = (v: unknown): v is Loose => typeof v === 'object' && v !== null;
const isInt = (v: unknown, lo: number, hi: number): v is number =>
  Number.isInteger(v) && (v as number) >= lo && (v as number) <= hi;
const isNumber = (v: unknown, most: number): v is number =>
  typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= most;
const isPower = (v: unknown): v is PowerId => typeof v === 'string' && Object.hasOwn(POWERS, v);
/** No board reaches further than this from its centre. */
const FAR = 700;

/** Reads every item of a list, or gives up on the whole list. */
function readList<T>(v: unknown, most: number, read: (item: unknown) => T | null): T[] | null {
  if (!Array.isArray(v) || v.length > most) return null;
  const out: T[] = [];
  for (const item of v) {
    const r = read(item);
    if (r === null) return null;
    out.push(r);
  }
  return out;
}

const readPoint = (v: unknown): Point | null =>
  isObject(v) && isNumber(v.x, FAR) && isNumber(v.y, FAR) ? { x: v.x, y: v.y } : null;

function readPlayer(v: unknown): MadPlayer | null {
  if (!isObject(v) || !isInt(v.color, 0, COLORS.length - 1)) return null;
  const name = cleanName(v.name);
  return name ? { name, color: v.color, computer: v.computer === true } : null;
}

export function readMadState(v: unknown): MadState | null {
  if (!isObject(v) || v.v !== 1 || !MAD_LEVELS.includes(v.level as MadLevel)) return null;
  const players = readList(v.players, MAX_PLAYERS, readPlayer);
  if (!players || players.length < MIN_PLAYERS) return null;
  const n = players.length;
  if (new Set(players.map((p) => p.color)).size !== n) return null;
  const pockets = makeBoard(n).pockets.length;
  const coins = COINS_EACH[n]! * n;
  const coin = (c: unknown) => (isInt(c, 1, coins) ? c : null);

  const effect = (e: unknown): Effect | null => {
    if (!isObject(e) || !isPower(e.power) || !isInt(e.left, 1, 99)) return null;
    if (e.seat !== null && !isInt(e.seat, 0, n - 1)) return null;
    const out: Effect = { power: e.power, seat: e.seat, left: e.left };
    // What a power needs to know must be there.
    if (e.power === 'stones' || e.power === 'trap') {
      const spots = readList(e.spots, 3, readPoint);
      if (!spots) return null;
      out.spots = spots;
    } else if (e.power === 'ghost') {
      const list = readList(e.coins, 2, coin);
      if (!list) return null;
      out.coins = list;
    } else if (e.power === 'lid') {
      if (!isInt(e.pocket, 0, pockets - 1)) return null;
      out.pocket = e.pocket;
    } else if (e.power === 'wind') {
      if (!isNumber(e.angle, 10)) return null;
      out.angle = e.angle;
    }
    return out;
  };
  const task = (t: unknown): Task | null => {
    if (!isObject(t) || typeof t.kind !== 'string' || !Object.hasOwn(TASKS, t.kind)) return null;
    if (!isInt(t.coin, 1, coins) || !isInt(t.left, 0, 99)) return null;
    const flagged = t.kind === 'corner';
    if (flagged && !isInt(t.pocket, 0, pockets - 1)) return null;
    return {
      kind: t.kind as TaskKind,
      coin: t.coin,
      pocket: flagged ? (t.pocket as number) : null,
      left: t.left,
    };
  };
  const disc = (d: unknown): [number, number, number] | null =>
    Array.isArray(d) && isNumber(d[0], FAR) && isNumber(d[1], FAR)
      ? [d[0], d[1], d[2] ? 1 : 0]
      : null;

  const effects = readList(v.effects, 60, effect);
  const tasks = readList(v.tasks, 20, task);
  const lives = readList(v.lives, n, (l) => (isInt(l, 0, 999) ? l : null));
  const offer = readList(v.offer, 3, (p) => (isPower(p) ? p : null));
  const discs = readList(v.discs, coins + 2, disc);
  if (!effects || !tasks || lives?.length !== n || !offer || discs?.length !== coins + 2)
    return null;
  const phase = v.phase as MadPhase;
  if (!['aim', 'choose', 'corner', 'over'].includes(phase)) return null;
  // A choice needs cards to choose from, and a finished game a winner.
  if (phase === 'choose' && offer.length === 0) return null;
  const winner = phase === 'over' ? v.winner : null;
  if (winner !== null && !isInt(winner, 0, n - 1)) return null;
  if (!isInt(v.seed, 1, 2147483646) || !isInt(v.turn, 0, n - 1) || !isInt(v.turns, 0, 1e6))
    return null;
  return {
    v: 1,
    players,
    level: v.level as MadLevel,
    seed: v.seed,
    turn: v.turn,
    turns: v.turns,
    phase,
    offer,
    keep: v.keep === true,
    winner,
    lives,
    effects,
    tasks,
    discs,
  };
}

export function readMove(v: unknown): MadMove | null {
  if (!isObject(v)) return null;
  if (v.t === 'pick') return isInt(v.i, 0, 2) ? { t: 'pick', i: v.i } : null;
  if (v.t === 'cover')
    return isInt(v.pocket, 0, MAX_PLAYERS - 1) ? { t: 'cover', pocket: v.pocket } : null;
  if (v.t !== 'shot') return null;
  return isNumber(v.s, 300) && isNumber(v.angle, 10) && isNumber(v.speed, 4000)
    ? { t: 'shot', s: v.s, angle: v.angle, speed: v.speed }
    : null;
}

/** What happened in a move, for a table that ends up as `after`. */
export function readEvents(v: unknown, after: MadState): MadEvent[] {
  const seat = (s: unknown) => (isInt(s, 0, after.players.length - 1) ? s : null);
  const coin = (c: unknown) => (isInt(c, 0, after.discs.length - 2) ? c : null);
  const pockets = makeBoard(after.players.length).pockets.length;
  return (Array.isArray(v) ? v.slice(0, 8) : []).flatMap((e: unknown): MadEvent[] => {
    if (!isObject(e)) return [];
    if (e.t === 'say' && typeof e.text === 'string')
      return [{ t: 'say', text: e.text.slice(0, 220) }];
    if (e.t === 'power' && isPower(e.power))
      return [{ t: 'power', power: e.power, by: seat(e.by), on: seat(e.on) }];
    if (e.t === 'back') {
      const coins = readList(e.coins, after.discs.length, coin);
      return coins ? [{ t: 'back', coins }] : [];
    }
    if (e.t === 'lucky' && coin(e.coin) !== null && isInt(e.pocket, 0, pockets - 1))
      return [{ t: 'lucky', coin: e.coin as number, pocket: e.pocket }];
    return [];
  });
}
