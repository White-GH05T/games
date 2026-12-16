import { LOCAL_PLAYER_ID, parseClientCommand } from '@frontier/shared';
import { SimRunner } from '../runner.js';
import { Simulation } from '../simulation.js';
import type { HostToWorkerMessage, WorkerToHostMessage } from './worker-protocol.js';

/** Timer functions injected by the environment, keeping this module free of globals. */
export interface Scheduler {
  now(): number;
  setInterval(callback: () => void, ms: number): unknown;
  clearInterval(handle: unknown): void;
}

/** How often the worker loop wakes up. Ticks are still fixed-rate via the driver. */
export const WORKER_LOOP_INTERVAL_MS = 25;

/**
 * The logic of the offline single-player worker: owns a simulation, runs it on a timer and
 * posts deltas back. The browser worker file only wires this to `self`.
 */
export function createWorkerRuntime(
  post: (message: WorkerToHostMessage) => void,
  scheduler: Scheduler,
): (message: HostToWorkerMessage) => void {
  let runner: SimRunner | null = null;
  let handle: unknown = null;
  let last = 0;

  const stop = (): void => {
    if (handle !== null) scheduler.clearInterval(handle);
    handle = null;
    runner = null;
  };

  const loop = (): void => {
    if (!runner) return;
    const now = scheduler.now();
    const elapsed = now - last;
    last = now;
    try {
      const delta = runner.update(elapsed);
      if (delta) post({ type: 'delta', delta });
    } catch (error) {
      stop();
      post({ type: 'error', message: error instanceof Error ? error.message : String(error) });
    }
  };

  return (message) => {
    switch (message.type) {
      case 'start':
      case 'load': {
        stop();
        try {
          const simulation =
            message.type === 'start'
              ? new Simulation(message.config)
              : Simulation.load(message.save);
          runner = new SimRunner(simulation);
          last = scheduler.now();
          handle = scheduler.setInterval(loop, WORKER_LOOP_INTERVAL_MS);
          post({ type: 'started', snapshot: simulation.snapshot() });
        } catch (error) {
          post({ type: 'error', message: error instanceof Error ? error.message : String(error) });
        }
        return;
      }
      case 'command': {
        if (!runner) return;
        const parsed = parseClientCommand(message.command);
        if (!parsed.ok) {
          post({ type: 'invalidCommand', reason: parsed.error });
          return;
        }
        runner.simulation.enqueue({ ...parsed.value, playerId: LOCAL_PLAYER_ID });
        return;
      }
      case 'save':
        post({
          type: 'saved',
          requestId: message.requestId,
          save: runner ? runner.simulation.save() : null,
        });
        return;
      case 'stop':
        stop();
        return;
    }
  };
}
