/**
 * Converts elapsed real time into a whole number of fixed simulation ticks. Rendering
 * runs at display rate; the simulation runs at `ticksPerSecond × speed`.
 */
export class FixedStepDriver {
  private accumulatorMs = 0;
  private readonly tickMs: number;

  constructor(
    ticksPerSecond: number,
    private readonly maxCatchUpTicks: number,
  ) {
    this.tickMs = 1000 / ticksPerSecond;
  }

  /**
   * Returns how many ticks to run for `elapsedMs` of real time. When the host falls far
   * behind (tab suspended, slow machine) the backlog is dropped instead of replayed, so
   * the game slows down rather than freezing in a catch-up spiral.
   */
  advance(elapsedMs: number, speed: number, paused: boolean): number {
    if (paused || !(elapsedMs > 0)) {
      if (paused) this.accumulatorMs = 0;
      return 0;
    }
    this.accumulatorMs += elapsedMs * speed;
    let ticks = Math.floor(this.accumulatorMs / this.tickMs);
    this.accumulatorMs -= ticks * this.tickMs;
    if (ticks > this.maxCatchUpTicks) {
      ticks = this.maxCatchUpTicks;
      this.accumulatorMs = 0;
    }
    return ticks;
  }

  /** Progress towards the next tick in [0, 1), for render interpolation. */
  get alpha(): number {
    return this.accumulatorMs / this.tickMs;
  }
}
