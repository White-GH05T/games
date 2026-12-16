import type { Command } from '@frontier/shared';
import type { NewGameConfig } from '../simulation.js';
import type { SaveGame } from '../save.js';
import type { SimDelta, SimSnapshot } from '../state.js';

export type Unsubscribe = () => void;

/**
 * Where the simulation runs. The game client only ever talks to this interface, so the
 * same UI and renderer work with an offline worker, a remote server or a test harness.
 */
export interface SimulationHost {
  readonly kind: 'inline' | 'worker' | 'remote';
  /** Starts (or joins) a game and resolves with the initial snapshot. */
  start(config: NewGameConfig): Promise<SimSnapshot>;
  /** Resumes a saved game. Only hosts that run the simulation locally can. */
  load?(save: unknown): Promise<SimSnapshot>;
  /** Saves the running game. Only hosts that run the simulation locally can. */
  save?(): Promise<SaveGame>;
  /** Sends a player command; returns the sequence number assigned to it. */
  send(command: Command): number;
  onDelta(listener: (delta: SimDelta) => void): Unsubscribe;
  /** Fatal host failures (worker crash, connection lost). */
  onError(listener: (message: string) => void): Unsubscribe;
  dispose(): void;
}
