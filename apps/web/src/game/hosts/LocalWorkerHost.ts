import type { Command } from '@frontier/shared';
import {
  Emitter,
  type HostToWorkerMessage,
  type NewGameConfig,
  type SaveGame,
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
  private nextSaveRequest = 0;
  private readonly saveRequests = new Map<number, (save: SaveGame | null) => void>();

  start(config: NewGameConfig): Promise<SimSnapshot> {
    return this.boot({ type: 'start', config });
  }

  load(save: unknown): Promise<SimSnapshot> {
    return this.boot({ type: 'load', save });
  }

  save(): Promise<SaveGame> {
    const requestId = ++this.nextSaveRequest;
    return new Promise<SaveGame>((resolve, reject) => {
      if (!this.worker) {
        reject(new Error('The game is not running.'));
        return;
      }
      this.saveRequests.set(requestId, (save) =>
        save ? resolve(save) : reject(new Error('The game is not running.')),
      );
      this.post({ type: 'save', requestId });
    });
  }

  private boot(message: HostToWorkerMessage): Promise<SimSnapshot> {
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
          case 'saved':
            this.saveRequests.get(message.requestId)?.(message.save);
            this.saveRequests.delete(message.requestId);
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
      this.post(message);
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
    for (const answer of this.saveRequests.values()) answer(null);
    this.saveRequests.clear();
    if (!this.worker) return;
    this.post({ type: 'stop' });
    this.worker.terminate();
    this.worker = null;
  }

  private post(message: HostToWorkerMessage): void {
    this.worker?.postMessage(message);
  }
}
