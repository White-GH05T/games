import type { AgeId, DifficultyId, WorldSizeId } from '@frontier/game-data';
import type { BuildingView, BuildingsState } from './buildings/buildings.js';
import type { SimSpeed } from '@frontier/shared';
import type { EconomyState, EconomyView } from './economy/economy.js';
import type { SimEvent } from './events.js';
import type { SurvivorsState, SurvivorView } from './survivors/survivors.js';
import type { WeatherState, WeatherView } from './weather/weather.js';
import type { PackView, WildlifeState } from './wildlife/wolves.js';
import type { AssaultView } from './combat/assaults.js';
import type { CombatState, RaidView } from './combat/raids.js';
import type { ExplorationState } from './exploration/fog.js';
import type { ExpeditionsState, ExpeditionView } from './expeditions/expeditions.js';
import type { SitesState, SiteView } from './exploration/sites.js';

/** The complete authoritative simulation state (grows with each phase). */
export interface SimState {
  readonly seed: string;
  readonly difficulty: DifficultyId;
  readonly worldSize: WorldSizeId;
  tick: number;
  speed: SimSpeed;
  paused: boolean;
  /** While skipping the night: the tick to fast-forward to (sunrise). */
  skipUntil: number | null;
  /** Skip every night automatically, from sunset to sunrise, while unpaused. */
  autoSkipNight: boolean;
  /** Technology age; research (Phase 9) advances it. */
  age: AgeId;
  economy: EconomyState;
  buildings: BuildingsState;
  survivors: SurvivorsState;
  /**
   * Milli-units left in resource nodes that have been harvested. Untouched nodes still
   * hold their generated amount (see `nodeRemaining`).
   */
  nodes: Record<number, number>;
  weather: WeatherState;
  /** Bumped when the kind of weather changes, so deltas carry it. */
  weatherRevision: number;
  /** Wolf packs out hunting. */
  wildlife: WildlifeState;
  /** Bands of raiders out raiding. */
  combat: CombatState;
  /** The fog of war: which tiles have been seen. */
  exploration: ExplorationState;
  /** Parties away beyond the valley (their members are not in `survivors`). */
  expeditions: ExpeditionsState;
  /** Ruins and other places searched, or being searched. */
  discoveries: SitesState;
}

/** Time-control portion of the state, sent to clients whenever it changes. */
export interface ClockView {
  readonly tick: number;
  readonly speed: SimSpeed;
  readonly paused: boolean;
  /** Fast-forwarding through the night. */
  readonly skipping: boolean;
  /** Every night is skipped automatically. */
  readonly autoSkip: boolean;
}

/**
 * What a client receives when it starts or (re)joins a game. Deliberately excludes RNG
 * state and anything else a client could use to predict hidden outcomes.
 */
export interface SimSnapshot {
  readonly protocolVersion: number;
  readonly gameDataVersion: number;
  readonly seed: string;
  readonly difficulty: DifficultyId;
  /** Technology age; decides which buildings can be placed. Fixed until research (Phase 9). */
  readonly age: AgeId;
  /**
   * Identifies the generated world. Clients regenerate it from the seed (it is far
   * smaller to send a seed than terrain) and compare hashes to detect any divergence.
   */
  readonly world: { readonly size: WorldSizeId; readonly version: number; readonly hash: string };
  readonly clock: ClockView;
  readonly economy: EconomyView;
  readonly buildings: readonly BuildingView[];
  readonly survivors: readonly SurvivorView[];
  readonly weather: WeatherView;
  /** Wolf packs out of their dens. */
  readonly packs: readonly PackView[];
  /** Bands of raiders out of their camps. */
  readonly raids: readonly RaidView[];
  /** Parties out to clear lairs, and the lairs (point of interest ids) cleared for good. */
  readonly assaults: readonly AssaultView[];
  readonly cleared: readonly number[];
  /** Explored tiles as a bitset of 32-bit words (see `exploredIn`). */
  readonly explored: readonly number[];
  /** Parties away on expeditions. */
  readonly expeditions: readonly ExpeditionView[];
  /** Sites searched or being searched. */
  readonly sites: readonly SiteView[];
  /** Milli-units left in every harvested node (untouched nodes are full). */
  readonly nodes: Readonly<Record<number, number>>;
}

/** Changes since the previous delta. Empty deltas are never emitted. */
export interface SimDelta {
  readonly tick: number;
  /** Present only when speed or pause state changed. The tick alone is always in `tick`. */
  readonly clock?: ClockView;
  /** Present only when the stockpile, ledger or population changed. */
  readonly economy?: EconomyView;
  /** Every building, present only when any building changed. */
  readonly buildings?: readonly BuildingView[];
  /** Milli-units left in nodes harvested since the previous delta. */
  readonly nodes?: Readonly<Record<number, number>>;
  /** Survivors that changed or arrived since the previous delta (in full). */
  readonly survivors?: readonly SurvivorView[];
  /** Ids of survivors who died or left on an expedition since the previous delta. */
  readonly departed?: readonly number[];
  /** Present only when the kind of weather changed. */
  readonly weather?: WeatherView;
  /** Every pack, present only when any pack appeared, changed course or left. */
  readonly packs?: readonly PackView[];
  /** Bands, parties and cleared lairs: present whenever any of them changed. */
  readonly raids?: readonly RaidView[];
  readonly assaults?: readonly AssaultView[];
  readonly cleared?: readonly number[];
  /** Tile indices explored since the previous delta. */
  readonly revealed?: readonly number[];
  /** Every expedition, present only when any expedition changed, left or came home. */
  readonly expeditions?: readonly ExpeditionView[];
  /** Every site searched or being searched, present only when any of them changed. */
  readonly sites?: readonly SiteView[];
  readonly events: readonly SimEvent[];
}
