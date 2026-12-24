/**
 * Carrom board physics: frictional discs on a square board with four corner pockets.
 * Units are millimetres on a 740 mm playing surface, matching a tournament board, so the
 * coin, striker and pocket sizes below are close to the real thing.
 */

export const BOARD = 740;
export const COIN_R = 16;
export const STRIKER_R = 21;
export const POCKET_R = 23;
/** Pocket centres sit just inside each corner. */
export const POCKET_INSET = 23;
export const POCKETS: readonly { x: number; y: number }[] = [
  { x: POCKET_INSET, y: POCKET_INSET },
  { x: BOARD - POCKET_INSET, y: POCKET_INSET },
  { x: POCKET_INSET, y: BOARD - POCKET_INSET },
  { x: BOARD - POCKET_INSET, y: BOARD - POCKET_INSET },
];

/** Distance of each baseline from its edge of the board, and its playable span. */
export const BASELINE_OFFSET = 102;
export const BASELINE_MIN = 135;
export const BASELINE_MAX = BOARD - 135;

/**
 * Friction is modelled the way a real powdered board behaves: a constant sliding drag
 * (μ·g, μ ≈ 0.09) plus a small speed-proportional term for air and powder. That gives
 * heavy, gliding discs that carry their momentum and ease to a stop, instead of braking hard.
 */
export const MAX_SHOT_SPEED = 2900;
const SLIDE_DECEL = 880; // mm/s², ≈ 0.09 g
const LINEAR_DAMPING = 0.18; // 1/s
const STOP_SPEED = 6;
const COIN_RESTITUTION = 0.88;
export const WALL_RESTITUTION = 0.7;
/** Real weights: a coin is about 5.5 g, a tournament striker about 15 g. */
export const COIN_MASS = 5.5;
export const STRIKER_MASS = 15;
export const STEP = 1 / 240;

export type DiscKind = 'white' | 'black' | 'queen' | 'striker';
export type Side = 'white' | 'black';

export interface Disc {
  id: number;
  kind: DiscKind;
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  m: number;
  pocketed: boolean;
}

export function makeDisc(id: number, kind: DiscKind, x: number, y: number): Disc {
  const striker = kind === 'striker';
  return {
    id,
    kind,
    x,
    y,
    vx: 0,
    vy: 0,
    r: striker ? STRIKER_R : COIN_R,
    m: striker ? STRIKER_MASS : COIN_MASS,
    pocketed: false,
  };
}

/** The opening rosette: queen in the centre, six coins around her, twelve around those. */
export function initialDiscs(): Disc[] {
  const c = BOARD / 2;
  const discs: Disc[] = [makeDisc(0, 'queen', c, c)];
  let id = 1;
  const ring = (count: number, radius: number, phase: number, kindAt: (i: number) => Side) => {
    for (let i = 0; i < count; i++) {
      const a = phase + (i / count) * Math.PI * 2;
      discs.push(makeDisc(id++, kindAt(i), c + Math.cos(a) * radius, c + Math.sin(a) * radius));
    }
  };
  ring(6, COIN_R * 2 + 0.5, Math.PI / 6, (i) => (i % 2 === 0 ? 'white' : 'black'));
  ring(12, COIN_R * 4 + 1.5, 0, (i) => (Math.floor(i / 2) % 2 === 0 ? 'black' : 'white'));
  discs.push(makeDisc(id, 'striker', c, BOARD - BASELINE_OFFSET));
  return discs;
}

export function cloneDiscs(discs: readonly Disc[]): Disc[] {
  return discs.map((d) => ({ ...d }));
}

export function isMoving(discs: readonly Disc[]): boolean {
  return discs.some((d) => !d.pocketed && (d.vx !== 0 || d.vy !== 0));
}

/** Anything that slides on a board. */
export interface Body {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  m: number;
}

/** Moves a sliding disc on and lets friction slow it. `grip` below 1 is a slippery board. */
export function glide(d: Body, dt: number, grip = 1) {
  d.x += d.vx * dt;
  d.y += d.vy * dt;
  const speed = Math.hypot(d.vx, d.vy);
  const next = Math.max(0, speed - SLIDE_DECEL * grip * dt) * (1 - LINEAR_DAMPING * grip * dt);
  if (next < STOP_SPEED) {
    d.vx = 0;
    d.vy = 0;
  } else {
    d.vx *= next / speed;
    d.vy *= next / speed;
  }
}

/** Two discs meet: they are moved apart and trade momentum. False if they don't touch. */
export function bump(a: Body, b: Body): boolean {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const min = a.r + b.r;
  const distSq = dx * dx + dy * dy;
  if (distSq >= min * min || distSq === 0) return false;
  const dist = Math.sqrt(distSq);
  const nx = dx / dist;
  const ny = dy / dist;
  // Separate in proportion to mass so heavy strikers barely move.
  const overlap = min - dist;
  const total = a.m + b.m;
  a.x -= nx * overlap * (b.m / total);
  a.y -= ny * overlap * (b.m / total);
  b.x += nx * overlap * (a.m / total);
  b.y += ny * overlap * (a.m / total);
  const rel = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
  if (rel >= 0) return true;
  const impulse = (-(1 + COIN_RESTITUTION) * rel) / (1 / a.m + 1 / b.m);
  a.vx -= (impulse / a.m) * nx;
  a.vy -= (impulse / a.m) * ny;
  b.vx += (impulse / b.m) * nx;
  b.vy += (impulse / b.m) * ny;
  return true;
}

/**
 * Advances the board by one fixed step. Returns the discs that dropped into a pocket during
 * the step. They are flagged `pocketed` and stop taking part, but keep the position and
 * velocity they had at the lip so the renderer can animate the fall.
 */
export function step(discs: Disc[], dt = STEP): Disc[] {
  const dropped: Disc[] = [];
  const live = discs.filter((d) => !d.pocketed);

  for (const d of live) if (d.vx !== 0 || d.vy !== 0) glide(d, dt);

  // Disc–disc collisions.
  for (let i = 0; i < live.length; i++)
    for (let j = i + 1; j < live.length; j++) bump(live[i]!, live[j]!);

  for (const d of live) {
    // Cushions.
    if (d.x < d.r) {
      d.x = d.r;
      d.vx = Math.abs(d.vx) * WALL_RESTITUTION;
    } else if (d.x > BOARD - d.r) {
      d.x = BOARD - d.r;
      d.vx = -Math.abs(d.vx) * WALL_RESTITUTION;
    }
    if (d.y < d.r) {
      d.y = d.r;
      d.vy = Math.abs(d.vy) * WALL_RESTITUTION;
    } else if (d.y > BOARD - d.r) {
      d.y = BOARD - d.r;
      d.vy = -Math.abs(d.vy) * WALL_RESTITUTION;
    }
    // Pockets: a disc drops once its centre is over the hole.
    for (const p of POCKETS) {
      if (Math.hypot(d.x - p.x, d.y - p.y) < POCKET_R) {
        d.pocketed = true;
        dropped.push(d);
        break;
      }
    }
  }
  return dropped;
}

/** Runs a whole shot to rest (or `maxSeconds`), returning the discs pocketed in order. */
export function simulateToRest(discs: Disc[], maxSeconds = 12, dt = STEP): Disc[] {
  const dropped: Disc[] = [];
  const steps = Math.ceil(maxSeconds / dt);
  for (let i = 0; i < steps && isMoving(discs); i++) dropped.push(...step(discs, dt));
  return dropped;
}

export function baselineY(side: Side): number {
  return side === 'white' ? BOARD - BASELINE_OFFSET : BASELINE_OFFSET;
}

/** True if a striker at (x, y) would overlap a coin on the board. */
export function strikerBlocked(discs: readonly Disc[], x: number, y: number): boolean {
  return discs.some(
    (d) => d.kind !== 'striker' && !d.pocketed && Math.hypot(d.x - x, d.y - y) < d.r + STRIKER_R,
  );
}

/** Finds the free spot nearest the centre for a coin returned to the board. */
export function freeSpotNearCentre(discs: readonly Disc[], r = COIN_R): { x: number; y: number } {
  const c = BOARD / 2;
  for (let ring = 0; ring < 40; ring++) {
    const radius = ring * r * 0.75;
    const samples = ring === 0 ? 1 : 8 + ring * 4;
    for (let i = 0; i < samples; i++) {
      const a = (i / samples) * Math.PI * 2;
      const x = c + Math.cos(a) * radius;
      const y = c + Math.sin(a) * radius;
      const clear = discs.every((d) => d.pocketed || Math.hypot(d.x - x, d.y - y) >= d.r + r + 0.5);
      if (clear) return { x, y };
    }
  }
  return { x: c, y: c };
}
