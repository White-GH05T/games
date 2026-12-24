import {
  bump,
  COIN_MASS,
  COIN_R,
  glide,
  STEP,
  STRIKER_MASS,
  STRIKER_R,
  WALL_RESTITUTION,
  type Body,
} from '../physics';
import {
  depthOf,
  LINE_OFFSET,
  makeBoard,
  onLine,
  POCKET_R,
  type Board,
  type Point,
  type Wall,
} from './board';
import {
  MAD_LEVEL_INFO,
  POWER_IDS,
  POWERS,
  SURPRISES,
  TASKS,
  type MadLevel,
  type PowerId,
  type Rarity,
  type TaskKind,
} from './powers';

/** Owners of the discs that belong to nobody. */
export const STRIKER = -1;
export const CROWN = -2;

export interface MadDisc extends Body {
  id: number;
  /** The player whose coin it is, or STRIKER or CROWN. */
  owner: number;
  off: boolean;
}

export interface MadPlayer {
  name: string;
  /** Index into the palette of coin colours. */
  color: number;
  computer: boolean;
}

/** Something a power has left behind. */
export interface Effect {
  power: PowerId;
  /** The one player it is for; null if it lies on the board for everyone. */
  seat: number | null;
  /** Shots left (powers for yourself) or turns left (all others). */
  left: number;
  /** Stones, or the trapdoor. */
  spots?: Point[];
  /** The covered corner. */
  pocket?: number;
  /** Ghost coins. */
  coins?: number[];
  /** Which way the wind blows. */
  angle?: number;
}

export interface Task {
  kind: TaskKind;
  coin: number;
  /** The flagged corner, for that task. */
  pocket: number | null;
  /** Turns until it moves to another coin. */
  left: number;
}

export type MadPhase = 'aim' | 'moving' | 'choose' | 'corner' | 'over';

export type MadEvent =
  /** Coins were put back near the centre. */
  | { t: 'back'; coins: number[] }
  /** A coin drops into a pocket by itself. */
  | { t: 'lucky'; coin: number; pocket: number }
  | { t: 'power'; power: PowerId; by: number | null; on: number | null }
  | { t: 'say'; text: string; big?: boolean };

export interface Drop {
  disc: MadDisc;
  /** Index into the pockets; the trapdoor comes after the corners. */
  pocket: number;
}

/** What the discs move in during one shot. */
export interface World {
  board: Board;
  pockets: Point[];
  stones: Point[];
  ghosts: readonly number[];
  grip: number;
  wind: Point | null;
  /** The player whose coins the pockets in `pulls` pull in. */
  magnet: number | null;
  pulls: Point[];
  /** Seconds since the shot. */
  time: number;
  /** The striker has touched a wall; the striker has touched a coin; it did so off a wall. */
  wall: boolean;
  hit: boolean;
  banked: boolean;
}

export const STONE_R = 21;
export const COINS_EACH: Record<number, number> = { 2: 10, 3: 8, 4: 7, 5: 7, 6: 6, 7: 5, 8: 5 };
const GIANT = { r: 29, m: 34 };
const TINY = { r: 15, m: 6.5 };
const WIND = 420;
/** The magnet and the wind die down, so that every shot comes to an end. */
const MAGNET_TIME = 3;
const WIND_TIME = 6;
export const LONGEST_SHOT = 14;
const TASK_TURNS = 2;

export interface MadShot {
  /** Place on the shooter's line. */
  s: number;
  /** Direction on the board, radians. */
  angle: number;
  speed: number;
}

/** Everything a player can do. */
export type MadMove =
  ({ t: 'shot' } & MadShot) | { t: 'pick'; i: number } | { t: 'cover'; pocket: number };

/** A game that can be stored and picked up again. */
export interface MadState {
  v: 1;
  players: MadPlayer[];
  level: MadLevel;
  seed: number;
  turn: number;
  turns: number;
  /** Never `moving`: a shot is stored once it has ended. */
  phase: MadPhase;
  offer: PowerId[];
  /** The shooter goes on after picking a power. */
  keep: boolean;
  winner: number | null;
  lives: number[];
  effects: Effect[];
  tasks: Task[];
  /** Per disc: x, y, and 1 if it is off the board. */
  discs: [number, number, number][];
}

const moving = (d: MadDisc) => !d.off && (d.vx !== 0 || d.vy !== 0);

export const atRest = (discs: readonly MadDisc[]) => !discs.some(moving);

/** Moves everything on by `dt` and returns what fell into a pocket. */
export function advance(discs: readonly MadDisc[], world: World, dt = STEP): Drop[] {
  const live: MadDisc[] = [];
  for (const d of discs) if (!d.off) live.push(d);
  const drops: Drop[] = [];
  world.time += dt;
  if (world.time > LONGEST_SHOT) for (const d of live) d.vx = d.vy = 0;

  for (const d of live) {
    if (d.vx === 0 && d.vy === 0) continue;
    if (world.wind && world.time < WIND_TIME) {
      d.vx += world.wind.x * dt;
      d.vy += world.wind.y * dt;
    }
    if (world.magnet === d.owner && world.time < MAGNET_TIME) pull(d, world.pulls, dt);
    glide(d, dt, world.grip);
  }

  for (let i = 0; i < live.length; i++) {
    const a = live[i]!;
    const still = a.vx === 0 && a.vy === 0;
    for (let j = i + 1; j < live.length; j++) {
      const b = live[j]!;
      if (still && b.vx === 0 && b.vy === 0) continue;
      const striker = a.owner === STRIKER ? a : b.owner === STRIKER ? b : null;
      if (striker && world.ghosts.includes(striker === a ? b.id : a.id)) continue;
      if (bump(a, b) && striker && !world.hit) {
        world.hit = true;
        world.banked = world.wall;
      }
    }
  }

  for (const d of live) {
    for (const s of world.stones) {
      const dx = d.x - s.x;
      const dy = d.y - s.y;
      const dist = Math.hypot(dx, dy);
      if (dist >= d.r + STONE_R || dist === 0) continue;
      const nx = dx / dist;
      const ny = dy / dist;
      d.x = s.x + nx * (d.r + STONE_R);
      d.y = s.y + ny * (d.r + STONE_R);
      bounce(d, nx, ny);
    }
    for (const w of world.board.walls) {
      const over = d.x * w.nx + d.y * w.ny - (w.d - d.r);
      if (over <= 0) continue;
      d.x -= w.nx * over;
      d.y -= w.ny * over;
      if (bounce(d, -w.nx, -w.ny) && d.owner === STRIKER) world.wall = true;
    }
    const pocket = world.pockets.findIndex((p) => Math.hypot(d.x - p.x, d.y - p.y) < POCKET_R);
    if (pocket >= 0) {
      d.off = true;
      drops.push({ disc: d, pocket });
    }
  }
  return drops;
}

/** Turns a disc back from a surface facing (nx, ny). */
function bounce(d: MadDisc, nx: number, ny: number): boolean {
  const v = d.vx * nx + d.vy * ny;
  if (v >= 0) return false;
  d.vx -= (1 + WALL_RESTITUTION) * v * nx;
  d.vy -= (1 + WALL_RESTITUTION) * v * ny;
  return true;
}

function pull(d: MadDisc, pockets: readonly Point[], dt: number) {
  for (const p of pockets) {
    const dx = p.x - d.x;
    const dy = p.y - d.y;
    const dist = Math.hypot(dx, dy);
    if (dist > 170 || dist < 1) continue;
    d.vx += (dx / dist) * 2600 * dt;
    d.vy += (dy / dist) * 2600 * dt;
  }
}

/** The opening pack: the crown in the middle and everybody's coins in rings around it. */
function pack(players: number): MadDisc[] {
  const coin = (id: number, owner: number, x: number, y: number): MadDisc => ({
    id,
    owner,
    x,
    y,
    vx: 0,
    vy: 0,
    r: COIN_R,
    m: COIN_MASS,
    off: false,
  });
  const discs = [coin(0, CROWN, 0, 0)];
  const total = COINS_EACH[players]! * players;
  let id = 1;
  for (const [room, radius] of [
    [6, COIN_R * 2 + 0.5],
    [12, COIN_R * 4 + 1.5],
    [18, COIN_R * 6 + 3],
    [24, COIN_R * 8 + 4.5],
  ] as const) {
    const count = Math.min(room, total - (id - 1));
    for (let i = 0; i < count; i++) {
      const a = Math.PI / 2 + ((i + 0.5) / count) * Math.PI * 2;
      const owner = (id - 1) % players;
      discs.push(coin(id++, owner, Math.cos(a) * radius, Math.sin(a) * radius));
    }
  }
  discs.push({ ...coin(id, STRIKER, 0, 0), r: STRIKER_R, m: STRIKER_MASS });
  return discs;
}

/**
 * A game of Madness Carrom for two to eight players, without anything on screen.
 *
 * - Everyone has their own colour. Pocketing your own coin keeps your turn; the first to
 *   clear their colour wins. Anybody else's coin goes back to the centre.
 * - Pocketing the striker is a foul: your coins from that shot and one more come back.
 * - Some coins carry a task. Whoever completes one picks one of three powers. The crown in the
 *   middle always gives a pick of the rarest ones, and another shot.
 */
export class Madness {
  readonly board: Board;
  readonly discs: MadDisc[];
  readonly striker: MadDisc;
  turn = 0;
  /** Turns played so far, for surprises and tasks. */
  turns = 0;
  phase: MadPhase = 'aim';
  lives: number[];
  effects: Effect[] = [];
  tasks: Task[] = [];
  /** The powers to pick from. */
  offer: PowerId[] = [];
  winner: number | null = null;
  events: MadEvent[] = [];
  world: World;
  private drops: Drop[] = [];
  private keep = false;

  constructor(
    readonly players: readonly MadPlayer[],
    readonly level: MadLevel,
    private seed: number,
    from?: MadState,
  ) {
    this.board = makeBoard(players.length);
    this.discs = pack(players.length);
    this.striker = this.discs.at(-1)!;
    this.lives = players.map(() => 0);
    this.world = this.makeWorld();
    if (from) this.load(from);
    else {
      this.turn = Math.floor(this.random() * players.length);
      this.addTasks();
      this.setLine();
    }
  }

  /** Puts everything as it was when `s` was stored. The players stay the same. */
  load(s: MadState) {
    this.seed = s.seed;
    this.turn = s.turn;
    this.turns = s.turns;
    this.phase = s.phase;
    this.offer = [...s.offer];
    this.keep = s.keep;
    this.winner = s.winner;
    this.lives = [...s.lives];
    this.effects = structuredClone(s.effects);
    this.tasks = structuredClone(s.tasks);
    s.discs.forEach(([x, y, off], i) =>
      Object.assign(this.discs[i]!, { x, y, vx: 0, vy: 0, off: !!off }),
    );
    this.world = this.makeWorld();
    this.setLine();
  }

  /** What to store between shots to carry on later. */
  save(): MadState {
    // Adding 0 turns a -0 into the 0 it is read back as.
    const round = (v: number) => Math.round(v * 100) / 100 + 0;
    return {
      v: 1,
      players: [...this.players],
      level: this.level,
      seed: this.seed,
      turn: this.turn,
      turns: this.turns,
      phase: this.phase,
      offer: [...this.offer],
      keep: this.keep,
      winner: this.winner,
      lives: [...this.lives],
      effects: structuredClone(this.effects),
      tasks: structuredClone(this.tasks),
      discs: this.discs.map((d) => [round(d.x), round(d.y), d.off ? 1 : 0]),
    };
  }

  /** The game's own dice, part of its state, so a stored game goes on the same way. */
  random(): number {
    this.seed = (this.seed * 16807) % 2147483647;
    return this.seed / 2147483647;
  }

  private pick<T>(from: readonly T[]): T {
    return from[Math.floor(this.random() * from.length)]!;
  }

  /** Coins a player still has on the board. */
  left(seat: number): number {
    return this.discs.filter((d) => d.owner === seat && !d.off).length;
  }

  get next(): number {
    return (this.turn + 1) % this.players.length;
  }

  /** Whether a power is at work in this turn. */
  feels(power: PowerId): Effect | undefined {
    return this.effects.find((e) => e.power === power && (e.seat === null || e.seat === this.turn));
  }

  get covered(): number[] {
    return this.effects.flatMap((e) => (e.power === 'lid' ? [e.pocket!] : []));
  }

  private makeWorld(): World {
    const wind = this.feels('wind')?.angle;
    const grip = this.feels('ice') ? 0.32 : 1;
    const pockets = [
      ...this.board.pockets,
      ...this.effects.flatMap((e) => (e.power === 'trap' ? e.spots! : [])),
    ];
    return {
      board: this.board,
      pockets,
      pulls: pockets.filter((_, i) => !this.covered.includes(i)),
      time: 0,
      stones: this.effects.flatMap((e) => (e.power === 'stones' ? e.spots! : [])),
      ghosts: this.effects.flatMap((e) => (e.power === 'ghost' ? e.coins! : [])),
      grip,
      wind:
        wind === undefined
          ? null
          : { x: Math.cos(wind) * WIND * grip, y: Math.sin(wind) * WIND * grip },
      magnet: this.feels('magnet') ? this.turn : null,
      wall: false,
      hit: false,
      banked: false,
    };
  }

  // ── Shooting ───────────────────────────────────────────────────────────────

  /** Puts the striker on the shooter's line, as near the middle as there is room. */
  private setLine() {
    const giant = this.feels('giant') !== undefined;
    const tiny = this.feels('tiny') !== undefined;
    const size = giant === tiny ? { r: STRIKER_R, m: STRIKER_MASS } : giant ? GIANT : TINY;
    Object.assign(this.striker, size, { off: false, vx: 0, vy: 0 });
    const { half } = this.board.seats[this.turn]!;
    let s = 0;
    for (let d = 0; d <= half; d += 4) {
      const free = [d, -d].find((c) => !this.blockedAt(c));
      if (free === undefined) continue;
      s = free;
      break;
    }
    this.place(s);
  }

  place(s: number) {
    const line = this.board.seats[this.turn]!;
    Object.assign(this.striker, onLine(line, Math.max(-line.half, Math.min(line.half, s))));
  }

  /** Where on the line the striker is. */
  get lineAt(): number {
    const { right } = this.board.seats[this.turn]!;
    return this.striker.x * right.x + this.striker.y * right.y;
  }

  /** A striker there would lie on something. */
  blockedAt(s: number): boolean {
    const p = onLine(this.board.seats[this.turn]!, s);
    const r = this.striker.r;
    const { ghosts, stones, pockets } = this.world;
    return (
      this.discs.some(
        (d) =>
          d.owner !== STRIKER &&
          !d.off &&
          !ghosts.includes(d.id) &&
          Math.hypot(d.x - p.x, d.y - p.y) < d.r + r,
      ) ||
      stones.some((q) => Math.hypot(q.x - p.x, q.y - p.y) < STONE_R + r) ||
      pockets.some((q) => Math.hypot(q.x - p.x, q.y - p.y) < POCKET_R + 2)
    );
  }

  /** Where the striker would go: up to the first coin or stone, off two walls at most. */
  trace(angle: number): { points: Point[]; coin: { from: Point; to: Point } | null } {
    const { r } = this.striker;
    const { ghosts, stones } = this.world;
    const targets = [
      ...this.discs.filter((d) => d.owner !== STRIKER && !d.off && !ghosts.includes(d.id)),
      ...stones.map((p) => ({ ...p, r: STONE_R, id: -1 })),
    ];
    let at: Point = { x: this.striker.x, y: this.striker.y };
    let dir: Point = { x: Math.cos(angle), y: Math.sin(angle) };
    const points = [at];
    for (let leg = 0; leg < 3; leg++) {
      let far = Infinity;
      let hit: (typeof targets)[number] | null = null;
      for (const t of targets) {
        const dx = t.x - at.x;
        const dy = t.y - at.y;
        const along = dx * dir.x + dy * dir.y;
        const off = dx * dx + dy * dy - along * along;
        const touch = (t.r + r) ** 2 - off;
        if (along <= 0 || touch <= 0) continue;
        const d = along - Math.sqrt(touch);
        if (d < far) {
          far = Math.max(0, d);
          hit = t;
        }
      }
      let wall: Wall | null = null;
      for (const w of this.board.walls) {
        const v = dir.x * w.nx + dir.y * w.ny;
        if (v <= 1e-6) continue;
        const d = (w.d - r - at.x * w.nx - at.y * w.ny) / v;
        if (d < far) {
          far = Math.max(0, d);
          hit = null;
          wall = w;
        }
      }
      at = { x: at.x + dir.x * far, y: at.y + dir.y * far };
      points.push(at);
      if (hit) {
        if (hit.id < 0) return { points, coin: null };
        const gap = Math.hypot(hit.x - at.x, hit.y - at.y);
        const k = 170 / gap;
        const from = { x: hit.x, y: hit.y };
        return {
          points,
          coin: { from, to: { x: hit.x + (hit.x - at.x) * k, y: hit.y + (hit.y - at.y) * k } },
        };
      }
      if (!wall) break;
      const v = dir.x * wall.nx + dir.y * wall.ny;
      dir = { x: dir.x - 2 * v * wall.nx, y: dir.y - 2 * v * wall.ny };
    }
    return { points, coin: null };
  }

  /** `trusted` shots have been checked on the shooter's own device. */
  shoot(shot: MadShot, trusted = false): boolean {
    if (this.phase !== 'aim' || (!trusted && this.blockedAt(shot.s))) return false;
    this.place(shot.s);
    this.striker.vx = Math.cos(shot.angle) * shot.speed;
    this.striker.vy = Math.sin(shot.angle) * shot.speed;
    this.world = this.makeWorld();
    this.drops = [];
    this.phase = 'moving';
    return true;
  }

  /** Moves a shot on by one step. */
  step(dt = STEP): Drop[] {
    if (this.phase !== 'moving') return [];
    const drops = advance(this.discs, this.world, dt);
    this.drops.push(...drops);
    return drops;
  }

  get still(): boolean {
    return atRest(this.discs);
  }

  /** Everything has stopped: works out what the shot was worth. */
  finish() {
    if (this.phase !== 'moving') return;
    const seat = this.turn;
    const me = this.players[seat]!.name;
    const foul = this.drops.some((d) => d.disc.owner === STRIKER);
    const { covered } = this;
    const back: MadDisc[] = [];
    const potted: Drop[] = [];
    for (const drop of this.drops) {
      if (drop.disc.owner === STRIKER) continue;
      if (covered.includes(drop.pocket)) back.push(drop.disc);
      else potted.push(drop);
    }
    const lidded = back.length;
    const others = potted.filter((d) => d.disc.owner >= 0 && d.disc.owner !== seat);
    back.push(...others.map((d) => d.disc));
    const own = potted.filter((d) => d.disc.owner === seat).map((d) => d.disc);
    const crown = potted.find((d) => d.disc.owner === CROWN)?.disc;
    const saved = foul && this.lives[seat]! > 0;

    // Tasks.
    let tier: 0 | 1 | 2 | 3 = crown ? 3 : 0;
    let missed = false;
    for (const drop of potted) {
      const task = this.tasks.find((t) => t.coin === drop.disc.id);
      if (!task) continue;
      this.tasks = this.tasks.filter((t) => t !== task);
      const done =
        task.kind === 'pot' ||
        (task.kind === 'bank' && this.world.banked) ||
        (task.kind === 'corner' && drop.pocket === task.pocket) ||
        (task.kind === 'combo' && potted.length > 1);
      if (done) tier = Math.max(tier, TASKS[task.kind].hard ? 2 : 1) as 1 | 2 | 3;
      else missed = true;
    }

    // Powers for a number of shots.
    for (const e of this.effects) if (e.seat === seat && POWERS[e.power].on === 'self') e.left--;
    this.effects = this.effects.filter((e) => e.left > 0);

    this.keep = own.length > 0 || crown !== undefined;
    if (foul && !saved) {
      this.keep = false;
      tier = 0;
      back.push(...own);
      if (crown) back.push(crown);
      const earlier = this.discs.find((d) => d.owner === seat && d.off && !back.includes(d));
      if (earlier) back.push(earlier);
    }
    if (back.length > 0) this.bringBack(back);

    if (this.left(seat) === 0) {
      this.winner = seat;
      this.phase = 'over';
      return;
    }

    const parts: string[] = [];
    if (saved) parts.push('An extra life forgives the foul.');
    else if (foul) parts.push('Foul! The striker went in.');
    if (lidded > 0) parts.push('That corner is covered: back to the centre.');
    if (own.length > 0 && !foul)
      parts.push(own.length === 1 ? 'Nice pot!' : `${own.length} coins in!`);
    if (others.length > 0)
      parts.push(
        others.length === 1
          ? 'Another player’s coin goes back to the centre.'
          : 'Other players’ coins go back to the centre.',
      );
    if (missed) parts.push('Task missed.');
    if (!this.keep && this.lives[seat]! > 0) {
      this.lives[seat]!--;
      this.keep = true;
      if (!saved) parts.push('An extra life: shoot again.');
    }
    if (parts.length > 0) this.events.push({ t: 'say', text: `${me}: ${parts.join(' ')}` });

    if (tier > 0) {
      this.offer = this.makeOffer(tier as 1 | 2 | 3);
      this.phase = 'choose';
      this.events.push({
        t: 'say',
        text: crown ? `${me} took the crown! Pick a power.` : `${me} did the task! Pick a power.`,
        big: true,
      });
    } else this.nextTurn();
  }

  private bringBack(coins: MadDisc[]) {
    for (const d of coins) {
      d.off = true;
      const spot = this.freeSpot(d.r, 0);
      Object.assign(d, spot, { off: false, vx: 0, vy: 0 });
    }
    this.events.push({ t: 'back', coins: coins.map((d) => d.id) });
  }

  /** The free place nearest the centre, but at least `from` away from it. */
  private freeSpot(r: number, from: number): Point {
    const turnBy = this.random() * Math.PI * 2;
    for (let radius = from; radius < 400; radius += 11) {
      const samples = radius === 0 ? 1 : 8 + Math.floor(radius / 8);
      for (let i = 0; i < samples; i++) {
        const a = turnBy + (i / samples) * Math.PI * 2;
        const p = { x: Math.cos(a) * radius, y: Math.sin(a) * radius };
        if (this.isFree(p, r)) return p;
      }
    }
    return { x: 0, y: 0 };
  }

  private isFree(p: Point, r: number): boolean {
    // Clear of the shooting lines.
    if (depthOf(this.board, p) < LINE_OFFSET + STRIKER_R + r + 4) return false;
    const far = (q: Point, d: number) => Math.hypot(q.x - p.x, q.y - p.y) >= d + 1;
    return (
      this.discs.every((d) => d.off || d.owner === STRIKER || far(d, d.r + r)) &&
      this.effects.every((e) =>
        (e.spots ?? []).every((q) => far(q, (e.power === 'trap' ? POCKET_R + 6 : STONE_R) + r)),
      )
    );
  }

  // ── Powers ─────────────────────────────────────────────────────────────────

  private usable(power: PowerId): boolean {
    switch (power) {
      case 'lucky':
        // Never the winning coin: that one has to be earned.
        return this.left(this.turn) > 1;
      case 'comeback':
        return this.leader() !== null;
      case 'lid':
        return this.covered.length < this.board.pockets.length - 2;
      case 'trap':
        return !this.effects.some((e) => e.power === 'trap');
      case 'stones':
        return this.effects.filter((e) => e.power === 'stones').length < 2;
      case 'ghost':
        return this.left(this.next) > 1;
      default:
        return true;
    }
  }

  /** The other player with the fewest coins left, if they have pocketed any. */
  private leader(): number | null {
    const others = this.players.map((_, i) => i).filter((i) => i !== this.turn);
    const best = others.reduce((a, b) => (this.left(b) < this.left(a) ? b : a));
    return this.left(best) < COINS_EACH[this.players.length]! ? best : null;
  }

  private makeOffer(tier: 1 | 2 | 3): PowerId[] {
    const weights: Record<Rarity, number> = {
      common: [0, 6, 2, 0][tier]!,
      rare: [0, 4, 5, 2][tier]!,
      epic: [0, 1.5, 4, 5][tier]!,
      legendary: [0, 0.4, 2, 6][tier]!,
    };
    const left = POWER_IDS.filter((p) => this.usable(p));
    const offer: PowerId[] = [];
    while (offer.length < 3) {
      const total = left.reduce((a, p) => a + weights[POWERS[p].rarity], 0);
      let roll = this.random() * total;
      let i = left.findIndex((p) => (roll -= weights[POWERS[p].rarity]) < 0);
      if (i < 0) i = left.length - 1;
      offer.push(...left.splice(i, 1));
    }
    return offer;
  }

  /** The player takes one of the three powers. */
  choose(i: number) {
    const power = this.offer[i];
    if (this.phase !== 'choose' || !power) return;
    this.offer = [];
    if (power === 'lid') {
      this.phase = 'corner';
      return;
    }
    this.apply(power, this.turn);
    this.nextTurn();
  }

  /** The player says which corner to cover. */
  cover(pocket: number): boolean {
    if (this.phase !== 'corner' || pocket < 0 || pocket >= this.board.pockets.length) return false;
    if (this.covered.includes(pocket)) return false;
    this.apply('lid', this.turn, pocket);
    this.nextTurn();
    return true;
  }

  /** `by` is null when the power strikes by itself. */
  private apply(power: PowerId, by: number | null, pocket?: number) {
    const n = this.players.length;
    // Picked in your own turn, it is gone again when the next one of yours (or the one after) starts.
    const turns = n * MAD_LEVEL_INFO[this.level].rounds;
    const add = (e: Omit<Effect, 'power'>) => this.effects.push({ power, ...e });
    // A surprise comes at the start of a turn and is for whoever is about to play.
    const target = by === null ? this.turn : this.next;
    switch (power) {
      case 'life':
        this.lives[this.turn]!++;
        break;
      case 'giant':
        add({ seat: this.turn, left: 3 });
        break;
      case 'aim':
        add({ seat: this.turn, left: 4 });
        break;
      case 'magnet':
        add({ seat: this.turn, left: 2 });
        break;
      case 'lucky': {
        const { pockets } = this.board;
        const open = pockets.map((_, i) => i).filter((i) => !this.covered.includes(i));
        const ways = this.discs
          .filter((d) => d.owner === this.turn && !d.off)
          .flatMap((d) =>
            open.map((i) => ({
              d,
              pocket: i,
              far: Math.hypot(pockets[i]!.x - d.x, pockets[i]!.y - d.y),
            })),
          );
        const best = ways.reduce((a, b) => (b.far < a.far ? b : a));
        best.d.off = true;
        this.tasks = this.tasks.filter((t) => t.coin !== best.d.id);
        this.events.push({ t: 'lucky', coin: best.d.id, pocket: best.pocket });
        break;
      }
      case 'comeback': {
        const leader = this.leader();
        const coin = this.discs.find((d) => d.owner === leader && d.off);
        if (coin) this.bringBack([coin]);
        break;
      }
      case 'stones': {
        const spots: Point[] = [];
        add({ seat: null, left: turns, spots });
        for (let i = 0; i < 3; i++) spots.push(this.freeSpot(STONE_R, 70 + this.random() * 130));
        break;
      }
      case 'trap':
        add({ seat: null, left: turns, spots: [this.freeSpot(POCKET_R + 4, 45)] });
        break;
      case 'lid': {
        const open = this.board.pockets.map((_, i) => i).filter((i) => !this.covered.includes(i));
        add({ seat: null, left: turns, pocket: pocket ?? this.pick(open) });
        break;
      }
      case 'ghost': {
        const coins = this.discs.filter((d) => d.owner === target && !d.off).map((d) => d.id);
        while (coins.length > 2) coins.splice(Math.floor(this.random() * coins.length), 1);
        add({ seat: null, left: turns, coins });
        break;
      }
      case 'wind':
        add({ seat: target, left: 1, angle: this.random() * Math.PI * 2 });
        break;
      case 'mirror':
      case 'tiny':
      case 'ice':
      case 'dark':
        if (!this.effects.some((e) => e.power === power && e.seat === target))
          add({ seat: target, left: 1 });
        break;
    }
    const on =
      power === 'comeback'
        ? null
        : POWERS[power].on === 'next'
          ? target
          : POWERS[power].on === 'self'
            ? by
            : null;
    this.events.push({ t: 'power', power, by, on });
  }

  /** How a move will end, worked out at once on a copy of the game. */
  outcome(move: MadMove): { after: MadState; events: MadEvent[] } {
    const copy = new Madness(this.players, this.level, 1, this.save());
    if (move.t === 'pick') copy.choose(move.i);
    else if (move.t === 'cover') copy.cover(move.pocket);
    else if (copy.shoot(move, true)) {
      while (!copy.still) copy.step();
      copy.finish();
    }
    return { after: copy.save(), events: copy.events };
  }

  // ── Turns ──────────────────────────────────────────────────────────────────

  private nextTurn() {
    if (!this.keep) {
      const was = this.turn;
      for (const e of this.effects) {
        if (e.seat === null) e.left--;
        else if (e.seat === was && POWERS[e.power].on === 'next') e.left--;
      }
      this.effects = this.effects.filter((e) => e.left > 0);
      this.turn = this.next;
      this.turns++;
      for (const t of this.tasks) t.left--;
      this.tasks = this.tasks.filter((t) => t.left > 0);
      const { surprise } = MAD_LEVEL_INFO[this.level];
      if (surprise > 0 && this.turns % (this.players.length * surprise) === 0) {
        const choices = SURPRISES.filter((p) => this.usable(p));
        if (choices.length > 0) this.apply(this.pick(choices), null);
      }
    }
    this.tasks = this.tasks.filter((t) => !this.discs[t.coin]!.off);
    this.addTasks();
    this.phase = 'aim';
    this.world = this.makeWorld();
    this.setLine();
  }

  private addTasks() {
    // Bigger tables get more of them.
    const tasks = MAD_LEVEL_INFO[this.level].tasks + Math.floor(this.players.length / 4);
    while (this.tasks.length < tasks) {
      const coins = this.discs.filter(
        (d) => d.owner >= 0 && !d.off && !this.tasks.some((t) => t.coin === d.id),
      );
      if (coins.length === 0) return;
      // One flag at a time, so that it is clear which coin has to go there.
      const flagged = this.tasks.some((t) => t.kind === 'corner');
      const kind = this.pick<TaskKind>([
        ...(['pot', 'pot', 'pot', 'combo', 'bank'] as const),
        ...(flagged ? [] : (['corner', 'corner'] as const)),
      ]);
      const open = this.board.pockets.map((_, i) => i).filter((i) => !this.covered.includes(i));
      this.tasks.push({
        kind,
        coin: this.pick(coins).id,
        pocket: kind === 'corner' ? this.pick(open) : null,
        left: this.players.length * TASK_TURNS,
      });
    }
  }
}
