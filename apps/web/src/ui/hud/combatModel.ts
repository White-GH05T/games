import type { GameData, ResourceId } from '@frontier/game-data';
import type { AssaultView, PointOfInterest } from '@frontier/simulation';
import { haulText } from './expeditionModel';

/**
 * What the stores can arm defenders with, best first, as a phrase such as
 * "steel blades and axes and picks", or null when they hold no arms at all.
 */
export function armsText(
  data: GameData,
  stock: Readonly<Record<ResourceId, number>> | null | undefined,
): string | null {
  if (!stock) return null;
  const names = data.combat.arms
    .filter((a) => stock[a.resource] >= a.perFighter * 1000)
    .map((a) => a.name.toLowerCase());
  if (names.length === 0) return null;
  if (names.length === 1) return names[0] as string;
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

/** The notification body when raiders are sighted. */
export function sightedText(
  data: GameData,
  stock: Readonly<Record<ResourceId, number>> | null | undefined,
): string {
  const arms = armsText(data, stock);
  return `Everyone fit to fight is going out to meet them, guards and tower crews first. The sick, the wounded and the worn out stay back. ${
    arms
      ? `They take up ${arms} from the stores.`
      : 'The stores hold no tools, iron or steel to arm them with.'
  }`;
}

/** Where a lair (wolf den or bandit camp) stands, for the tile inspector. */
export interface LairStatus {
  /** Cleared for good. */
  readonly cleared: boolean;
  /** The party out to clear it, if any. */
  readonly assault: AssaultView | null;
  /** One line on where things stand. */
  readonly text: string;
  /** What holds it, e.g. "wolves". */
  readonly foes: string;
}

export function lairStatus(
  data: GameData,
  poi: PointOfInterest,
  assaults: readonly AssaultView[],
  cleared: readonly number[],
): LairStatus | null {
  if (poi.kind !== 'wolfDen' && poi.kind !== 'banditCamp') return null;
  const foes = data.combat.assault[poi.kind].foes;
  if (cleared.includes(poi.id)) {
    return {
      cleared: true,
      assault: null,
      foes,
      text: 'Cleared: nothing comes from here any more',
    };
  }
  const assault = assaults.find((a) => a.poi === poi.id) ?? null;
  if (!assault) {
    return {
      cleared: false,
      assault: null,
      foes,
      text: `Held by ${foes}. Send fighters to clear it for good.`,
    };
  }
  const n = assault.members.length;
  const party = `A party of ${n} fighter${n === 1 ? '' : 's'}`;
  return {
    cleared: false,
    assault,
    foes,
    text:
      assault.stage === 'marching'
        ? `${party} is marching on it`
        : `${party} is fighting there: ${assault.foes} ${foes} still standing`,
  };
}

/** The notification for a party's attack on a lair ending. */
export function assaultNotice(
  data: GameData,
  event: {
    readonly kind: PointOfInterest['kind'];
    readonly outcome: 'cleared' | 'beaten' | 'recalled';
    readonly fighters: number;
    readonly lost: number;
    readonly goods: Readonly<Partial<Record<ResourceId, number>>>;
  },
): { tone: 'highlight' | 'warning' | 'info'; title: string; body: string } {
  const place = data.poiKinds[event.kind].name.toLowerCase();
  const lost = event.lost === 0 ? '' : ` ${event.lost} of the ${event.fighters} did not come back.`;
  if (event.outcome === 'cleared') {
    const goods = haulText(data, event.goods);
    return {
      tone: 'highlight',
      title: `The ${place} is cleared`,
      body: `Nothing will come from it again.${goods ? ` They bring home ${goods}.` : ''}${lost}`,
    };
  }
  if (event.outcome === 'beaten') {
    return {
      tone: 'warning',
      title: `The attack on the ${place} failed`,
      body: `No one was left fit to fight, and the party is coming home.${lost} More fighters, arms or practice may carry it next time.`,
    };
  }
  return {
    tone: 'info',
    title: `The party sent to the ${place} is coming home`,
    body: `They were called back before it was cleared.${lost}`,
  };
}
