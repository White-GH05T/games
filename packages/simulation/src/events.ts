import type {
  BuildingId,
  CropId,
  DestinationId,
  MishapId,
  ResourceId,
  DiseaseId,
  NodeKindId,
  PoiKindId,
  SeasonId,
  WeatherId,
} from '@frontier/game-data';
import type { CommandType, PlayerId, RejectionCode } from '@frontier/shared';
import type { NeedId } from './economy/ledger.js';
import type { DeathCause } from './survivors/survivors.js';
import type { ExpeditionOutcome, TurnBackReason } from './expeditions/expeditions.js';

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
      /** A site was searched through; `goods` is milli-units of what was found. */
      readonly type: 'siteSearched';
      readonly tick: number;
      readonly poi: number;
      readonly kind: PoiKindId;
      /** The finding's id in the site's definition. */
      readonly finding: string;
      /** Who searched it. */
      readonly names: readonly string[];
      readonly goods: Readonly<Partial<Record<ResourceId, number>>>;
      /** Names of people found there who joined. */
      readonly joined: readonly string[];
      /** Points of interest an old map showed. */
      readonly revealed: readonly number[];
    }
  | {
      /** A band of raiders came within sight of the settlement; the defenders gather. */
      readonly type: 'raidersSighted';
      readonly tick: number;
      readonly raid: number;
      readonly size: number;
      readonly x: number;
      readonly z: number;
    }
  | {
      /**
       * A band turned for home: beaten off, with what it looted, or giving up. `goods` is
       * milli-units carried off.
       */
      readonly type: 'raidEnded';
      readonly tick: number;
      readonly raid: number;
      readonly outcome: 'repelled' | 'looted' | 'gaveUp';
      /** Raiders who fell. */
      readonly fallen: number;
      readonly goods: Readonly<Partial<Record<ResourceId, number>>>;
    }
  | {
      /**
       * A party sent to clear a lair is done: it cleared it (and carried home `goods`,
       * milli-units), was beaten (no one left fit to fight), or was called back.
       */
      readonly type: 'assaultEnded';
      readonly tick: number;
      readonly assault: number;
      readonly poi: number;
      readonly kind: PoiKindId;
      readonly outcome: 'cleared' | 'beaten' | 'recalled';
      /** How many set out, and how many were killed. */
      readonly fighters: number;
      readonly lost: number;
      readonly goods: Readonly<Partial<Record<ResourceId, number>>>;
    }
  | {
      /** Raiders broke down a wall or gate (it is gone). */
      readonly type: 'wallBreached';
      readonly tick: number;
      readonly raid: number;
      readonly building: number;
      readonly buildingType: BuildingId;
      readonly x: number;
      readonly z: number;
    }
  | {
      /** Buildings claiming land were finished, upgraded or taken down. */
      readonly type: 'territoryChanged';
      readonly tick: number;
      /** Tiles claimed now. */
      readonly tiles: number;
      /** Tiles gained (positive) or lost (negative). */
      readonly change: number;
    }
  | {
      /** A party set out from the camp. */
      readonly type: 'expeditionDeparted';
      readonly tick: number;
      readonly expedition: number;
      readonly destination: DestinationId;
      readonly names: readonly string[];
    }
  | {
      /** A party reached its destination and started searching. */
      readonly type: 'expeditionArrived';
      readonly tick: number;
      readonly expedition: number;
      readonly destination: DestinationId;
    }
  | {
      /** Something went wrong on the journey; `name` is who it happened to, if anyone. */
      readonly type: 'expeditionMishap';
      readonly tick: number;
      readonly expedition: number;
      readonly destination: DestinationId;
      readonly mishap: MishapId;
      readonly name: string | null;
    }
  | {
      /** A party turned for home before its search was done. */
      readonly type: 'expeditionTurnedBack';
      readonly tick: number;
      readonly expedition: number;
      readonly destination: DestinationId;
      readonly reason: TurnBackReason;
    }
  | {
      /** A party came home; `haul` is milli-units of what they brought. */
      readonly type: 'expeditionReturned';
      readonly tick: number;
      readonly expedition: number;
      readonly destination: DestinationId;
      readonly outcome: ExpeditionOutcome;
      readonly reason: TurnBackReason | null;
      readonly names: readonly string[];
      /** Those who died on the way. */
      readonly lost: readonly string[];
      readonly haul: Readonly<Partial<Record<ResourceId, number>>>;
    }
  | {
      /** Nobody from the party survived. */
      readonly type: 'expeditionLost';
      readonly tick: number;
      readonly expedition: number;
      readonly destination: DestinationId;
      readonly names: readonly string[];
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
