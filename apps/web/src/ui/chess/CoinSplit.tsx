import { useState } from 'react';
import { Check, Coins, Minus, PiggyBank, Plus } from 'lucide-react';
import { typeOf, type Color, type PieceType } from '@frontier/shared/chess';
import { MIN_WORTH, SPLIT_KING } from '@frontier/shared/madness-chess';
import {
  adjust,
  randomSplit,
  saved,
  SPLITS,
  type SplitId,
} from '../../arcade/chess/madness/splits';
import { coinsText, PIECE_NAMES, sideName } from '../../arcade/chess/madness/words';
import { Button, GOLD, Panel, PIECE_ICONS } from './parts';

const BACK: readonly PieceType[] = [4, 2, 3, 5, 6, 3, 2, 4].map(typeOf);
const PAWNS = [8, 9, 10, 11, 12, 13, 14, 15];

const READY_MADE: { id: SplitId | 'random'; label: string }[] = [
  { id: 'balanced', label: 'Balanced' },
  { id: 'loyal', label: 'Loyal army' },
  { id: 'saver', label: 'Big storage' },
  { id: 'random', label: 'Surprise me' },
];

/** One player spreads their coins over their pieces. */
export function CoinSplit({
  who,
  alone,
  onDone,
}: {
  who: Color;
  /** Playing the computer, so there is only one person to talk to. */
  alone: boolean;
  onDone: (coins: number[]) => void;
}) {
  const [coins, setCoins] = useState<number[]>(SPLITS.balanced);
  const [picked, setPicked] = useState<number[]>([3]);
  const left = saved(coins);
  const type = (i: number) => (i < 8 ? BACK[i]! : 'p');
  const name = (i: number) => `${PIECE_NAMES[type(i)]} on the ${'abcdefgh'[i % 8]}-file`;
  const amounts = picked.map((i) => coins[i]!);
  const same = amounts.every((n) => n === amounts[0]);
  const what =
    picked.length > 1 ? 'All pawns' : name(picked[0]!).replace(/^./, (c) => c.toUpperCase());
  // White looks at the pawns from behind, so they stand above the back row.
  const cells = [...PAWNS, ...BACK.keys()];
  const steps = [-5, -1, 1, 5];

  return (
    <Panel>
      <div>
        <h2 className="font-display text-2xl font-extrabold text-white" data-testid="split-title">
          {alone ? 'Split your coins' : `${sideName(who)}, split your coins`}
        </h2>
        <p className="mt-1 text-xs text-white/65">
          {alone ? `You play ${sideName(who)}. ` : ''}A piece with more coins stays loyal for longer
          and costs more to bribe.
        </p>
      </div>
      <div className="grid w-full grid-cols-8 gap-1" role="group" aria-label="Your pieces">
        {cells.map((i) => {
          const king = i === SPLIT_KING;
          const on = picked.includes(i);
          const Icon = PIECE_ICONS[type(i)];
          return (
            <button
              key={i}
              type="button"
              disabled={king}
              aria-pressed={on}
              aria-label={king ? 'king, needs no coins' : `${name(i)}, ${coinsText(coins[i]!)}`}
              onClick={() => setPicked([i])}
              className="flex min-w-0 flex-col items-center rounded-lg border-2 py-1 transition-colors disabled:opacity-35"
              style={{
                borderColor: on ? GOLD : 'rgba(255,255,255,0.1)',
                background: on ? 'rgba(232,184,74,0.2)' : 'rgba(255,255,255,0.04)',
              }}
            >
              <Icon
                className="h-5 w-5 sm:h-6 sm:w-6"
                style={{ color: who === 'w' ? '#f2e7d3' : '#a99fc0' }}
                aria-hidden="true"
              />
              <span className="text-sm leading-tight font-extrabold text-[#ffd84d] tabular-nums">
                {king ? '–' : coins[i]}
              </span>
            </button>
          );
        })}
      </div>
      <div className="w-full">
        <div className="mb-2 flex h-6 items-center justify-between text-xs font-bold text-white/75">
          <span className="truncate" aria-live="polite">
            {what}
          </span>
          <button
            type="button"
            onClick={() => setPicked(PAWNS)}
            aria-pressed={picked.length > 1}
            className="shrink-0 rounded-full border border-white/20 px-3 py-1 text-white hover:bg-white/10 aria-pressed:border-[#e8b84a] aria-pressed:text-[#ffd84d]"
          >
            All pawns
          </button>
        </div>
        <div className="grid grid-cols-[1fr_1fr_1.3fr_1fr_1fr] items-center gap-1.5">
          {steps.map((step, k) => {
            const more = step > 0;
            const Icon = more ? Plus : Minus;
            return (
              <button
                key={step}
                type="button"
                aria-label={`${Math.abs(step)} ${more ? 'more' : 'less'}`}
                disabled={more ? left < picked.length : picked.every((i) => coins[i]! <= MIN_WORTH)}
                onClick={() => setCoins(adjust(coins, picked, step))}
                className="flex h-11 items-center justify-center rounded-xl border border-white/15 bg-white/8 text-base font-extrabold text-white active:bg-white/20 disabled:opacity-30"
                style={{ order: k < 2 ? k : k + 1 }}
              >
                <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                {Math.abs(step)}
              </button>
            );
          })}
          <span
            className="flex items-center justify-center gap-1.5 text-2xl font-extrabold text-[#ffd84d] tabular-nums"
            style={{ order: 2 }}
            data-testid="split-amount"
          >
            <Coins className="h-5 w-5" aria-hidden="true" />
            {same ? amounts[0] : '…'}
          </span>
        </div>
      </div>
      <div
        className="grid w-full grid-cols-2 gap-1.5 sm:grid-cols-4"
        role="group"
        aria-label="Ready-made splits"
      >
        {READY_MADE.map((r) => (
          <button
            key={r.id}
            type="button"
            onClick={() => setCoins(r.id === 'random' ? randomSplit() : SPLITS[r.id])}
            className="rounded-xl border border-white/12 bg-white/5 px-1 py-2 text-xs font-bold text-white hover:border-[#e8b84a]"
          >
            {r.label}
          </button>
        ))}
      </div>
      <div className="flex w-full items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-left">
          <PiggyBank className="h-7 w-7 text-[#ff8fc4]" aria-hidden="true" />
          <div>
            <div className="text-[11px] font-bold tracking-wide text-white/60 uppercase">
              Storage
            </div>
            <div
              className="text-2xl leading-none font-extrabold text-white tabular-nums"
              data-testid="split-storage"
            >
              {left}
            </div>
          </div>
        </div>
        <Button onClick={() => onDone(coins)} testId="split-done">
          <Check className="h-5 w-5" aria-hidden="true" />
          Done
        </Button>
      </div>
      <p className="text-[11px] text-white/50">
        Storage pays for bribes, buying, donating and breaking squares.
      </p>
    </Panel>
  );
}
