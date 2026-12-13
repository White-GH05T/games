import {
  RESOURCE_IDS,
  STORAGE_KIND_IDS,
  type DifficultyId,
  type GameData,
  type ResourceId,
  type StorageKindId,
} from '@frontier/game-data';
import {
  emptyDay,
  recordFlow,
  type FlowSource,
  type LedgerDay,
  type LedgerState,
} from './ledger.js';

/** Resources are stored as integer milli-units so that arithmetic never drifts. */
export const MILLI = 1000;

/** Converts whole (possibly fractional) units to milli-units, rounding to the nearest. */
export const toMilli = (units: number): number => Math.round(units * MILLI);

export type Stock = Record<ResourceId, number>;

export interface EconomyState {
  /** Milli-units held of every resource. */
  stock: Stock;
  /**
   * Survivors to feed. A head count until Phase 5 turns survivors into entities with
   * individual needs.
   */
  survivors: number;
  ledger: LedgerState;
  /** Milli-units each storage kind holds: the sum over completed buildings. */
  capacity: Record<StorageKindId, number>;
  /** Incremented on every change; hosts use it to decide when to send the economy. */
  revision: number;
}

export function createEconomy(difficulty: DifficultyId, data: GameData, day: number): EconomyState {
  const def = data.difficulties[difficulty];
  const stock = Object.fromEntries(RESOURCE_IDS.map((id) => [id, 0])) as Stock;
  for (const id of RESOURCE_IDS) stock[id] = toMilli(def.startingResources[id] ?? 0);
  return {
    stock,
    survivors: def.startingSurvivors,
    ledger: { today: emptyDay(day), yesterday: null },
    capacity: campCapacity(data),
    revision: 0,
  };
}

/** Storage of the starting camp, before any other building completes. */
export function campCapacity(data: GameData): Record<StorageKindId, number> {
  const storage = data.buildings.camp.levels[0]?.storage ?? {};
  return Object.fromEntries(
    STORAGE_KIND_IDS.map((kind) => [kind, toMilli(storage[kind] ?? 0)]),
  ) as Record<StorageKindId, number>;
}

/** Milli-units a storage kind can hold. */
export const capacityOf = (state: EconomyState, kind: StorageKindId): number =>
  state.capacity[kind];

/** Milli-units of free room for a resource in its storage kind. */
export function freeSpaceFor(state: EconomyState, data: GameData, resource: ResourceId): number {
  const kind = data.resources[resource].storage;
  return Math.max(0, capacityOf(state, kind) - storedIn(state, kind, data));
}

/** Milli-units currently held in a storage kind (all of its resources together). */
export function storedIn(state: EconomyState, kind: StorageKindId, data: GameData): number {
  let total = 0;
  for (const id of RESOURCE_IDS) if (data.resources[id].storage === kind) total += state.stock[id];
  return total;
}

/**
 * Adds to the stockpile up to the free capacity of the resource's storage kind. Anything
 * that does not fit is lost and recorded as overflow. Returns the amount stored.
 */
export function addResource(
  state: EconomyState,
  data: GameData,
  resource: ResourceId,
  amount: number,
  source: FlowSource,
): number {
  if (!Number.isInteger(amount) || amount < 0) {
    throw new RangeError(`addResource: amount must be a non-negative integer, got ${amount}`);
  }
  if (amount === 0) return 0;
  const free = freeSpaceFor(state, data, resource);
  const stored = Math.min(amount, free);
  state.stock[resource] += stored;
  recordFlow(state.ledger, resource, source, stored);
  if (amount > stored) {
    // The produced amount still counts towards its source; the loss shows as overflow.
    recordFlow(state.ledger, resource, source, amount - stored);
    recordFlow(state.ledger, resource, 'overflow', -(amount - stored));
  }
  state.revision++;
  return stored;
}

/** Removes up to `amount` milli-units. Returns how much was actually taken. */
export function takeResource(
  state: EconomyState,
  resource: ResourceId,
  amount: number,
  source: FlowSource,
): number {
  if (!Number.isInteger(amount) || amount < 0) {
    throw new RangeError(`takeResource: amount must be a non-negative integer, got ${amount}`);
  }
  const taken = Math.min(amount, state.stock[resource]);
  if (taken === 0) return 0;
  state.stock[resource] -= taken;
  recordFlow(state.ledger, resource, source, -taken);
  state.revision++;
  return taken;
}

/** What clients receive about the economy: a copy, never live state. */
export interface EconomyView {
  readonly stock: Readonly<Stock>;
  readonly capacity: Readonly<Record<StorageKindId, number>>;
  readonly survivors: number;
  readonly today: LedgerDay;
  readonly yesterday: LedgerDay | null;
}

const copyDay = (day: LedgerDay): LedgerDay => ({
  day: day.day,
  flows: Object.fromEntries(
    Object.entries(day.flows).map(([resource, bySource]) => [resource, { ...bySource }]),
  ),
  unmet: { ...day.unmet },
});

export function economyView(state: EconomyState): EconomyView {
  return {
    stock: { ...state.stock },
    capacity: { ...state.capacity },
    survivors: state.survivors,
    today: copyDay(state.ledger.today),
    yesterday: state.ledger.yesterday ? copyDay(state.ledger.yesterday) : null,
  };
}
