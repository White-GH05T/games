import type { MadAct, MadView } from '@frontier/shared/madness-chess';
import type { Level } from '../ai';
import { think } from './computer';
import type { Notes } from './notes';

/** Everything the computer gets to know. It has no way to reach the game itself. */
export interface Question {
  id: number;
  view: MadView;
  notes: Notes;
  level: Level;
}

export interface Reply {
  id: number;
  acts: MadAct[];
}

interface WorkerScope {
  onmessage: ((e: MessageEvent<Question>) => void) | null;
  postMessage(message: Reply): void;
}

const scope = self as unknown as WorkerScope;

/** Runs the computer's thinking off the main thread so the board stays smooth. */
scope.onmessage = (e) => {
  const { id, view, notes, level } = e.data;
  scope.postMessage({ id, acts: think(view, notes, level) });
};
