import { type ReactNode } from 'react';
import {
  ChessBishop,
  ChessKing,
  ChessKnight,
  ChessPawn,
  ChessQueen,
  ChessRook,
  Crown,
  Flag,
  Flame,
  Leaf,
  Shuffle,
  Skull,
  Sparkles,
  Swords,
  type LucideIcon,
} from 'lucide-react';
import {
  BISHOP,
  KNIGHT,
  QUEEN,
  ROOK,
  type Color,
  type PieceType,
  type Status,
} from '@frontier/shared/chess';
import { LEVEL_INFO, LEVELS, type Level } from '../../arcade/chess/ai';
import type { Record3, SidePick } from '../../arcade/chess/meta';

export const GOLD = '#e8b84a';

export const PIECE_ICONS: Record<PieceType, LucideIcon> = {
  p: ChessPawn,
  n: ChessKnight,
  b: ChessBishop,
  r: ChessRook,
  q: ChessQueen,
  k: ChessKing,
};

export const colorName = (c: Color) => (c === 'w' ? 'White' : 'Black');

export function Button({
  children,
  onClick,
  tone = 'gold',
  label,
  testId,
  disabled,
  autoFocus,
}: {
  children: ReactNode;
  onClick: () => void;
  tone?: 'gold' | 'plain';
  label?: string;
  testId?: string;
  disabled?: boolean;
  autoFocus?: boolean;
}) {
  const tones = {
    gold: 'bg-gradient-to-b from-[#ffe7a3] to-[#c98a1f] text-[#3b2208] shadow-[0_5px_0_#6b440c,0_0_26px_rgba(232,184,74,0.45)]',
    plain: 'bg-white/12 text-white shadow-[0_4px_0_rgba(0,0,0,0.35)]',
  };
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      data-testid={testId}
      disabled={disabled}
      autoFocus={autoFocus}
      className={`inline-flex items-center justify-center gap-2 rounded-2xl px-6 py-3 font-display text-lg font-extrabold tracking-wide uppercase transition-transform active:translate-y-1 disabled:opacity-40 ${tones[tone]}`}
    >
      {children}
    </button>
  );
}

export const ICON_BUTTON =
  'grid h-10 w-10 place-items-center rounded-xl border border-white/15 bg-black/55 text-white backdrop-blur transition-colors hover:bg-white/15 disabled:opacity-35';

export function IconButton({
  icon: Icon,
  label,
  onClick,
  disabled,
  testId,
}: {
  icon: LucideIcon;
  label: string;
  onClick: () => void;
  disabled?: boolean;
  testId?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      title={label}
      data-testid={testId}
      className={ICON_BUTTON}
    >
      <Icon className="h-5 w-5" aria-hidden="true" />
    </button>
  );
}

export function Panel({ children }: { children: ReactNode }) {
  return (
    <div className="safe-area absolute inset-0 z-20 grid place-items-center overflow-y-auto bg-[#0b0616]/55 p-3 backdrop-blur-sm">
      <div className="flex w-full max-w-md flex-col items-center gap-4 rounded-3xl border border-[#e8b84a]/30 bg-gradient-to-b from-[#2a1846]/95 to-[#120a20]/95 p-5 text-center shadow-[0_0_60px_rgba(232,184,74,0.22)] sm:p-6">
        {children}
      </div>
    </div>
  );
}

export function Segmented<T extends string>({
  label,
  value,
  options,
  onPick,
}: {
  label: string;
  value: T;
  options: { id: T; label: string; icon: LucideIcon }[];
  onPick: (v: T) => void;
}) {
  return (
    <div className="w-full">
      <div className="mb-1.5 text-left text-[11px] font-bold tracking-wide text-white/60 uppercase">
        {label}
      </div>
      <div
        className="grid gap-2"
        style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}
        role="group"
        aria-label={label}
      >
        {options.map((o) => {
          const on = o.id === value;
          return (
            <button
              key={o.id}
              type="button"
              aria-pressed={on}
              onClick={() => onPick(o.id)}
              className="flex items-center justify-center gap-2 rounded-xl border-2 px-1 py-2.5 text-sm font-extrabold whitespace-nowrap text-white transition-colors"
              style={{
                borderColor: on ? GOLD : 'rgba(255,255,255,0.1)',
                background: on ? 'rgba(232,184,74,0.16)' : 'rgba(255,255,255,0.04)',
              }}
            >
              <o.icon
                className={`h-4 w-4 shrink-0 ${options.length > 2 ? 'max-[380px]:hidden' : ''}`}
                style={{ color: on ? GOLD : '#ffffffaa' }}
                aria-hidden="true"
              />
              {o.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}

const LEVEL_ICONS: Record<Level, LucideIcon> = {
  easy: Leaf,
  normal: Swords,
  difficult: Flame,
  hell: Skull,
};

/** How hard the computer plays, with the player's record against that level. */
export function LevelPicker({
  level: picked,
  record,
  blurbs,
  onPick,
}: {
  level: Level;
  record: Record<Level, Record3>;
  /** What to say about each level, if not the usual. */
  blurbs?: Record<Level, string>;
  onPick: (l: Level) => void;
}) {
  const info = LEVEL_INFO[picked];
  const rec = record[picked];
  return (
    <div className="w-full" data-testid="chess-levels">
      <div className="mb-1.5 text-left text-[11px] font-bold tracking-wide text-white/60 uppercase">
        Computer level
      </div>
      <div
        className="grid grid-cols-2 gap-2 sm:grid-cols-4"
        role="group"
        aria-label="Computer level"
      >
        {LEVELS.map((l) => {
          const m = LEVEL_INFO[l];
          const Icon = LEVEL_ICONS[l];
          const on = l === picked;
          return (
            <button
              key={l}
              type="button"
              onClick={() => onPick(l)}
              aria-pressed={on}
              aria-label={`${m.label} level, win ${m.prize} crowns`}
              className="flex flex-col items-center gap-0.5 rounded-xl border-2 px-2 py-2 transition-colors"
              style={{
                borderColor: on ? m.color : 'rgba(255,255,255,0.1)',
                background: on ? `${m.color}24` : 'rgba(255,255,255,0.04)',
                boxShadow: on ? `0 0 18px ${m.color}55` : 'none',
              }}
            >
              <Icon className="h-5 w-5" style={{ color: m.color }} aria-hidden="true" />
              <span className="font-display text-sm font-extrabold text-white">{m.label}</span>
              <span className="flex items-center gap-1 text-[11px] font-bold text-[#ffd84d]">
                <Crown className="h-3 w-3" aria-hidden="true" />
                {m.prize}
              </span>
            </button>
          );
        })}
      </div>
      <p className="mt-2 text-left text-xs text-white/60">
        <span className="font-bold" style={{ color: info.color }}>
          {info.label}:
        </span>{' '}
        {blurbs?.[picked] ?? info.blurb} Win {info.prize} crowns, or {Math.floor(info.prize / 3)}{' '}
        for a draw.
        {rec.won + rec.lost + rec.drawn > 0
          ? ` Your record: ${rec.won} won, ${rec.lost} lost, ${rec.drawn} drawn.`
          : ''}
      </p>
    </div>
  );
}

export function SidePicker({ side, onPick }: { side: SidePick; onPick: (s: SidePick) => void }) {
  return (
    <Segmented<SidePick>
      label="Play as"
      value={side}
      options={[
        { id: 'w', label: 'White', icon: ChessKing },
        { id: 'b', label: 'Black', icon: ChessQueen },
        { id: 'random', label: 'Random', icon: Shuffle },
      ]}
      onPick={onPick}
    />
  );
}

/** For two people on one device. */
export function TurnBoard({ on, onPick }: { on: boolean; onPick: (on: boolean) => void }) {
  return (
    <label className="flex w-full cursor-pointer items-center justify-between gap-3 rounded-xl border border-white/10 bg-white/5 px-3 py-2.5 text-left text-sm font-bold text-white">
      Turn the board for each player
      <input
        type="checkbox"
        checked={on}
        onChange={(e) => onPick(e.target.checked)}
        className="h-5 w-5 accent-[#e8b84a]"
      />
    </label>
  );
}

/** Normal chess or Madness. */
export function RulesPicker({
  madness,
  onPick,
}: {
  madness: boolean;
  onPick: (on: boolean) => void;
}) {
  return (
    <Segmented
      label="Rules"
      value={madness ? 'madness' : 'classic'}
      options={[
        { id: 'classic', label: 'Classic', icon: ChessKing },
        { id: 'madness', label: 'Madness', icon: Sparkles },
      ]}
      onPick={(id) => {
        if ((id === 'madness') !== madness) onPick(id === 'madness');
      }}
    />
  );
}

export function Promotion({
  color,
  onPick,
  onCancel,
}: {
  color: Color;
  onPick: (type: number) => void;
  onCancel: () => void;
}) {
  const options = [
    { type: QUEEN, name: 'Queen', icon: ChessQueen },
    { type: ROOK, name: 'Rook', icon: ChessRook },
    { type: BISHOP, name: 'Bishop', icon: ChessBishop },
    { type: KNIGHT, name: 'Knight', icon: ChessKnight },
  ];
  return (
    <Panel>
      <h2 className="font-display text-2xl font-extrabold text-white">Promote your pawn</h2>
      <div className="grid w-full grid-cols-4 gap-2">
        {options.map((o) => (
          <button
            key={o.type}
            type="button"
            onClick={() => onPick(o.type)}
            aria-label={`Promote to ${o.name}`}
            className="flex flex-col items-center gap-1 rounded-xl border-2 border-white/10 bg-white/5 py-3 text-xs font-extrabold text-white hover:border-[#e8b84a]"
          >
            <o.icon
              className="h-9 w-9"
              style={{ color: color === 'w' ? '#f2e7d3' : '#a99fc0' }}
              aria-hidden="true"
            />
            {o.name}
          </button>
        ))}
      </div>
      <Button tone="plain" onClick={onCancel}>
        Cancel
      </Button>
    </Panel>
  );
}

/** Why a game was drawn. */
export const DRAWN: Partial<Record<Status, string>> = {
  stalemate: 'Stalemate: no legal moves, but no check.',
  'fifty-moves': 'Fifty moves without a capture or pawn move.',
  repetition: 'The same position came up three times.',
  insufficient: 'Neither side has enough pieces left to mate.',
};

export function Resign({ onYes, onNo }: { onYes: () => void; onNo: () => void }) {
  return (
    <Panel>
      <Flag className="h-10 w-10 text-[#e8b84a]" aria-hidden="true" />
      <h2 className="font-display text-2xl font-extrabold text-white">Resign this game?</h2>
      <div className="flex gap-3">
        <Button onClick={onYes} testId="chess-resign-confirm">
          Resign
        </Button>
        <Button tone="plain" onClick={onNo} autoFocus>
          Keep playing
        </Button>
      </div>
    </Panel>
  );
}
