import { useState } from 'react';
import { Cpu, Crown, LoaderCircle, Minus, Play, Plus } from 'lucide-react';
import { COLORS } from '../../arcade/carrom/madness/art';
import { MAX_PLAYERS, SHAPE_NAMES } from '../../arcade/carrom/madness/board';
import type { MadRoom } from '../../arcade/carrom/madness/online';
import type { MadLevel } from '../../arcade/carrom/madness/powers';
import { avatarOf } from '../../online/profile';
import { useRoom } from '../../online/roomStore';
import { InviteButtons } from '../online/InviteButtons';
import { Coin } from './looks';
import { LevelPicker, MAD_BUTTON, MAD_GOLD, MAD_PLAIN } from './MadnessSetup';

/** The friends in the room pick their colours, and one of them starts the game. */
export function MadnessLobby({
  room,
  leader,
  computers,
  onComputers,
  level,
  onLevel,
  onPaint,
  onStart,
}: {
  room: MadRoom;
  /** The room seat of whoever starts the game. */
  leader: number;
  computers: number;
  onComputers: (n: number) => void;
  level: MadLevel;
  onLevel: (level: MadLevel) => void;
  onPaint: (color: number) => void;
  onStart: () => void;
}) {
  const { players, here, seat, code, leave } = useRoom();
  const [asked, setAsked] = useState(false);
  const people = players.flatMap((p, i) => (p ? [{ ...p, seat: i }] : []));
  const total = people.length + computers;
  const leads = leader === seat;
  const button =
    'grid h-9 w-9 place-items-center rounded-lg bg-white/12 text-white transition-opacity disabled:opacity-30';
  return (
    <div className="flex w-full flex-col gap-3" data-testid="madness-lobby">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-black/30 p-2.5">
        <p className="text-left text-xs text-white/60">
          Code for more friends
          <strong
            className="block text-lg leading-tight font-extrabold tracking-wider whitespace-nowrap text-[#ffd84d]"
            data-testid="madness-code"
          >
            {code}
          </strong>
        </p>
        <InviteButtons code={code} game="Carrom Madness" />
      </div>

      <ul className="flex flex-col gap-1.5" aria-label="Players">
        {people.map((p) => (
          <li
            key={p.seat}
            className="rounded-xl bg-white/5 p-2 text-left"
            data-testid={`madness-seat-${p.seat}`}
          >
            <div className="flex items-center gap-2.5">
              <Coin color={room.colors[p.seat]!} className="h-7 w-7" />
              <span className="text-2xl leading-none" aria-hidden="true">
                {avatarOf(p)}
              </span>
              <span className="min-w-0 flex-1 truncate text-sm font-extrabold text-white">
                {p.name}
                {p.seat === seat ? <span className="font-bold text-white/50"> (you)</span> : null}
              </span>
              {p.seat === leader ? (
                <Crown className="h-4 w-4 text-[#ffd84d]" aria-label="Starts the game" />
              ) : null}
              {here[p.seat] ? null : (
                <span className="text-xs font-bold text-[#ffd9a0]">reconnecting</span>
              )}
              <span className="text-xs text-white/55">{COLORS[room.colors[p.seat]!]!.name}</span>
            </div>
            {p.seat === seat ? (
              <div
                className="mt-1.5 grid grid-cols-10 gap-1 rounded-lg bg-black/30 p-1.5"
                role="group"
                aria-label="Your colour"
              >
                {COLORS.map((c, i) => {
                  const mine = room.colors[seat] === i;
                  const taken = !mine && people.some((o) => room.colors[o.seat] === i);
                  return (
                    <button
                      key={c.id}
                      type="button"
                      aria-label={taken ? `${c.name}, taken` : c.name}
                      aria-pressed={mine}
                      disabled={taken}
                      onClick={() => onPaint(i)}
                      className={`grid aspect-square place-items-center rounded-lg disabled:opacity-20 ${
                        mine ? 'bg-white/25' : 'hover:bg-white/10'
                      }`}
                    >
                      <Coin color={i} className="h-5 w-5 sm:h-6 sm:w-6" />
                    </button>
                  );
                })}
              </div>
            ) : null}
          </li>
        ))}
      </ul>

      {leads ? (
        <>
          <div className="flex items-center gap-2 rounded-xl bg-white/5 p-2">
            <Cpu className="h-5 w-5 text-white/60" aria-hidden="true" />
            <span className="flex-1 text-left text-sm font-bold text-white">Computers</span>
            <button
              type="button"
              className={button}
              aria-label="One computer less"
              disabled={computers === 0}
              onClick={() => onComputers(computers - 1)}
            >
              <Minus className="h-4 w-4" aria-hidden="true" />
            </button>
            <span
              className="w-6 text-center text-lg font-extrabold text-white tabular-nums"
              data-testid="madness-computers"
            >
              {computers}
            </span>
            <button
              type="button"
              className={button}
              aria-label="One computer more"
              disabled={total >= MAX_PLAYERS}
              onClick={() => onComputers(computers + 1)}
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
          <LevelPicker level={level} onPick={onLevel} />
          <button
            type="button"
            onClick={() => {
              setAsked(true);
              onStart();
            }}
            disabled={asked}
            className={`${MAD_BUTTON} ${MAD_GOLD} w-full disabled:opacity-60`}
            data-testid="madness-start-online"
          >
            <Play className="h-5 w-5" aria-hidden="true" />
            Start on the {SHAPE_NAMES[total]!.toLowerCase()}
          </button>
        </>
      ) : (
        <p
          className="flex items-center justify-center gap-2 py-1 text-sm font-bold text-white"
          role="status"
        >
          <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" />
          Waiting for {players[leader]?.name ?? 'your friend'} to start…
        </p>
      )}
      <button
        type="button"
        onClick={leave}
        className={`${MAD_BUTTON} ${MAD_PLAIN} w-full py-2 text-sm`}
      >
        Leave
      </button>
    </div>
  );
}
