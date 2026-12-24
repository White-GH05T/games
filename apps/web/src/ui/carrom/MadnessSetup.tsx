import { useState, type ReactNode } from 'react';
import { Cpu, Globe, Play, RotateCcw, Smartphone, Trophy, User } from 'lucide-react';
import { COLORS } from '../../arcade/carrom/madness/art';
import { MAX_PLAYERS, MIN_PLAYERS, SHAPE_NAMES } from '../../arcade/carrom/madness/board';
import { MAD_LEVEL_INFO, MAD_LEVELS, type MadLevel } from '../../arcade/carrom/madness/powers';
import {
  defaultName,
  NAME_LENGTH,
  paintSeat,
  tidyName,
  type MadSave,
} from '../../arcade/carrom/madness/setup';
import type { MadPlayer } from '../../arcade/carrom/madness/sim';
import { onlineAvailable } from '../../online/roomStore';
import { GameLogo } from '../components/GameLogo';
import { Coin, LEVEL_ICONS, Shape } from './looks';
import { ModeToggle, type CarromPlay } from './ModeToggle';

export const MAD_BUTTON =
  'inline-flex items-center justify-center gap-2 rounded-2xl px-5 py-3 text-base font-extrabold tracking-wide uppercase transition-transform active:translate-y-1';
export const MAD_GOLD =
  'bg-gradient-to-b from-[#ffe98a] to-[#f0a91f] text-[#3a2000] shadow-[0_5px_0_#8a5600,0_0_26px_rgba(255,216,77,0.3)]';
export const MAD_PLAIN = 'bg-white/12 text-white shadow-[0_4px_0_rgba(0,0,0,0.35)]';

function CountPicker({ count, onPick }: { count: number; onPick: (n: number) => void }) {
  const counts = Array.from({ length: MAX_PLAYERS - MIN_PLAYERS + 1 }, (_, i) => i + MIN_PLAYERS);
  return (
    <div className="grid w-full grid-cols-7 gap-1.5" role="group" aria-label="Number of players">
      {counts.map((n) => {
        const on = n === count;
        return (
          <button
            key={n}
            type="button"
            aria-pressed={on}
            aria-label={`${n} players, ${SHAPE_NAMES[n]}`}
            onClick={() => onPick(n)}
            className={`flex flex-col items-center gap-1 rounded-xl border-2 py-1.5 transition-colors ${
              on
                ? 'border-[#ffd84d] bg-[#ffd84d]/15 text-[#ffd84d]'
                : 'border-white/10 bg-white/4 text-white/60 hover:text-white'
            }`}
          >
            <Shape players={n} className="h-6 w-6" />
            <span className="text-sm leading-none font-extrabold">{n}</span>
          </button>
        );
      })}
    </div>
  );
}

function SeatRow({
  seats,
  seat,
  open,
  onOpen,
  onChange,
}: {
  seats: MadPlayer[];
  seat: number;
  open: boolean;
  onOpen: () => void;
  onChange: (seats: MadPlayer[]) => void;
}) {
  const player = seats[seat]!;
  const set = (change: Partial<MadPlayer>) =>
    onChange(seats.map((s, i) => (i === seat ? { ...s, ...change } : s)));
  const Kind = player.computer ? Cpu : User;
  return (
    <li className="rounded-xl bg-white/5 p-1.5">
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={onOpen}
          aria-expanded={open}
          aria-label={`Colour of player ${seat + 1}: ${COLORS[player.color]!.name}`}
          className={`grid h-9 w-9 shrink-0 place-items-center rounded-lg border ${
            open ? 'border-[#ffd84d]' : 'border-white/15'
          } bg-black/30`}
        >
          <Coin color={player.color} className="h-6 w-6" />
        </button>
        <input
          value={player.name}
          maxLength={NAME_LENGTH}
          onChange={(e) => set({ name: tidyName(e.target.value) })}
          onBlur={() => set({ name: player.name.trim() || defaultName(seat, player.computer) })}
          aria-label={`Name of player ${seat + 1}`}
          className="h-9 min-w-0 flex-1 rounded-lg border border-white/10 bg-black/30 px-2.5 text-base font-bold text-white outline-none focus:border-[#ffd84d] sm:text-sm"
        />
        <button
          type="button"
          onClick={() => {
            const computer = !player.computer;
            // A name nobody has touched changes with the kind of player.
            const untouched = player.name === defaultName(seat, player.computer);
            set({ computer, ...(untouched ? { name: defaultName(seat, computer) } : {}) });
          }}
          aria-label={`Player ${seat + 1} is a ${player.computer ? 'computer' : 'person'}. Change`}
          className={`flex h-9 w-[6.6rem] shrink-0 items-center justify-center gap-1.5 rounded-lg text-xs font-extrabold ${
            player.computer ? 'bg-white/10 text-white/75' : 'bg-[#ffd84d] text-[#3a2000]'
          }`}
        >
          <Kind className="h-4 w-4" aria-hidden="true" />
          {player.computer ? 'Computer' : 'Person'}
        </button>
      </div>
      {open ? (
        <div
          className="mt-1.5 grid grid-cols-10 gap-1 rounded-lg bg-black/30 p-1.5"
          role="group"
          aria-label={`Colours for player ${seat + 1}`}
        >
          {COLORS.map((c, i) => (
            <button
              key={c.id}
              type="button"
              aria-label={c.name}
              aria-pressed={i === player.color}
              onClick={() => onChange(paintSeat(seats, seat, i))}
              className={`grid aspect-square place-items-center rounded-lg ${
                i === player.color ? 'bg-white/25' : 'hover:bg-white/10'
              }`}
            >
              <Coin color={i} className="h-5 w-5 sm:h-6 sm:w-6" />
            </button>
          ))}
        </div>
      ) : null}
    </li>
  );
}

export function LevelPicker({
  level,
  onPick,
}: {
  level: MadLevel;
  onPick: (level: MadLevel) => void;
}) {
  const info = MAD_LEVEL_INFO[level];
  return (
    <div className="w-full">
      <div className="grid grid-cols-4 gap-1.5" role="group" aria-label="Level">
        {MAD_LEVELS.map((l) => {
          const m = MAD_LEVEL_INFO[l];
          const Icon = LEVEL_ICONS[l];
          const on = l === level;
          return (
            <button
              key={l}
              type="button"
              aria-pressed={on}
              aria-label={`${m.label} level, ${m.prize} ${m.prize === 1 ? 'trophy' : 'trophies'} for each computer you beat`}
              onClick={() => onPick(l)}
              className="flex flex-col items-center gap-0.5 rounded-xl border-2 px-1 py-1.5 transition-colors"
              style={{
                borderColor: on ? m.color : 'rgba(255,255,255,0.1)',
                background: on ? `${m.color}24` : 'rgba(255,255,255,0.04)',
              }}
            >
              <Icon className="h-5 w-5" style={{ color: m.color }} aria-hidden="true" />
              <span className="text-xs font-extrabold text-white">{m.label}</span>
              <span className="flex items-center gap-0.5 text-[11px] font-bold text-[#ffd84d]">
                <Trophy className="h-3 w-3" aria-hidden="true" />
                {m.prize}
              </span>
            </button>
          );
        })}
      </div>
      <p className="mt-1.5 h-8 text-left text-xs leading-4 text-white/65">
        <span className="font-bold" style={{ color: info.color }}>
          {info.label}:
        </span>{' '}
        {info.blurb}
      </p>
    </div>
  );
}

/** Everyone on this device, or each on their own. */
export type MadPlace = 'here' | 'online';

function PlaceToggle({ place, onPick }: { place: MadPlace; onPick: (place: MadPlace) => void }) {
  if (!onlineAvailable) return null;
  return (
    <div
      className="grid w-full grid-cols-2 gap-1 rounded-xl bg-black/30 p-1"
      role="group"
      aria-label="Where to play"
    >
      {(
        [
          ['here', 'This device', Smartphone],
          ['online', 'Online', Globe],
        ] as const
      ).map(([id, label, Icon]) => (
        <button
          key={id}
          type="button"
          aria-pressed={id === place}
          onClick={() => {
            if (id !== place) onPick(id);
          }}
          className={`flex items-center justify-center gap-1.5 rounded-lg py-1.5 text-sm font-extrabold ${
            id === place ? 'bg-white/18 text-white' : 'text-white/60 hover:text-white'
          }`}
          data-testid={`madness-${id}`}
        >
          <Icon className="h-4 w-4" aria-hidden="true" />
          {label}
        </button>
      ))}
    </div>
  );
}

export function MadnessSetup({
  save,
  onChange,
  onStart,
  onResume,
  onMode,
  place,
  onPlace,
  lobby,
}: {
  save: MadSave;
  onChange: (save: MadSave) => void;
  onStart: () => void;
  /** There is a game to go on with. */
  onResume: (() => void) | null;
  onMode: (mode: CarromPlay) => void;
  place: MadPlace;
  onPlace: (place: MadPlace) => void;
  /** Shown in place of the seats when playing online. */
  lobby: ReactNode;
}) {
  const [open, setOpen] = useState<number | null>(null);
  return (
    <div className="safe-area absolute inset-0 z-20 overflow-y-auto bg-[#080612]/70 backdrop-blur-[3px]">
      <div className="grid min-h-full grid-cols-[minmax(0,28rem)] content-center justify-center p-3 pt-14 sm:pt-3">
        <div
          className="flex w-full flex-col items-center gap-3 rounded-3xl border border-[#ffd84d]/25 bg-gradient-to-b from-[#231a3d]/97 to-[#0d0a1a]/97 p-4 text-center shadow-[0_0_60px_rgba(0,0,0,0.6)] sm:p-5"
          data-testid="madness-setup"
        >
          <div className="flex items-center gap-3">
            <GameLogo id="carrom" className="h-12 w-12" />
            <div className="text-left">
              <h1 className="text-2xl leading-tight font-extrabold tracking-wide text-white">
                Carrom Madness
              </h1>
              <p className="flex items-center gap-1.5 text-xs font-bold text-[#ffd84d]">
                <Trophy className="h-3.5 w-3.5" aria-hidden="true" />
                <span data-testid="madness-trophies">{save.trophies}</span> won
              </p>
            </div>
          </div>
          <ModeToggle mode="madness" onPick={onMode} />
          <PlaceToggle place={place} onPick={onPlace} />

          {place === 'online' ? (
            lobby
          ) : (
            <>
              {onResume ? (
                <button
                  type="button"
                  onClick={onResume}
                  className={`${MAD_BUTTON} ${MAD_GOLD} w-full`}
                  data-testid="madness-resume"
                >
                  <Play className="h-5 w-5" aria-hidden="true" />
                  Continue game
                </button>
              ) : null}

              <section className="w-full" aria-label="Players">
                <p className="mb-1.5 text-left text-xs font-bold text-white/75">
                  {save.count} players: {SHAPE_NAMES[save.count]!.toLowerCase()} board
                </p>
                <CountPicker
                  count={save.count}
                  onPick={(count) => {
                    setOpen(null);
                    onChange({ ...save, count });
                  }}
                />
                <ul className="mt-2 flex flex-col gap-1.5">
                  {save.seats.slice(0, save.count).map((_, i) => (
                    <SeatRow
                      key={i}
                      seats={save.seats}
                      seat={i}
                      open={open === i}
                      onOpen={() => setOpen(open === i ? null : i)}
                      onChange={(seats) => onChange({ ...save, seats })}
                    />
                  ))}
                </ul>
              </section>

              <LevelPicker level={save.level} onPick={(level) => onChange({ ...save, level })} />

              <button
                type="button"
                onClick={onStart}
                className={`${MAD_BUTTON} ${onResume ? MAD_PLAIN : MAD_GOLD} w-full`}
                data-testid="madness-start"
              >
                {onResume ? (
                  <RotateCcw className="h-5 w-5" aria-hidden="true" />
                ) : (
                  <Play className="h-5 w-5" aria-hidden="true" />
                )}
                {onResume ? 'New game' : 'Start the madness'}
              </button>
            </>
          )}
          <p className="text-left text-[11px] leading-snug text-white/55">
            Pocket your own colour to clear it first. Coins with a sign carry a task: finish it and
            pick one of three powers. The crown in the middle gives the best ones.
          </p>
        </div>
      </div>
    </div>
  );
}
