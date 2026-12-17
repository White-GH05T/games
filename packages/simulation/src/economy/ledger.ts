import type { ResourceId } from '@frontier/game-data';

/**
 * Where a change to the stockpile came from. `production` is output from buildings,
 * `crafting` the inputs workshops use up, `construction` building and upgrade costs,
 * `demolition` refunds, `treatment` medicine the sick use, `expeditions` rations
 * packed and what parties bring home, `discoveries` what searching ruins turns up, `raids` what raiders carry off,
 * `arms` weapons from the stores that break in fighting, `spoils` what cleared
 * lairs held.
 */
export const FLOW_SOURCES = [
  'production',
  'raids',
  'arms',
  'spoils',
  'crafting',
  'meals',
  'heating',
  'livestock',
  'treatment',
  'spoilage',
  'construction',
  'maintenance',
  'demolition',
  'expeditions',
  'discoveries',
  'overflow',
] as const;
export type FlowSource = (typeof FLOW_SOURCES)[number];

/** Signed milli-unit changes per resource per source. */
export type LedgerTotals = { [R in ResourceId]?: { [S in FlowSource]?: number } };

/** Needs that could not be met: milli-nutrition of food, milli-units of water and fuel. */
export const NEED_IDS = ['food', 'water', 'heat'] as const;
export type NeedId = (typeof NEED_IDS)[number];
export type UnmetNeeds = { [N in NeedId]?: number };

export interface LedgerDay {
  /** 1-based calendar day the totals belong to. */
  day: number;
  flows: LedgerTotals;
  unmet: UnmetNeeds;
}

export interface LedgerState {
  today: LedgerDay;
  /** The previous full day, or null on the first day. */
  yesterday: LedgerDay | null;
}

export const emptyDay = (day: number): LedgerDay => ({ day, flows: {}, unmet: {} });

export function recordFlow(
  ledger: LedgerState,
  resource: ResourceId,
  source: FlowSource,
  delta: number,
): void {
  if (delta === 0) return;
  const bySource = (ledger.today.flows[resource] ??= {});
  bySource[source] = (bySource[source] ?? 0) + delta;
}

export function recordUnmet(ledger: LedgerState, need: NeedId, amount: number): void {
  if (amount <= 0) return;
  ledger.today.unmet[need] = (ledger.today.unmet[need] ?? 0) + amount;
}

/** Closes the current day and starts a new one. */
export function rollLedger(ledger: LedgerState, day: number): void {
  ledger.yesterday = ledger.today;
  ledger.today = emptyDay(day);
}

/** Net change of one resource over a ledger day. */
export function netFlow(day: LedgerDay | null, resource: ResourceId): number {
  const bySource = day?.flows[resource];
  if (!bySource) return 0;
  let total = 0;
  for (const value of Object.values(bySource)) total += value ?? 0;
  return total;
}
