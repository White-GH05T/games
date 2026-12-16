import type {
  BuildingId,
  CropId,
  DiseaseId,
  NodeKindId,
  PoiKindId,
  SeasonId,
  WeatherId,
} from '@frontier/game-data';
import type { CommandType, PlayerId, RejectionCode } from '@frontier/shared';
import type { NeedId } from './economy/ledger.js';
import type { DeathCause } from './survivors/survivors.js';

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
    }
  | {
      readonly type: 'constructionCompleted';
      readonly tick: number;
      readonly building: number;
      readonly buildingType: BuildingId;
      readonly level: number;
    }
  | {
      readonly type: 'buildingCollapsed';
      readonly tick: number;
      readonly building: number;
      readonly buildingType: BuildingId;
    }
  | {
      /** Buildings whose maintenance could not be paid at midnight. */
      readonly type: 'maintenanceUnpaid';
      readonly tick: number;
      readonly buildings: readonly number[];
    }
  | {
      readonly type: 'nodeDepleted';
      readonly tick: number;
      readonly node: number;
      readonly kind: NodeKindId;
    }
  | {
      readonly type: 'survivorDied';
      readonly tick: number;
      readonly survivor: number;
      readonly name: string;
      readonly cause: DeathCause;
    }
  | {
      readonly type: 'fellIll';
      readonly tick: number;
      readonly survivor: number;
      readonly name: string;
      readonly disease: DiseaseId;
      /** Caught from someone sharing their home or workplace. */
      readonly caught: boolean;
    }
  | {
      /** Hurt at work. */
      readonly type: 'injured';
      readonly tick: number;
      readonly survivor: number;
      readonly name: string;
    }
  | {
      /** A point of interest came out of the fog of war. */
      readonly type: 'poiSighted';
      readonly tick: number;
      readonly poi: number;
      readonly kind: PoiKindId;
      readonly x: number;
      readonly z: number;
    }
  | {
      /** A scout reached the spot they were sent to and heads back to their work. */
      readonly type: 'scoutArrived';
      readonly tick: number;
      readonly survivor: number;
      readonly name: string;
      readonly x: number;
      readonly z: number;
    }
  | {
      /** A scout gave up before reaching the spot. */
      readonly type: 'scoutTurnedBack';
      readonly tick: number;
      readonly survivor: number;
      readonly name: string;
      readonly reason: 'unreachable' | 'exhausted' | 'unwell';
    }
  | {
      /** A wolf pack has left its den to hunt. */
      readonly type: 'wolvesSighted';
      readonly tick: number;
      readonly pack: number;
      readonly size: number;
      readonly prey: 'survivor' | 'herd';
    }
  | {
      readonly type: 'wolfAttack';
      readonly tick: number;
      readonly pack: number;
      readonly prey: 'survivor';
      readonly survivor: number;
      readonly name: string;
      readonly killed: boolean;
    }
  | {
      readonly type: 'wolfAttack';
      readonly tick: number;
      readonly pack: number;
      readonly prey: 'herd';
      readonly building: number;
      readonly animals: number;
    }
  | {
      /** A hunting pack came within a ward (the camp fire, a watchfire) and fled. */
      readonly type: 'wolvesDrivenOff';
      readonly tick: number;
      readonly pack: number;
    }
  | {
      readonly type: 'recovered';
      readonly tick: number;
      readonly survivor: number;
      readonly name: string;
      readonly condition: DiseaseId | 'injury';
    }
  | {
      readonly type: 'survivorsArrived';
      readonly tick: number;
      readonly survivors: readonly number[];
      readonly names: readonly string[];
    }
  | {
      readonly type: 'weatherChanged';
      readonly tick: number;
      readonly weather: WeatherId;
      readonly previous: WeatherId;
    }
  | {
      readonly type: 'harvestCompleted';
      readonly tick: number;
      readonly building: number;
      readonly crop: CropId;
    }
  | {
      /** Frost killed a crop still in the field. */
      readonly type: 'cropFailed';
      readonly tick: number;
      readonly building: number;
      readonly crop: CropId;
    }
  | {
      /** A gathering building ran out of resources and moved itself to a new site. */
      readonly type: 'buildingRelocated';
      readonly tick: number;
      readonly buildingType: BuildingId;
      readonly from: number;
      readonly to: number;
    }
  | {
      /** A gathering building ran out of resources and could not move (announced once). */
      readonly type: 'relocationBlocked';
      readonly tick: number;
      readonly buildingType: BuildingId;
      readonly building: number;
      readonly reason: string;
    };

export type SimEventType = SimEvent['type'];
