import {
  type DestinationDef,
  type DestinationId,
  type GameData,
  type MishapId,
  type ResourceId,
} from '@frontier/game-data';
import {
  rationsFor,
  ticksPerDay,
  type EconomyView,
  type ExpeditionLogEntry,
  type ExpeditionOutcome,
  type ExpeditionView,
  type SurvivorView,
  type TurnBackReason,
} from '@frontier/simulation';
import { formatAmount } from './economyModel';
import { skillLines } from './survivorModel';

/** "A day", "1½ days", "3 days". */
export function formatDays(days: number): string {
  const halves = Math.max(1, Math.round(days * 2));
  const whole = Math.floor(halves / 2);
  const half = halves % 2 === 1;
  if (whole === 0) return 'half a day';
  if (whole === 1 && !half) return 'a day';
  return `${whole}${half ? '½' : ''} days`;
}

/** How dangerous a destination is, in words, for its base daily chance. */
export function dangerLabel(danger: number): { label: string; tone: 'low' | 'mid' | 'high' } {
  if (danger < 0.06) return { label: 'Safe', tone: 'low' };
  if (danger < 0.1) return { label: 'Risky', tone: 'mid' };
  return { label: 'Dangerous', tone: 'high' };
}

/** What the destination may yield, by resource name. */
export const findNames = (data: GameData, dest: DestinationDef): string[] =>
  dest.finds.map((f) => data.resources[f.resource].name);

/** Days of rations for the whole journey as planned. */
export const plannedDays = (dest: DestinationDef): number =>
  Math.ceil(dest.travelDays * 2 + dest.searchDays);

/** The least rations a party may carry: there and back. */
export const leastDays = (dest: DestinationDef): number => Math.ceil(dest.travelDays * 2);

/** Days of searching a given amount of rations allows (0 means they will turn back). */
export const searchDaysFor = (dest: DestinationDef, rations: number): number =>
  Math.max(0, Math.min(dest.searchDays, Math.floor(rations - dest.travelDays * 2)));

/** Milli-nutrition of all food in the stores. */
export function storedNutrition(economy: EconomyView, data: GameData): number {
  let total = 0;
  for (const [id, amount] of Object.entries(economy.stock)) {
    total += amount * (data.resources[id as ResourceId].nutrition ?? 0);
  }
  return total;
}

export interface RationCheck {
  /** Milli-nutrition and milli-water the party will carry. */
  readonly nutrition: number;
  readonly water: number;
  readonly enoughFood: boolean;
  readonly enoughWater: boolean;
}

/** What the rations cost and whether the stores can spare them. */
export function rationCheck(
  data: GameData,
  economy: EconomyView,
  people: number,
  days: number,
): RationCheck {
  const need = rationsFor(people, days, data);
  return {
    nutrition: need.nutrition,
    water: need.water,
    enoughFood: storedNutrition(economy, data) >= need.nutrition,
    enoughWater: economy.stock.water >= need.water,
  };
}

export interface Candidate {
  readonly survivor: SurvivorView;
  /** Level in the destination's skill. */
  readonly level: number;
  /** Why they cannot go, if they cannot. */
  readonly unfit: string | null;
}

/** Everyone in the settlement, best at the destination's skill first, unfit last. */
export function candidates(
  data: GameData,
  survivors: readonly SurvivorView[],
  dest: DestinationDef,
): Candidate[] {
  return survivors
    .map((survivor) => {
      const line = skillLines(data, survivor).find((l) => l.skill === dest.skill);
      const unfit =
        survivor.condition !== null
          ? survivor.condition.kind === 'injury'
            ? 'Injured'
            : 'Ill'
          : survivor.patientAt !== null
            ? 'In care'
            : null;
      return { survivor, level: line?.level ?? 1, unfit };
    })
    .sort(
      (a, b) =>
        Number(a.unfit !== null) - Number(b.unfit !== null) ||
        b.level - a.level ||
        a.survivor.id - b.survivor.id,
    );
}

/** What the party is doing, e.g. "On the road to the empty town". */
export function phaseText(data: GameData, e: ExpeditionView): string {
  const name = data.expeditions.destinations[e.destination].name;
  const place = name.charAt(0).toLowerCase() + name.slice(1);
  if (e.phase === 'outbound') return `On the road to ${place}`;
  if (e.phase === 'searching') return `Searching ${place}`;
  return e.turnedBack ? `Turned back from ${place}` : `On the way home from ${place}`;
}

/** "Back in about 2 days", "Back within the day". */
export function returnText(data: GameData, e: ExpeditionView, tick: number): string {
  const days = (e.expectedBack - tick) / ticksPerDay(data);
  if (days <= 0.5) return 'Back within the day';
  return `Back in about ${formatDays(days)}`;
}

export const TURN_BACK_TEXT: Record<TurnBackReason, string> = {
  recalled: 'called back',
  supplies: 'rations running short',
  hurt: 'someone badly hurt',
};

const MISHAP_TEXT: Record<MishapId, (name: string | null, detail: string | null) => string> = {
  injury: (name) => `${name ?? 'Someone'} was hurt in a fall`,
  illness: (name, detail) => `${name ?? 'Someone'} fell ill${detail ? ` with ${detail}` : ''}`,
  lostSupplies: () => 'Rations were lost crossing a river',
  attack: () => 'Attacked by animals in the night',
  delay: () => 'Bad weather held them up',
};

/** One line of an expedition's log. */
export function logText(data: GameData, entry: ExpeditionLogEntry): string {
  switch (entry.kind) {
    case 'arrived':
      return 'Arrived and began searching';
    case 'found': {
      const id = entry.detail as ResourceId | null;
      return id && id in data.resources
        ? `Found ${data.resources[id].name.toLowerCase()}`
        : 'Found something';
    }
    case 'died':
      return `${entry.name ?? 'Someone'} died`;
    case 'turnedBack':
      return `Turned back: ${TURN_BACK_TEXT[(entry.detail ?? 'recalled') as TurnBackReason]}`;
    case 'illness': {
      const disease = entry.detail as keyof GameData['diseases'] | null;
      const name = disease && disease in data.diseases ? data.diseases[disease].name : null;
      return MISHAP_TEXT.illness(entry.name, name?.toLowerCase() ?? null);
    }
    default:
      return MISHAP_TEXT[entry.kind](entry.name, entry.detail);
  }
}

/** "12 food, 3 medicine" from milli-units. */
export function haulText(data: GameData, haul: Readonly<Partial<Record<ResourceId, number>>>) {
  const parts = Object.entries(haul)
    .filter(([, amount]) => (amount ?? 0) > 0)
    .map(
      ([id, amount]) =>
        `${formatAmount(amount ?? 0)} ${data.resources[id as ResourceId].name.toLowerCase()}`,
    );
  return parts.length > 0 ? parts.join(', ') : null;
}

/** The notification for a party coming home. */
export function returnNotice(
  data: GameData,
  event: {
    destination: DestinationId;
    outcome: ExpeditionOutcome;
    reason: TurnBackReason | null;
    names: readonly string[];
    lost: readonly string[];
    haul: Readonly<Partial<Record<ResourceId, number>>>;
  },
): { tone: 'highlight' | 'info' | 'warning'; title: string; body: string } {
  const place = data.expeditions.destinations[event.destination].name;
  const haul = haulText(data, event.haul);
  const brought = haul ? `They brought back ${haul}.` : 'They came back empty-handed.';
  if (event.outcome === 'losses') {
    return {
      tone: 'warning',
      title: `The party is back from ${place.charAt(0).toLowerCase() + place.slice(1)}`,
      body: `${event.lost.join(' and ')} did not come home. ${brought}`,
    };
  }
  if (event.outcome === 'cutShort') {
    return {
      tone: 'info',
      title: 'The party came home early',
      body: `Turned back (${TURN_BACK_TEXT[event.reason ?? 'recalled']}). ${brought}`,
    };
  }
  return { tone: 'highlight', title: 'The expedition is home', body: brought };
}

/** A notification for something going wrong on the road. */
export function mishapNotice(event: { mishap: MishapId; name: string | null }): string {
  return MISHAP_TEXT[event.mishap](event.name, null);
}

export const totalAway = (expeditions: readonly ExpeditionView[]): number =>
  expeditions.reduce((n, e) => n + e.members.length, 0);
