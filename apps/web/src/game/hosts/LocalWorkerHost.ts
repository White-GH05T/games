import type { Command } from '@frontier/shared';
import {
  Emitter,
  type HostToWorkerMessage,
  type NewGameConfig,
  type SimDelta,
  type SimSnapshot,
  type SimulationHost,
  type WorkerToHostMessage,
} from '@frontier/simulation';

/** Offline single-player: the simulation runs in a Web Worker, off the render thread. */
export class LocalWorkerHost implements SimulationHost {
  readonly kind = 'worker';
  private worker: Worker | null = null;
  private seq = 0;
  private readonly deltas = new Emitter<SimDelta>();
  private readonly errors = new Emitter<string>();

  start(config: NewGameConfig): Promise<SimSnapshot> {
    this.dispose();
    const worker = new Worker(new URL('./sim.worker.ts', import.meta.url), {
      type: 'module',
      name: 'simulation',
    });
    this.worker = worker;

    return new Promise<SimSnapshot>((resolve, reject) => {
      let started = false;
      worker.onmessage = (event: MessageEvent<WorkerToHostMessage>) => {
        const message = event.data;
        switch (message.type) {
          case 'started':
            started = true;
            resolve(message.snapshot);
            break;
          case 'delta':
            this.deltas.emit(message.delta);
            break;
          case 'invalidCommand':
            console.warn('[simulation] dropped invalid command:', message.reason);
            break;
          case 'error':
            if (started) this.errors.emit(message.message);
            else reject(new Error(message.message));
            break;
        }
      };
      worker.onerror = (event) => {
        const message = `Simulation worker crashed: ${event.message || 'unknown error'}`;
        if (started) this.errors.emit(message);
        else reject(new Error(message));
      };
      this.post({ type: 'start', config });
    });
  }

  send(command: Command): number {
    const seq = ++this.seq;
    this.post({ type: 'command', command: { seq, command } });
    return seq;
  }

  onDelta(listener: (delta: SimDelta) => void) {
    return this.deltas.on(listener);
  }

  onError(listener: (message: string) => void) {
    return this.errors.on(listener);
  }

  dispose(): void {
    if (!this.worker) return;
    this.post({ type: 'stop' });
    this.worker.terminate();
    this.worker = null;
  }

  private post(message: HostToWorkerMessage): void {
    this.worker?.postMessage(message);
  }
}
