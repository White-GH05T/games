import {
  RESOURCE_IDS,
  type DifficultyId,
  type GameData,
  type ResourceId,
  type SeasonDef,
  type StorageKindId,
  type WeatherId,
} from '@frontier/game-data';
import {
  FLOW_SOURCES,
  MILLI,
  activeModifiers,
  factorFor,
  netFlow,
  nightFuel,
  type EconomyView,
  type FlowSource,
  type LedgerDay,
  type Modifier,
  type NeedId,
} from '@frontier/simulation';

export const STORAGE_LABELS: Record<StorageKindId, string> = {
  stockpile: 'Stockpile',
  granary: 'Granary',
  warehouse: 'Warehouse',
  cistern: 'Cistern',
};

export const SOURCE_LABELS: Record<FlowSource, string> = {
  production: 'Production',
  crafting: 'Crafting',
  meals: 'Meals',
  heating: 'Heating',
  livestock: 'Livestock feed',
  treatment: 'Treating the sick',
  spoilage: 'Spoilage',
  construction: 'Construction',
  maintenance: 'Maintenance',
  demolition: 'Demolition refunds',
  expeditions: 'Expeditions',
  discoveries: 'Searched ruins',
  raids: 'Taken by raiders',
  arms: 'Arms broken in fighting',
  spoils: 'Spoils of cleared lairs',
  overflow: 'No storage room',
};

export const NEED_LABELS: Record<NeedId, string> = {
  food: 'Food',
  water: 'Water',
  heat: 'Heat',
};

/** Formats milli-units for display: "0", "2.5", "84", "1.2k". Signed when asked. */
export function formatAmount(milli: number, signed = false): string {
  const units = milli / MILLI;
  const abs = Math.abs(units);
  let text: string;
  if (abs >= 10_000) text = `${trim(abs / 1000, 0)}k`;
  else if (abs >= 1000) text = `${trim(abs / 1000, 1)}k`;
  else if (abs >= 100) text = trim(abs, 0);
  else text = trim(abs, 1);
  if (text === '0') return signed ? '±0' : '0';
  const sign = units < 0 ? '−' : signed ? '+' : '';
  return sign + text;
}

const trim = (value: number, digits: number): string => {
  const factor = 10 ** digits;
  const rounded = Math.round(value * factor) / factor;
  return String(rounded);
};

/**
 * Resources worth a chip in the resource bar: anything held, anything that moved today,
 * and the primitive-age basics so new players see what they will need.
 */
export function visibleResources(view: EconomyView, data: GameData): ResourceId[] {
  return RESOURCE_IDS.filter(
    (id) =>
      view.stock[id] > 0 ||
      view.today.flows[id] !== undefined ||
      data.resources[id].unlockedInAge === 'primitive',
  );
}

export function usedStorage(view: EconomyView, kind: StorageKindId, data: GameData): number {
  let total = 0;
  for (const id of RESOURCE_IDS) if (data.resources[id].storage === kind) total += view.stock[id];
  return total;
}

export interface SupplyOutlook {
  need: NeedId;
  /** Milli-units (milli-nutrition for food) used per day at the current rates. */
  dailyUse: number;
  /** Milli-units (milli-nutrition for food) on hand. */
  available: number;
  /** Whole days the current stock lasts, or null when nothing is being used. */
  days: number | null;
}

/**
 * How long food, water and heating fuel last at today's rates, ignoring spoilage and any
 * future production. Heating assumes tonight is like the current weather all night. The
 * rates match the simulation's economy system.
 */
export function supplyOutlook(
  view: EconomyView,
  data: GameData,
  season: SeasonDef,
  difficulty: DifficultyId,
  weather: WeatherId = data.weather.start,
): SupplyOutlook[] {
  const consumption = factorFor(activeModifiers(difficulty, season.id, data), 'consumption');
  const { needs, heating } = data.economy;
  let food = 0;
  for (const id of RESOURCE_IDS) {
    const nutrition = data.resources[id].nutrition;
    if (nutrition !== undefined) food += view.stock[id] * nutrition;
  }
  let fuel = 0;
  for (const id of heating.fuels) fuel += view.stock[id];
  const outlook = (need: NeedId, perDay: number, available: number): SupplyOutlook => {
    const dailyUse = Math.round(perDay * MILLI);
    return {
      need,
      dailyUse,
      available,
      days: dailyUse > 0 ? Math.floor(available / dailyUse) : null,
    };
  };
  return [
    outlook('food', view.survivors * needs.nutritionPerSurvivorPerDay * consumption, food),
    outlook('water', view.survivors * needs.waterPerSurvivorPerDay * consumption, view.stock.water),
    outlook('heat', nightFuel(season, weather, data) * consumption, fuel),
  ];
}

export interface LedgerRow {
  resource: ResourceId;
  stock: number;
  bySource: Partial<Record<FlowSource, number>>;
  today: number;
  yesterday: number | null;
}

/** Rows for the ledger panel: every resource held or moved today or yesterday. */
export function ledgerRows(view: EconomyView): LedgerRow[] {
  return RESOURCE_IDS.filter(
    (id) =>
      view.stock[id] > 0 ||
      view.today.flows[id] !== undefined ||
      view.yesterday?.flows[id] !== undefined,
  ).map((resource) => ({
    resource,
    stock: view.stock[resource],
    bySource: { ...view.today.flows[resource] },
    today: netFlow(view.today, resource),
    yesterday: view.yesterday ? netFlow(view.yesterday, resource) : null,
  }));
}

/** Sources that appear anywhere in a day, in their canonical order. */
export function usedSources(day: LedgerDay): FlowSource[] {
  return FLOW_SOURCES.filter((source) =>
    Object.values(day.flows).some((bySource) => bySource?.[source] !== undefined),
  );
}

export const describeModifier = (m: Modifier): string => {
  const percent = Math.round((m.factor - 1) * 100);
  return `${percent > 0 ? '+' : ''}${percent}% ${m.target}`;
};
