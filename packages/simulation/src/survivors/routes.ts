/**
 * A walk in progress. Movement is a pure function of the route and the tick, so the
 * simulation only checks for arrival and clients interpolate positions between ticks
 * without receiving a position every tick.
 */
export interface Route {
  /** Tick the walk began. */
  readonly start: number;
  /** Waypoints in milli-tiles: x0, z0, x1, z1, … The first is where the walk began. */
  readonly points: readonly number[];
  /** Milli-ticks after `start` at which each waypoint is reached (the first is 0). */
  readonly times: readonly number[];
  /** First tick at which the survivor stands at the last waypoint. */
  readonly arrive: number;
}

/** Position in milli-tiles along a route at a (possibly fractional) tick. */
export function positionAt(route: Route, tick: number): { x: number; z: number } {
  const { points, times } = route;
  const last = times.length - 1;
  const elapsed = (tick - route.start) * 1000;
  if (elapsed <= 0) return { x: points[0] as number, z: points[1] as number };
  if (elapsed >= (times[last] as number)) {
    return { x: points[last * 2] as number, z: points[last * 2 + 1] as number };
  }
  let i = 1;
  while ((times[i] as number) < elapsed) i++;
  const t0 = times[i - 1] as number;
  const t1 = times[i] as number;
  const f = t1 === t0 ? 1 : (elapsed - t0) / (t1 - t0);
  const x0 = points[(i - 1) * 2] as number;
  const z0 = points[(i - 1) * 2 + 1] as number;
  return {
    x: x0 + ((points[i * 2] as number) - x0) * f,
    z: z0 + ((points[i * 2 + 1] as number) - z0) * f,
  };
}

/** Index of the segment being walked at a tick (for facing direction), or -1 if not moving. */
export function segmentAt(route: Route, tick: number): number {
  const elapsed = (tick - route.start) * 1000;
  const { times } = route;
  if (elapsed <= 0 || elapsed >= (times[times.length - 1] as number)) return -1;
  let i = 1;
  while ((times[i] as number) < elapsed) i++;
  return i - 1;
}
