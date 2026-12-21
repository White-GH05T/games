import type { ObjectKind } from './kinds';
import { missionForStage, themeForStage, type Mission, type Theme } from './themes';

/**
 * Hole It stages: each one is a new world (city, forest, sea…) with a time limit, a target
 * share of the world to devour and a mission. Clearing a stage unlocks the next; stars reward
 * going past the target.
 */

export interface Stage {
  n: number;
  seconds: number;
  /** Share of the world's points to devour to clear the stage, 0–1. */
  target: number;
  seed: number;
  theme: Theme;
  mission: Mission;
}

export function stage(n: number): Stage {
  const k = Math.max(1, Math.floor(n));
  return {
    n: k,
    seconds: Math.min(240, 120 + (k - 1) * 15),
    target: Math.min(0.8, 0.3 + (k - 1) * 0.05),
    seed: 1009 + k * 7919,
    theme: themeForStage(k),
    mission: missionForStage(k),
  };
}

/** How many of the mission's things must be eaten in a world holding these objects. */
export function missionNeed(mission: Mission, objects: readonly { kind: ObjectKind }[]): number {
  const kinds = new Set(mission.kinds);
  const available = objects.filter((o) => kinds.has(o.kind)).length;
  return Math.min(available, mission.max, Math.max(1, Math.round(available * mission.share)));
}

/**
 * 0 = not cleared (target or mission missed), 1 = both done, 2 = target + 15 %,
 * 3 = target + 30 % (or everything).
 */
export function starsFor(s: Stage, devoured: number, missionDone = true): number {
  if (!missionDone || devoured + 1e-9 < s.target) return 0;
  if (devoured >= Math.min(1, s.target + 0.3)) return 3;
  if (devoured >= Math.min(1, s.target + 0.15)) return 2;
  return 1;
}

/** Bonus seconds for swallowing something big: houses and up add time to the clock. */
export function timeBonus(points: number): number {
  if (points < 100) return 0;
  return Math.min(5, Math.floor(points / 150) + 1);
}

export interface StageProgress {
  /** Highest stage that can be played. */
  unlocked: number;
  /** Best stars per stage, index 0 = stage 1. */
  stars: number[];
}

const KEY = 'holeit.stages';

export function loadProgress(): StageProgress {
  try {
    const data = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<StageProgress> | null;
    const stars = Array.isArray(data?.stars)
      ? data.stars.map((s) => Math.max(0, Math.min(3, Math.floor(Number(s) || 0))))
      : [];
    return { unlocked: Math.max(1, Math.floor(Number(data?.unlocked) || 1)), stars };
  } catch {
    return { unlocked: 1, stars: [] };
  }
}

export function saveProgress(p: StageProgress) {
  try {
    localStorage.setItem(KEY, JSON.stringify(p));
  } catch {
    // Storage can be unavailable (private mode); progress just isn't kept.
  }
}

/** Records a finished stage and returns the updated progress. */
export function recordStage(p: StageProgress, n: number, stars: number): StageProgress {
  const next = { unlocked: p.unlocked, stars: p.stars.slice() };
  while (next.stars.length < n) next.stars.push(0);
  next.stars[n - 1] = Math.max(next.stars[n - 1] ?? 0, stars);
  if (stars > 0) next.unlocked = Math.max(next.unlocked, n + 1);
  return next;
}
