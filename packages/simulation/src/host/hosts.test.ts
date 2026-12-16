import { describe, expect, it, vi } from 'vitest';
import type { SimDelta } from '../state.js';
import { InlineHost } from './inline-host.js';
import type { WorkerToHostMessage } from './worker-protocol.js';
import { createWorkerRuntime, WORKER_LOOP_INTERVAL_MS, type Scheduler } from './worker-runtime.js';

describe('InlineHost', () => {
  it('runs the simulation from elapsed time and publishes deltas', async () => {
    const host = new InlineHost();
    const snapshot = await host.start({ seed: 'inline', difficulty: 'easy', worldSize: 'small' });
    expect(snapshot.clock.tick).toBe(0);
    const deltas: SimDelta[] = [];
    host.onDelta((d) => deltas.push(d));
    host.advance(1000);
    expect(deltas.at(-1)?.tick).toBe(10);
    host.send({ type: 'setSpeed', speed: 4 });
    host.advance(1000);
    expect(deltas.at(-1)).toMatchObject({ tick: 50, clock: { speed: 4 } });
  });

  it('assigns increasing sequence numbers', async () => {
    const host = new InlineHost();
    await host.start({ seed: 'inline', difficulty: 'easy', worldSize: 'small' });
    expect([host.send({ type: 'pause' }), host.send({ type: 'resume' })]).toEqual([1, 2]);
  });
});

function fakeScheduler() {
  let now = 0;
  let callback: (() => void) | null = null;
  const scheduler: Scheduler = {
    now: () => now,
    setInterval: (cb) => {
      callback = cb;
      return 1;
    },
    clearInterval: () => {
      callback = null;
    },
  };
  return {
    scheduler,
    advance(ms: number) {
      for (let t = 0; t < ms; t += WORKER_LOOP_INTERVAL_MS) {
        now += WORKER_LOOP_INTERVAL_MS;
        callback?.();
      }
    },
    get running() {
      return callback !== null;
    },
  };
}

describe('worker runtime', () => {
  it('starts, ticks on its timer, applies commands and stops', () => {
    const clock = fakeScheduler();
    const posted: WorkerToHostMessage[] = [];
    const handle = createWorkerRuntime((m) => posted.push(m), clock.scheduler);

    handle({ type: 'start', config: { seed: 'worker', difficulty: 'normal', worldSize: 'small' } });
    expect(posted[0]).toMatchObject({ type: 'started', snapshot: { seed: 'worker' } });

    clock.advance(1000);
    const lastDelta = () => posted.filter((m) => m.type === 'delta').at(-1);
    expect(lastDelta()).toMatchObject({ delta: { tick: 10 } });

    handle({ type: 'command', command: { seq: 1, command: { type: 'pause' } } });
    clock.advance(1000);
    expect(lastDelta()).toMatchObject({ delta: { tick: 10, clock: { paused: true } } });

    handle({ type: 'stop' });
    expect(clock.running).toBe(false);
  });

  it('saves the running game and loads it into a fresh worker', () => {
    const clock = fakeScheduler();
    const posted: WorkerToHostMessage[] = [];
    const handle = createWorkerRuntime((m) => posted.push(m), clock.scheduler);
    handle({ type: 'start', config: { seed: 'worker', difficulty: 'normal', worldSize: 'small' } });
    clock.advance(1000);
    handle({ type: 'save', requestId: 7 });
    const saved = posted.at(-1);
    if (saved?.type !== 'saved' || !saved.save) throw new Error('no save posted');
    expect(saved.requestId).toBe(7);
    expect(saved.save.state.tick).toBe(10);

    const loaded: WorkerToHostMessage[] = [];
    const other = createWorkerRuntime((m) => loaded.push(m), fakeScheduler().scheduler);
    other({ type: 'load', save: JSON.parse(JSON.stringify(saved.save)) });
    expect(loaded[0]).toMatchObject({
      type: 'started',
      snapshot: { seed: 'worker', clock: { tick: 10 } },
    });

    other({ type: 'load', save: { saveVersion: 99 } });
    expect(loaded.at(-1)).toMatchObject({
      type: 'error',
      message: expect.stringContaining('newer'),
    });
  });

  it('drops malformed commands without stopping the game', () => {
    const clock = fakeScheduler();
    const post = vi.fn();
    const handle = createWorkerRuntime(post, clock.scheduler);
    handle({ type: 'start', config: { seed: 'worker', difficulty: 'normal', worldSize: 'small' } });
    handle({ type: 'command', command: { seq: 1, command: { type: 'nope' } } as never });
    expect(post).toHaveBeenLastCalledWith(expect.objectContaining({ type: 'invalidCommand' }));
    expect(clock.running).toBe(true);
  });

  it('reports invalid configuration as an error', () => {
    const clock = fakeScheduler();
    const post = vi.fn();
    createWorkerRuntime(
      post,
      clock.scheduler,
    )({
      type: 'start',
      config: { seed: '', difficulty: 'normal', worldSize: 'small' },
    });
    expect(post).toHaveBeenCalledWith(expect.objectContaining({ type: 'error' }));
    expect(clock.running).toBe(false);
  });
});
