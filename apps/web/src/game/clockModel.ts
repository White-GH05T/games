import type { ClockView, SimDelta, SimSnapshot } from '@frontier/simulation';

/** How far (in real seconds of simulation) the estimate may run ahead of the last delta. */
const MAX_LEAD_SECONDS = 0.25;

/**
 * Client-side view of simulation time. Deltas arrive in bursts (every worker loop or
 * network batch); for smooth rendering this estimates the fractional tick in between,
 * never running further ahead of the last authoritative value than one delta interval.
 */
export class ClockModel {
  private clock: ClockView;
  private receivedAt: number;

  constructor(
    snapshot: SimSnapshot,
    private readonly ticksPerSecond: number,
    now: number,
    /** Rate while skipping the night. */
    private readonly skipTicksPerSecond = ticksPerSecond,
  ) {
    this.clock = snapshot.clock;
    this.receivedAt = now;
  }

  apply(delta: SimDelta, now: number): void {
    this.clock = delta.clock ?? { ...this.clock, tick: delta.tick };
    this.receivedAt = now;
  }

  get current(): ClockView {
    return this.clock;
  }

  /** Estimated fractional tick at time `now`, for interpolation. */
  estimateTick(now: number): number {
    if (this.clock.paused) return this.clock.tick;
    const ticksPerRealSecond = this.clock.skipping
      ? this.skipTicksPerSecond
      : this.ticksPerSecond * this.clock.speed;
    const elapsedTicks = ((now - this.receivedAt) / 1000) * ticksPerRealSecond;
    const maxLead = Math.max(1, ticksPerRealSecond * MAX_LEAD_SECONDS);
    return this.clock.tick + Math.min(Math.max(elapsedTicks, 0), maxLead);
  }
}
