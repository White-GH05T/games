import type { FindingDef, GameData, PoiKindId, ResourceId } from '@frontier/game-data';
import type { PointOfInterest, SiteView, World } from '@frontier/simulation';
import { haulText } from './expeditionModel';

/** A finding of a kind of site, by id. */
export const findingDef = (data: GameData, kind: PoiKindId, id: string): FindingDef | undefined =>
  data.sites[kind]?.findings.find((f) => f.id === id);

export interface SiteStatus {
  /** Whether someone can still be sent to search it. */
  readonly searchable: boolean;
  /** One line on where the search stands. */
  readonly text: string;
  /** What was found, once searched. */
  readonly finding: { readonly name: string; readonly description: string } | null;
}

/** Where a site stands: never searched, being searched, or searched and what it held. */
export function siteStatus(
  data: GameData,
  poi: PointOfInterest,
  sites: readonly SiteView[],
): SiteStatus | null {
  const def = data.sites[poi.kind];
  if (!def) return null;
  const view = sites.find((s) => s.poi === poi.id);
  if (view?.finding) {
    const finding = findingDef(data, poi.kind, view.finding);
    return {
      searchable: false,
      text: 'Searched',
      finding: finding ? { name: finding.name, description: finding.description } : null,
    };
  }
  if (view && view.progress > 0) {
    return {
      searchable: true,
      text: `Being searched: ${Math.floor(view.progress / 10)}% done`,
      finding: null,
    };
  }
  return {
    searchable: true,
    text: `Not yet searched: about ${def.searchHours} hours of work for one person`,
    finding: null,
  };
}

/**
 * The searchable site a click on a tile means, if any: the nearest site whose area covers
 * it, that has been found and not yet searched through.
 */
export function searchableSiteAt(
  world: World,
  data: GameData,
  tile: number,
  explored: Uint8Array | null,
  sites: readonly SiteView[],
): PointOfInterest | null {
  const x = tile % world.size;
  const z = Math.floor(tile / world.size);
  let best: PointOfInterest | null = null;
  let bestDistance = Infinity;
  for (const poi of world.pois) {
    if (!data.sites[poi.kind]) continue;
    if (explored && explored[poi.z * world.size + poi.x] !== 1) continue;
    if (sites.some((s) => s.poi === poi.id && s.finding !== null)) continue;
    const d = Math.hypot(poi.x - x, poi.z - z);
    if (d <= poi.radius && d < bestDistance) {
      best = poi;
      bestDistance = d;
    }
  }
  return best;
}

/** Whether a site has been searched through. */
export const isSearched = (sites: readonly SiteView[], poi: number): boolean =>
  sites.some((s) => s.poi === poi && s.finding !== null);

/** The notification for a site searched through. */
export function searchNotice(
  data: GameData,
  event: {
    kind: PoiKindId;
    finding: string;
    names: readonly string[];
    goods: Readonly<Partial<Record<ResourceId, number>>>;
    joined: readonly string[];
    revealed: readonly number[];
  },
): { tone: 'highlight' | 'info'; title: string; body: string } {
  const place = data.poiKinds[event.kind].name.toLowerCase();
  const finding = findingDef(data, event.kind, event.finding);
  const title =
    finding && finding.type !== 'nothing' ? `${finding.name} found` : `The ${place} held nothing`;
  const parts = [finding?.description ?? ''];
  const goods = haulText(data, event.goods);
  if (goods) parts.push(`Brought back ${goods}.`);
  if (event.joined.length > 0) {
    parts.push(
      `${event.joined.join(' and ')} ${event.joined.length === 1 ? 'has' : 'have'} joined the settlement.`,
    );
  }
  if (event.revealed.length > 0) {
    parts.push(
      `It shows ${event.revealed.length === 1 ? 'another place' : `${event.revealed.length} other places`} on the map.`,
    );
  }
  return {
    tone: finding && finding.type !== 'nothing' ? 'highlight' : 'info',
    title,
    body: parts.filter(Boolean).join(' '),
  };
}
