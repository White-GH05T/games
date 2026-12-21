import {
  BASELINE_MAX,
  BASELINE_MIN,
  BOARD,
  MAX_SHOT_SPEED,
  POCKETS,
  STRIKER_R,
  baselineY,
  cloneDiscs,
  simulateToRest,
  strikerBlocked,
  type Disc,
  type Side,
} from './physics';
import { resolveShot, type QueenState } from './rules';

export interface Shot {
  /** Striker position along the shooter's baseline. */
  x: number;
  /** Direction of travel, radians. */
  angle: number;
  /** Launch speed, mm/s. */
  speed: number;
}

interface Candidate extends Shot {
  heuristic: number;
}

/** Shortest distance from point p to segment ab. */
function segmentDistance(px: number, py: number, ax: number, ay: number, bx: number, by: number) {
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy || 1;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq));
  return Math.hypot(px - (ax + dx * t), py - (ay + dy * t));
}

function pathClear(
  discs: readonly Disc[],
  ax: number,
  ay: number,
  bx: number,
  by: number,
  radius: number,
  ignore: readonly number[],
) {
  return discs.every(
    (d) =>
      d.pocketed ||
      d.kind === 'striker' ||
      ignore.includes(d.id) ||
      segmentDistance(d.x, d.y, ax, ay, bx, by) >= d.r + radius - 1,
  );
}

/** Ghost-ball candidates: striker lines up so the target coin heads for a pocket. */
function candidates(discs: readonly Disc[], side: Side): Candidate[] {
  const sy = baselineY(side);
  const targets = discs.filter((d) => !d.pocketed && (d.kind === side || d.kind === 'queen'));
  const out: Candidate[] = [];
  const positions = 15;
  for (let i = 0; i < positions; i++) {
    const sx = BASELINE_MIN + ((BASELINE_MAX - BASELINE_MIN) * i) / (positions - 1);
    if (strikerBlocked(discs, sx, sy)) continue;
    for (const t of targets) {
      for (const p of POCKETS) {
        const toPocketX = p.x - t.x;
        const toPocketY = p.y - t.y;
        const pocketDist = Math.hypot(toPocketX, toPocketY);
        const dirX = toPocketX / pocketDist;
        const dirY = toPocketY / pocketDist;
        const gx = t.x - dirX * (t.r + STRIKER_R);
        const gy = t.y - dirY * (t.r + STRIKER_R);
        const aimX = gx - sx;
        const aimY = gy - sy;
        const aimDist = Math.hypot(aimX, aimY);
        if (aimDist < 1) continue;
        const cut = (aimX * dirX + aimY * dirY) / aimDist;
        if (cut < 0.3) continue;
        if (!pathClear(discs, sx, sy, gx, gy, STRIKER_R, [t.id])) continue;
        if (!pathClear(discs, t.x, t.y, p.x, p.y, t.r, [t.id])) continue;
        const heuristic = cut * 2 - (aimDist + pocketDist) / 1200 + (t.kind === 'queen' ? 0.3 : 0);
        out.push({ x: sx, angle: Math.atan2(aimY, aimX), speed: 0, heuristic });
      }
    }
  }
  return out.sort((a, b) => b.heuristic - a.heuristic);
}

function scoreOutcome(
  discs: readonly Disc[],
  shot: Shot,
  side: Side,
  queen: QueenState,
  offBefore: Record<Side, number>,
): number {
  const sim = cloneDiscs(discs);
  const striker = sim.find((d) => d.kind === 'striker')!;
  striker.pocketed = false;
  striker.x = shot.x;
  striker.y = baselineY(side);
  striker.vx = Math.cos(shot.angle) * shot.speed;
  striker.vy = Math.sin(shot.angle) * shot.speed;
  const dropped = simulateToRest(sim, 8);
  const coins = dropped.filter((d) => d.kind !== 'striker').map((d) => d.kind);
  const result = resolveShot({
    shooter: side,
    pocketed: coins,
    strikerPocketed: dropped.some((d) => d.kind === 'striker'),
    queen,
    offBefore,
  });
  const own = coins.filter((k) => k === side).length;
  const opp = coins.filter((k) => k !== side && k !== 'queen').length;
  let score = own * 10 - opp * 8;
  if (result.foul) score -= 30;
  if (result.queen.status === 'covered' && queen.status !== 'covered') score += 25;
  if (result.queen.status === 'pending') score += 8;
  if (result.restore.includes('queen') && !result.foul) score -= 6;
  return score;
}

/**
 * Picks the computer's shot by simulating promising candidates and keeping the best.
 * `skill` (0–1) shrinks the aiming error applied to the chosen shot.
 */
export function planShot(
  discs: readonly Disc[],
  side: Side,
  queen: QueenState,
  offBefore: Record<Side, number>,
  random: () => number,
  skill = 0.7,
): Shot {
  const sy = baselineY(side);
  const tries: Shot[] = [];
  for (const c of candidates(discs, side).slice(0, 22)) {
    for (const f of [0.38, 0.6, 0.85])
      tries.push({ x: c.x, angle: c.angle, speed: f * MAX_SHOT_SPEED });
  }
  // A few wild shots at the pack keep the computer going when nothing lines up.
  const live = discs.filter((d) => !d.pocketed && d.kind !== 'striker');
  for (let i = 0; i < 10 && live.length; i++) {
    const t = live[Math.floor(random() * live.length)]!;
    const x = BASELINE_MIN + random() * (BASELINE_MAX - BASELINE_MIN);
    if (strikerBlocked(discs, x, sy)) continue;
    tries.push({
      x,
      angle: Math.atan2(t.y - sy, t.x - x) + (random() - 0.5) * 0.08,
      speed: (0.55 + random() * 0.45) * MAX_SHOT_SPEED,
    });
  }
  // Fallback: straight at the centre from the middle of the baseline.
  if (!tries.length) {
    let x = BOARD / 2;
    for (let i = 0; i < 40 && strikerBlocked(discs, x, sy); i++) {
      x = BASELINE_MIN + random() * (BASELINE_MAX - BASELINE_MIN);
    }
    tries.push({ x, angle: Math.atan2(BOARD / 2 - sy, BOARD / 2 - x), speed: MAX_SHOT_SPEED });
  }

  let best = tries[0]!;
  let bestScore = -Infinity;
  for (const shot of tries) {
    const score = scoreOutcome(discs, shot, side, queen, offBefore) + random() * 0.5;
    if (score > bestScore) {
      bestScore = score;
      best = shot;
    }
  }
  const error = 1 - Math.max(0, Math.min(1, skill));
  return {
    x: best.x,
    angle: best.angle + (random() - 0.5) * 0.05 * error,
    speed: best.speed * (1 + (random() - 0.5) * 0.12 * error),
  };
}
