import type { GameData, ResourceId } from '@frontier/game-data';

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
