import { LOCAL_PLAYER_ID, type Command } from '@frontier/shared';
import { SimRunner } from '../runner.js';
import { Simulation, type NewGameConfig } from '../simulation.js';
import type { SaveGame } from '../save.js';
import type { SimDelta, SimSnapshot } from '../state.js';
import { Emitter } from './emitter.js';
import type { SimulationHost } from './types.js';

/**
 * Runs the simulation on the calling thread and advances only when told to. Used by unit
 * tests, headless benchmarks and tools.
 */
export class InlineHost implements SimulationHost {
  readonly kind = 'inline';
  private runner: SimRunner | null = null;
  private seq = 0;
  private readonly deltas = new Emitter<SimDelta>();
  private readonly errors = new Emitter<string>();

  start(config: NewGameConfig): Promise<SimSnapshot> {
    const simulation = new Simulation(config);
    this.runner = new SimRunner(simulation);
    return Promise.resolve(simulation.snapshot());
  }

  load(save: unknown): Promise<SimSnapshot> {
    const simulation = Simulation.load(save);
    this.runner = new SimRunner(simulation);
    return Promise.resolve(simulation.snapshot());
  }

  save(): Promise<SaveGame> {
    return Promise.resolve(this.requireRunner().simulation.save());
  }

  send(command: Command): number {
    const seq = ++this.seq;
    this.requireRunner().simulation.enqueue({ seq, command, playerId: LOCAL_PLAYER_ID });
    return seq;
  }

  /** Advances by `elapsedMs` of simulated real time and publishes any delta. */
  advance(elapsedMs: number): void {
    const delta = this.requireRunner().update(elapsedMs);
    if (delta) this.deltas.emit(delta);
  }

  get simulation(): Simulation {
    return this.requireRunner().simulation;
  }

  onDelta(listener: (delta: SimDelta) => void) {
    return this.deltas.on(listener);
  }

  onError(listener: (message: string) => void) {
    return this.errors.on(listener);
  }

  dispose(): void {
    this.runner = null;
    this.deltas.clear();
    this.errors.clear();
  }

  private requireRunner(): SimRunner {
    if (!this.runner) throw new Error('InlineHost: start() has not been called.');
    return this.runner;
  }
}
