import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  CarromGame,
  CPU,
  PLAYER,
  type CarromHud,
  type CarromMode,
} from '../../arcade/carrom/CarromGame';
import { OnlineCarrom } from '../../arcade/carrom/online';
import { BASELINE_MAX, BASELINE_MIN, type Side } from '../../arcade/carrom/physics';
import { avatarOf, useProfile } from '../../online/profile';
import { headedForRoom, onlineAvailable, useRoom } from '../../online/roomStore';
import { useApp } from '../../state/appStore';
import { ArrowLeft, RotateCcw } from 'lucide-react';
import { MadnessScreen } from '../carrom/MadnessScreen';
import { ModeToggle, type CarromPlay } from '../carrom/ModeToggle';
import { Button } from '../components/Button';
import { GameLogo } from '../components/GameLogo';
import { LeaveGame } from '../online/LeaveGame';
import { OnlineLobby } from '../online/OnlineLobby';
import { Chat } from '../online/Chat';
import { Presence, useFriend } from '../online/Presence';

type CardKind = 'player' | 'player2' | 'computer';

function Avatar({ kind, active, emoji }: { kind: CardKind; active: boolean; emoji?: string }) {
  return (
    <div
      className={`relative h-11 w-11 shrink-0 rounded-full p-[3px] transition-shadow sm:h-14 sm:w-14 ${
        active
          ? 'bg-gradient-to-b from-[#ffe27a] to-[#f5a623] shadow-[0_0_18px_rgba(255,214,90,0.75)]'
          : 'bg-white/85'
      }`}
    >
      <div
        className={`grid h-full w-full place-items-center overflow-hidden rounded-full ${
          kind === 'player'
            ? 'bg-gradient-to-b from-[#7fd0ff] to-[#2f6fd6]'
            : kind === 'player2'
              ? 'bg-gradient-to-b from-[#ffc46b] to-[#e0612a]'
              : 'bg-gradient-to-b from-[#ff9fb0] to-[#c2366a]'
        }`}
      >
        {emoji ? (
          <span className="text-2xl leading-none sm:text-3xl" aria-hidden="true">
            {emoji}
          </span>
        ) : kind !== 'computer' ? (
          <svg viewBox="0 0 32 32" className="h-[78%] w-[78%] translate-y-[10%]" aria-hidden="true">
            <circle cx="16" cy="11" r="6.5" fill="#fff" />
            <path d="M3 32 C4 21 28 21 29 32 Z" fill="#fff" />
          </svg>
        ) : (
          <svg viewBox="0 0 32 32" className="h-[72%] w-[72%]" aria-hidden="true">
            <rect x="15" y="2" width="2" height="5" rx="1" fill="#fff" />
            <circle cx="16" cy="3" r="2" fill="#ffe27a" />
            <rect x="5" y="8" width="22" height="17" rx="6" fill="#fff" />
            <circle cx="11.5" cy="16" r="2.6" fill="#c2366a" />
            <circle cx="20.5" cy="16" r="2.6" fill="#c2366a" />
            <rect x="11" y="21" width="10" height="1.8" rx="0.9" fill="#c2366a" />
            <rect x="2" y="13" width="3" height="7" rx="1.5" fill="#fff" />
            <rect x="27" y="13" width="3" height="7" rx="1.5" fill="#fff" />
          </svg>
        )}
      </div>
    </div>
  );
}

function CoinIcon({ color }: { color: 'white' | 'black' | 'queen' }) {
  const fill = { white: '#f6ead0', black: '#2b2b2f', queen: '#e22d3a' }[color];
  const ring = { white: '#c9b48a', black: '#5d5d63', queen: '#ff9aa2' }[color];
  return (
    <span
      className="inline-block h-4 w-4 rounded-full sm:h-5 sm:w-5"
      style={{
        background: `radial-gradient(circle at 35% 30%, #ffffff88 0, ${fill} 45%)`,
        boxShadow: `inset 0 0 0 2px ${ring}, 0 2px 0 rgba(0,0,0,0.35)`,
      }}
      aria-hidden="true"
    />
  );
}

function PlayerCard({
  name,
  kind,
  points,
  side,
  queen,
  active,
  status,
  emoji,
  mirrored = false,
}: {
  name: string;
  kind: CardKind;
  points: number;
  side: 'white' | 'black';
  queen: boolean;
  active: boolean;
  status: string;
  emoji?: string;
  mirrored?: boolean;
}) {
  return (
    <div
      className={`carrom-card flex min-w-0 items-center gap-2 sm:gap-3 ${
        mirrored ? 'flex-row-reverse text-right' : ''
      }`}
      data-testid={`carrom-card-${kind}`}
    >
      <Avatar kind={kind} active={active} {...(emoji ? { emoji } : {})} />
      <div className={`flex min-w-0 flex-col gap-1 ${mirrored ? 'items-end' : 'items-start'}`}>
        <div className={`flex items-center gap-1.5 ${mirrored ? 'flex-row-reverse' : ''}`}>
          <span className="truncate text-sm font-bold text-white drop-shadow sm:text-base">
            {name}
          </span>
          {active ? (
            <span className="rounded-full bg-[#ffd84d] px-1.5 py-px text-[9px] font-bold tracking-wide whitespace-nowrap text-[#5a2a00] uppercase">
              {status}
            </span>
          ) : null}
        </div>
        <div
          className={`flex items-center gap-1.5 rounded-full bg-black/25 px-2.5 py-1 shadow-inner ${
            mirrored ? 'flex-row-reverse' : ''
          }`}
        >
          <span
            className="font-display text-lg leading-none font-bold text-white tabular-nums sm:text-xl"
            data-testid={`carrom-points-${kind}`}
          >
            {points}
          </span>
          <CoinIcon color={side} />
          {queen ? <CoinIcon color="queen" /> : null}
        </div>
      </div>
    </div>
  );
}

const ROUND_BUTTON =
  'grid h-9 w-9 shrink-0 place-items-center rounded-full bg-white/15 text-lg text-white shadow-[inset_0_-2px_0_rgba(0,0,0,0.25)] transition-colors hover:bg-white/25 sm:h-10 sm:w-10';

function RoundButton({
  label,
  onClick,
  children,
}: {
  label: string;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      className={ROUND_BUTTON}
    >
      {children}
    </button>
  );
}

const MADNESS_KEY = 'carrom.madness.on';

/** The classic board, or Madness. The choice is remembered. */
export default function CarromScreen() {
  const [madness, setMadness] = useState(() => {
    try {
      // A friend's invitation goes to the game they have open.
      if (headedForRoom('madness')) return true;
      return !headedForRoom('carrom') && localStorage.getItem(MADNESS_KEY) === '1';
    } catch {
      return false;
    }
  });
  const [classic, setClassic] = useState<CarromMode | undefined>(() =>
    headedForRoom('carrom') ? 'online' : undefined,
  );
  // Joining a friend from here can lead from one kind of Carrom to the other.
  const bound = useRoom((s) => s.bound);
  useEffect(() => {
    if (headedForRoom('madness')) setMadness(true);
    else if (headedForRoom('carrom')) {
      setClassic('online');
      setMadness(false);
    }
  }, [bound]);
  const pick = (mode: CarromPlay) => {
    const on = mode === 'madness';
    if (mode !== 'madness') setClassic(mode);
    setMadness(on);
    try {
      localStorage.setItem(MADNESS_KEY, on ? '1' : '0');
    } catch {
      // Storage unavailable: the choice lasts for this visit only.
    }
  };
  return madness ? (
    <MadnessScreen onMode={pick} />
  ) : (
    <ClassicCarrom start={classic} onMadness={() => pick('madness')} />
  );
}

function ClassicCarrom({
  start,
  onMadness,
}: {
  start: CarromMode | undefined;
  onMadness: () => void;
}) {
  const goTo = useApp((s) => s.goTo);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const gameRef = useRef<CarromGame | null>(null);
  const [hud, setHud] = useState<CarromHud | null>(null);
  const [confirmLeave, setConfirmLeave] = useState(false);
  const playRef = useRef<OnlineCarrom | null>(null);
  const [votes, setVotes] = useState({ mine: false, theirs: false });
  const profile = useProfile((s) => s.profile);
  const friend = useFriend();
  const together = useRoom((s) => s.phase === 'playing');

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const game = new CarromGame(canvas, setHud);
    gameRef.current = game;
    canvas.focus();
    const room = useRoom.getState();
    const play = new OnlineCarrom(game, room.act, room.live, (mine, theirs) =>
      setVotes({ mine, theirs }),
    );
    playRef.current = play;
    if (headedForRoom('carrom')) game.setMode('online');
    else if (start) game.setMode(start);
    else if (!onlineAvailable && game.currentMode === 'online') game.setMode('cpu');
    const detach = room.attach('carrom', play);
    return () => {
      detach();
      game.dispose();
      gameRef.current = null;
    };
  }, [start]);

  const mode: CarromMode = hud?.mode ?? 'cpu';
  const local = mode === 'local';
  const online = mode === 'online' && hud?.online === true;
  // A question left open when the game ended must not come back in the next one.
  if (confirmLeave && (!online || hud.phase === 'over')) setConfirmLeave(false);
  const mine: Side = hud?.mine ?? PLAYER;
  const theirs: Side = mine === 'white' ? 'black' : 'white';
  const myShot = hud?.myShot ?? false;
  const nameOf = (side: Side) =>
    online ? (side === mine ? (profile?.name ?? 'You') : friend.name) : (hud?.names[side] ?? '');
  const queenBy = hud?.queen.status === 'covered' ? hud.queen.by : null;
  const holder = (side: Side, the = false) =>
    local
      ? nameOf(side)
      : side === mine
        ? 'you'
        : online
          ? friend.name
          : the
            ? 'the computer'
            : 'computer';
  const queenText =
    !hud || hud.queen.status === 'board'
      ? 'Queen on the board'
      : hud.queen.status === 'pending'
        ? `Queen awaiting cover (${holder(hud.queen.by)})`
        : `Queen won by ${holder(hud.queen.by, true)}`;
  const back = () => {
    if (online && hud.phase !== 'over') setConfirmLeave(true);
    else goTo('menu');
  };
  const pickMode = (m: CarromPlay) => {
    if (useRoom.getState().phase !== 'idle') useRoom.getState().leave();
    if (m === 'madness') onMadness();
    else gameRef.current?.setMode(m);
  };

  return (
    <div className="carrom-bg safe-area carrom-layout" data-testid="carrom-screen">
      <header
        style={{ gridArea: 'header' }}
        className="carrom-header flex items-center gap-2 px-2 pt-2 pb-1 sm:gap-4 sm:px-5 sm:pt-3"
      >
        <RoundButton label="Back to games" onClick={back}>
          <ArrowLeft className="h-5 w-5" aria-hidden="true" />
        </RoundButton>
        <div className="carrom-cards flex min-w-0 flex-1 items-center justify-between gap-2">
          <PlayerCard
            name={nameOf(mine)}
            kind="player"
            points={hud?.points[mine] ?? 0}
            side={mine}
            queen={queenBy === mine}
            active={hud?.turn === mine && hud.phase !== 'over'}
            status={local ? 'Bottom' : 'Your turn'}
            {...(online ? { emoji: avatarOf(profile) } : {})}
          />
          <span className="carrom-vs hidden font-display text-sm font-bold text-white/50 italic sm:inline">
            VS
          </span>
          <PlayerCard
            name={nameOf(theirs)}
            kind={mode === 'cpu' ? 'computer' : 'player2'}
            points={hud?.points[theirs] ?? 0}
            side={theirs}
            queen={queenBy === theirs}
            active={hud?.turn === theirs && hud.phase !== 'over'}
            status={local ? 'Top' : 'Playing'}
            {...(online ? { emoji: friend.avatar } : {})}
            mirrored
          />
        </div>
        {mode === 'online' ? (
          <Chat game="carrom" className={ROUND_BUTTON} />
        ) : (
          <RoundButton label="New game" onClick={() => gameRef.current?.newGame()}>
            <RotateCcw className="h-5 w-5" aria-hidden="true" />
          </RoundButton>
        )}
      </header>

      <div
        style={{ gridArea: 'msg' }}
        className="flex h-14 items-center justify-center overflow-hidden px-3 pt-1"
      >
        <p
          className="line-clamp-2 max-w-xl rounded-2xl bg-black/25 px-4 py-1.5 text-center text-xs leading-snug font-medium text-white shadow-inner sm:text-sm"
          aria-live="polite"
          data-testid="carrom-message"
        >
          <span key={hud?.messageId} className="animate-[fadein_300ms_ease-out]">
            {hud?.message}
          </span>
        </p>
      </div>

      <div style={{ gridArea: 'board' }} className="relative min-h-0 min-w-0 p-1 sm:p-2">
        <canvas
          ref={canvasRef}
          tabIndex={0}
          className="block h-full w-full touch-none outline-none"
          aria-label="Carrom board. Drag along your baseline to place the striker, pull back anywhere to aim and release to shoot. Arrow keys move the striker."
          data-testid="carrom-canvas"
        />
        {hud?.phase === 'over' ? (
          <div className="absolute inset-0 grid place-items-center bg-[#2a0f52]/60 p-3 backdrop-blur-sm">
            <div className="flex flex-col items-center gap-3 rounded-3xl border-4 border-[#ffd84d] bg-gradient-to-b from-[#8a4fe0] to-[#4d1f99] px-6 py-6 text-center shadow-2xl sm:px-10">
              <h2 className="font-display text-3xl font-bold text-white drop-shadow">
                {!local && hud.winner === mine
                  ? 'You win!'
                  : mode === 'cpu'
                    ? 'Computer wins'
                    : `${nameOf(hud.winner ?? PLAYER)} wins!`}
              </h2>
              <p className="text-sm text-white/80">
                Final points — {holder('white')} {hud.points.white}, {holder('black')}{' '}
                {hud.points.black}
              </p>
              {online ? (
                <p className="text-sm font-bold text-white" role="status">
                  {!together
                    ? `${friend.name} left the game.`
                    : votes.mine
                      ? `Waiting for ${friend.name}…`
                      : votes.theirs
                        ? `${friend.name} wants a rematch!`
                        : 'The other player breaks in a rematch.'}
                </p>
              ) : null}
              <div className="flex flex-wrap justify-center gap-2">
                {!online ? (
                  <Button variant="primary" onClick={() => gameRef.current?.newGame()}>
                    Play again
                  </Button>
                ) : together ? (
                  <Button
                    variant="primary"
                    disabled={votes.mine}
                    onClick={() => playRef.current?.again()}
                  >
                    Rematch
                  </Button>
                ) : (
                  <Button variant="primary" onClick={() => gameRef.current?.clearOnline()}>
                    Play someone else
                  </Button>
                )}
                <Button onClick={() => goTo('menu')}>Back to games</Button>
              </div>
            </div>
          </div>
        ) : null}
        <div className="pointer-events-none absolute inset-x-0 top-2 flex justify-center px-2">
          <Presence />
        </div>
      </div>

      <div style={{ gridArea: 'ctrl' }} className="flex justify-center px-4 pb-3">
        <div className="flex w-full max-w-xl flex-col items-center gap-1.5">
          {online ? null : <ModeToggle mode={hud?.mode} onPick={pickMode} />}
          <input
            type="range"
            min={BASELINE_MIN}
            max={BASELINE_MAX}
            step={1}
            value={hud?.strikerX ?? 370}
            disabled={!myShot}
            onChange={(e) => gameRef.current?.slideTo(Number(e.target.value))}
            className="striker-rail w-full"
            aria-label="Striker position"
          />
          <p className="line-clamp-2 h-8 text-center text-[11px] leading-4 text-white/70">
            {hud?.phase === 'cpu'
              ? 'Computer is thinking…'
              : hud?.blocked && myShot
                ? 'The striker overlaps a coin — slide it clear.'
                : local
                  ? `${nameOf(hud?.turn ?? PLAYER)}: slide the striker on your line (${hud?.turn === CPU ? 'top' : 'bottom'}), pull back to aim, release. Pocket your ${hud?.turn === CPU ? 'black' : 'white'} coins.`
                  : online && !myShot && hud.phase !== 'over'
                    ? hud.turn === mine
                      ? 'Watch the coins settle.'
                      : `${friend.name} is playing. You can see where they aim.`
                    : `Slide the striker, pull back to aim, release to shoot. Pocket your ${mine} coins.`}
            {' · '}
            {queenText}
          </p>
        </div>
      </div>

      {mode === 'online' && !online ? (
        <div
          className="safe-area fixed inset-0 z-20 grid place-items-center overflow-y-auto bg-[#1c0a3a]/70 p-3 backdrop-blur-sm"
          data-testid="carrom-online"
        >
          <div className="absolute top-2 left-2 sm:top-3 sm:left-5">
            <RoundButton label="Back to games" onClick={back}>
              <ArrowLeft className="h-5 w-5" aria-hidden="true" />
            </RoundButton>
          </div>
          <div className="mt-12 flex w-full max-w-md flex-col items-center gap-4 rounded-3xl border-2 border-[#ffd84d]/50 bg-gradient-to-b from-[#6d35bd] to-[#34126e] p-5 text-center shadow-2xl sm:mt-0 sm:p-6">
            <GameLogo id="carrom" className="h-14 w-14" />
            <h1 className="font-display text-2xl font-bold text-white">Play Carrom online</h1>
            <OnlineLobby game="carrom" title="Carrom" accent="#ffd84d" />
            <ModeToggle mode={mode} onPick={pickMode} />
          </div>
        </div>
      ) : null}
      {confirmLeave && online && hud.phase !== 'over' ? (
        <LeaveGame onLeave={() => goTo('menu')} onStay={() => setConfirmLeave(false)} />
      ) : null}
    </div>
  );
}
