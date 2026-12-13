import type { SeasonId } from '@frontier/game-data';
import type { CommandType, PlayerId, RejectionCode } from '@frontier/shared';
import type { NeedId } from './economy/ledger.js';

/** Something that happened in the simulation. Drives notifications, audio and achievements. */
export type SimEvent =
  | {
      readonly type: 'commandRejected';
      readonly tick: number;
      /** Only the issuing player should be told about a rejection. */
      readonly playerId: PlayerId;
      readonly seq: number;
      readonly command: CommandType;
      readonly code: RejectionCode;
      readonly reason: string;
    }
  | { readonly type: 'dayStarted'; readonly tick: number; readonly day: number }
  | {
      readonly type: 'seasonStarted';
      readonly tick: number;
      readonly season: SeasonId;
      readonly year: number;
    }
  | {
      /** A need went unmet: `missing` is milli-nutrition for food, milli-units otherwise. */
      readonly type: 'shortage';
      readonly tick: number;
      readonly need: NeedId;
      readonly missing: number;
    };

export type SimEventType = SimEvent['type'];
