import {
  Ban,
  ChevronUp,
  CircleDashed,
  CircleDot,
  Clover,
  Crosshair,
  EyeOff,
  Flag,
  Flame,
  FlipHorizontal2,
  Ghost,
  Heart,
  Leaf,
  Magnet,
  Minimize2,
  Mountain,
  Skull,
  Snowflake,
  Star,
  Swords,
  Undo2,
  Wind,
  type LucideIcon,
} from 'lucide-react';
import { colorOf } from '../../arcade/carrom/madness/art';
import { cornersOf, makeBoard } from '../../arcade/carrom/madness/board';
import type { MadLevel, PowerId, TaskKind } from '../../arcade/carrom/madness/powers';

export const POWER_ICONS: Record<PowerId, LucideIcon> = {
  life: Heart,
  giant: CircleDot,
  magnet: Magnet,
  aim: Crosshair,
  lucky: Clover,
  comeback: Undo2,
  stones: Mountain,
  lid: Ban,
  ghost: Ghost,
  trap: CircleDashed,
  mirror: FlipHorizontal2,
  tiny: Minimize2,
  wind: Wind,
  ice: Snowflake,
  dark: EyeOff,
};

export const LEVEL_ICONS: Record<MadLevel, LucideIcon> = {
  easy: Leaf,
  normal: Swords,
  difficult: Flame,
  hell: Skull,
};

/** The same signs as on the coins. */
export function TaskIcon({ kind, className = '' }: { kind: TaskKind; className?: string }) {
  if (kind === 'combo')
    return (
      <svg viewBox="0 0 24 24" className={className} aria-hidden="true" fill="currentColor">
        <circle cx="7" cy="12" r="5" />
        <circle cx="17" cy="12" r="5" />
      </svg>
    );
  const Icon = { pot: Star, bank: ChevronUp, corner: Flag }[kind];
  return (
    <Icon
      className={className}
      strokeWidth={kind === 'bank' ? 4 : 2}
      fill={kind === 'bank' ? 'none' : 'currentColor'}
      aria-hidden="true"
    />
  );
}

/** A coin in one of the players' colours. */
export function Coin({ color, className = 'h-5 w-5' }: { color: number; className?: string }) {
  const { face, edge, ring } = colorOf(color);
  return (
    <span
      className={`inline-block shrink-0 rounded-full ${className}`}
      style={{
        background: `radial-gradient(circle at 35% 30%, ${face[0]}, ${face[1]} 55%, ${face[2]})`,
        boxShadow: `inset 0 0 0 2px ${ring}, 0 2px 0 ${edge}, 0 0 0 1px rgba(255,255,255,0.14)`,
      }}
      aria-hidden="true"
    />
  );
}

/** The outline of the board for so many players. */
export function Shape({ players, className = '' }: { players: number; className?: string }) {
  const corners = cornersOf(makeBoard(players).walls);
  const xs = corners.map((p) => p.x);
  const ys = corners.map((p) => p.y);
  const [x, y] = [Math.min(...xs), Math.min(...ys)];
  const [w, h] = [Math.max(...xs) - x, Math.max(...ys) - y];
  const pad = Math.max(w, h) * 0.08;
  return (
    <svg
      viewBox={`${x - pad} ${y - pad} ${w + pad * 2} ${h + pad * 2}`}
      className={className}
      aria-hidden="true"
    >
      <polygon
        points={corners.map((p) => `${p.x},${p.y}`).join(' ')}
        fill="currentColor"
        fillOpacity="0.22"
        stroke="currentColor"
        strokeWidth={pad}
        strokeLinejoin="round"
      />
    </svg>
  );
}
