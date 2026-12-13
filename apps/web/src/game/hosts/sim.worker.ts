/// <reference lib="webworker" />
import { createWorkerRuntime, type HostToWorkerMessage } from '@frontier/simulation';

declare const self: DedicatedWorkerGlobalScope;

const handle = createWorkerRuntime((message) => self.postMessage(message), {
  now: () => performance.now(),
  setInterval: (callback, ms) => setInterval(callback, ms),
  clearInterval: (h) => clearInterval(h as ReturnType<typeof setInterval>),
});

self.onmessage = (event: MessageEvent<HostToWorkerMessage>) => handle(event.data);
