import { FixedStepDriver } from './driver.js';
import type { Simulation } from './simulation.js';
import type { SimDelta } from './state.js';

/**
 * Drives a simulation from real elapsed time. Host-agnostic: the browser worker, the
 * Colyseus room and tests all feed it elapsed milliseconds from their own clocks.
 */
export class SimRunner {
  private readonly driver: FixedStepDriver;
  /** Runs the fast-forward while skipping the night. */
  private readonly skipDriver: FixedStepDriver;

  constructor(readonly simulation: Simulation) {
    const { ticksPerSecond, maxCatchUpTicks } = simulation.data.timing;
    this.driver = new FixedStepDriver(ticksPerSecond, maxCatchUpTicks);
    const skipRate = simulation.data.timing.nightSkipTicksPerSecond;
    this.skipDriver = new FixedStepDriver(skipRate, Math.max(1, Math.ceil(skipRate / 4)));
  }

  /** Applies pending commands, runs due ticks and returns the resulting delta, if any. */
  update(elapsedMs: number): SimDelta | null {
    const sim = this.simulation;
    sim.processCommands();
    if (sim.skipping) {
      // Ends exactly at sunrise; normal time resumes from the next update.
      const ticks = this.skipDriver.advance(elapsedMs, 1, sim.paused);
      for (let i = 0; i < ticks && sim.skipping; i++) sim.step();
    } else {
      const ticks = this.driver.advance(elapsedMs, sim.speed, sim.paused);
      for (let i = 0; i < ticks; i++) sim.step();
    }
    return sim.takeDelta();
  }
}
