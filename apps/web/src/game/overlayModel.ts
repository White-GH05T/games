import type { GameData } from '@frontier/game-data';
import type { BuildingView, RaidStage } from '@frontier/simulation';
import { statusMarker } from '../render/world/buildingModels';

/** The short label shown above a building on hover: its name and how it is staffed. */
export function buildingLabel(
  data: GameData,
  b: Pick<BuildingView, 'type' | 'level' | 'construction' | 'workers' | 'status'>,
): { text: string; tone: 'warning' | 'danger' | null } {
  const def = data.buildings[b.type];
  const level = def.levels[b.level - 1];
  const name = level && level.name !== def.name && b.level > 1 ? level.name : def.name;
  const tone = statusMarker(b.status);
  if (b.level === 0 && b.construction) {
    const share = Math.floor(
      (b.construction.progress / Math.max(1, b.construction.required)) * 100,
    );
    return { text: `${name} · being built ${share}%`, tone };
  }
  const slots = level?.workers ?? 0;
  if (slots === 0) return { text: name, tone };
  return { text: `${name} · ${b.workers}/${slots} worker${slots === 1 ? '' : 's'}`, tone };
}

const RAID_DOING: Record<RaidStage, string> = {
  approaching: 'approaching',
  breaching: 'breaking in',
  fighting: 'attacking',
  fleeing: 'fleeing',
};

/** The red marker over a band of raiders or a wolf pack. */
export function threatLabel(
  kind: 'raid' | 'wolves',
  size: number,
  stage: RaidStage | null,
  hunting: boolean,
): { text: string; tone: 'danger' | 'warning' } {
  if (kind === 'raid') {
    const who = `${size} bandit${size === 1 ? '' : 's'}`;
    return {
      text: `⚔ ${who}${stage ? ` ${RAID_DOING[stage]}` : ''}`,
      tone: stage === 'fleeing' ? 'warning' : 'danger',
    };
  }
  const who = `${size} wol${size === 1 ? 'f' : 'ves'}`;
  return {
    text: `🐺 ${who}${hunting ? ' hunting' : ' leaving'}`,
    tone: hunting ? 'danger' : 'warning',
  };
}

/**
 * Where to draw a marker for a point projected to the screen: the point itself while it
 * is in view, else where the line from the screen's centre towards it meets the edge
 * (kept clear of the HUD bars). `angle` turns an up-pointing arrow towards the point.
 */
export function edgePoint(
  p: { x: number; y: number; front: boolean },
  width: number,
  height: number,
  edge: { top: number; bottom: number; side: number },
): { x: number; y: number; angle: number; offscreen: boolean } {
  const inside =
    p.front &&
    p.x >= edge.side &&
    p.x <= width - edge.side &&
    p.y >= edge.top &&
    p.y <= height - edge.bottom;
  if (inside) return { x: p.x, y: p.y, angle: Math.PI, offscreen: false };
  const cx = width / 2;
  const cy = (edge.top + height - edge.bottom) / 2;
  // Behind the camera the projection mirrors through the centre.
  let dx = p.front ? p.x - cx : cx - p.x;
  let dy = p.front ? p.y - cy : cy - p.y;
  if (dx === 0 && dy === 0) dy = 1;
  const halfW = Math.max(1, cx - edge.side);
  const halfH = Math.max(1, (height - edge.bottom - edge.top) / 2);
  const t = Math.min(halfW / Math.abs(dx || 1e-9), halfH / Math.abs(dy || 1e-9));
  dx *= t;
  dy *= t;
  return { x: cx + dx, y: cy + dy, angle: Math.atan2(dx, -dy), offscreen: true };
}

const COMPASS = [
  'north',
  'north-east',
  'east',
  'south-east',
  'south',
  'south-west',
  'west',
  'north-west',
];

/**
 * The compass direction from one point to another (tile coordinates; north is +z, the top
 * of the minimap, and east is +x), e.g. "north-east"; null when they are the same spot.
 */
export function compassDirection(
  from: { x: number; z: number },
  to: { x: number; z: number },
): string | null {
  const dx = to.x - from.x;
  const dz = to.z - from.z;
  if (Math.hypot(dx, dz) < 1) return null;
  // 0 = north (+z), turning clockwise through east (+x).
  const angle = Math.atan2(dx, dz);
  const index = Math.round(angle / (Math.PI / 4));
  return COMPASS[(index + 8) % 8] ?? null;
}
