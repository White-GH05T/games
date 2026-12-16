import type { ClientCommand } from '@frontier/shared';
import type { NewGameConfig } from '../simulation.js';
import type { SaveGame } from '../save.js';
import type { SimDelta, SimSnapshot } from '../state.js';

/** Messages from the main thread to the simulation worker. */
export type HostToWorkerMessage =
  | { readonly type: 'start'; readonly config: NewGameConfig }
  /** Starts from a save instead of a new world. */
  | { readonly type: 'load'; readonly save: unknown }
  /** Asks for a save of the running game; answered with `saved`. */
  | { readonly type: 'save'; readonly requestId: number }
  | { readonly type: 'command'; readonly command: ClientCommand }
  | { readonly type: 'stop' };

/** Messages from the simulation worker to the main thread. */
export type WorkerToHostMessage =
  | { readonly type: 'started'; readonly snapshot: SimSnapshot }
  | { readonly type: 'delta'; readonly delta: SimDelta }
  | { readonly type: 'saved'; readonly requestId: number; readonly save: SaveGame | null }
  /** A command failed schema validation and was dropped (a client bug, not a game rule). */
  | { readonly type: 'invalidCommand'; readonly reason: string }
  /** The simulation stopped because of an unrecoverable error. */
  | { readonly type: 'error'; readonly message: string };
