import { chooseMove, type Level } from './ai';

interface WorkerScope {
  onmessage: ((e: MessageEvent<{ id: number; fen: string; level: Level }>) => void) | null;
  postMessage(message: unknown): void;
}

const scope = self as unknown as WorkerScope;

/** Runs the computer's search off the main thread so the board stays smooth. */
scope.onmessage = (e) => {
  const { id, fen, level } = e.data;
  scope.postMessage({ id, move: chooseMove(fen, level) });
};
