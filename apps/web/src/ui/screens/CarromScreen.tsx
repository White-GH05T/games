import { useEffect, useRef, useState, type ReactNode } from 'react';
import { CarromGame, CPU, PLAYER, type CarromHud } from '../../arcade/carrom/CarromGame';
import { BASELINE_MAX, BASELINE_MIN } from '../../arcade/carrom/physics';
import { useApp } from '../../state/appStore';
import { ArrowLeft, RotateCcw } from 'lucide-react';
import { Button } from '../components/Button';

function Avatar({ kind, active }: { kind: 'player' | 'computer'; active: boolean }) {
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
            : 'bg-gradient-to-b from-[#ff9fb0] to-[#c2366a]'
        }`}
      >
        {kind === 'player' ? (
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
  mirrored = false,
}: {
  name: string;
  kind: 'player' | 'computer';
  points: number;
  side: 'white' | 'black';
  queen: boolean;
  active: boolean;
  status: string;
  mirrored?: boolean;
}) {
  return (
    <div
      className={`carrom-card flex min-w-0 items-center gap-2 sm:gap-3 ${
        mirrored ? 'flex-row-reverse text-right' : ''
      }`}
      data-testid={`carrom-card-${kind}`}
    >
      <Avatar kind={kind} active={active} />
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
      className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-white/15 text-lg text-white shadow-[inset_0_-2px_0_rgba(0,0,0,0.25)] transition-colors hover:bg-white/25 sm:h-10 sm:w-10"
    >
      {children}
    </button>
  );
}

export default function CarromScreen() {
  const goTo = useApp((s) => s.goTo);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const gameRef = useRef<CarromGame | null>(null);
  const [hud, setHud] = useState<CarromHud | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const game = new CarromGame(canvas, setHud);
    gameRef.current = game;
    canvas.focus();
    return () => {
      game.dispose();
      gameRef.current = null;
    };
  }, []);

  const playerTurn = hud?.turn === PLAYER && hud.phase === 'aim';
  const queenBy = hud?.queen.status === 'covered' ? hud.queen.by : null;
  const queenText =
    !hud || hud.queen.status === 'board'
      ? 'Queen on the board'
      : hud.queen.status === 'pending'
        ? `Queen awaiting cover (${hud.queen.by === PLAYER ? 'you' : 'computer'})`
        : `Queen won by ${hud.queen.by === PLAYER ? 'you' : 'the computer'}`;

  return (
    <div className="carrom-bg safe-area carrom-layout" data-testid="carrom-screen">
      <header
        style={{ gridArea: 'header' }}
        className="carrom-header flex items-center gap-2 px-2 pt-2 pb-1 sm:gap-4 sm:px-5 sm:pt-3"
      >
        <RoundButton label="Back to games" onClick={() => goTo('menu')}>
          <ArrowLeft className="h-5 w-5" aria-hidden="true" />
        </RoundButton>
        <div className="carrom-cards flex min-w-0 flex-1 items-center justify-between gap-2">
          <PlayerCard
            name="You"
            kind="player"
            points={hud?.points.white ?? 0}
            side="white"
            queen={queenBy === PLAYER}
            active={hud?.turn === PLAYER && hud.phase !== 'over'}
            status="Your turn"
          />
          <span className="carrom-vs hidden font-display text-sm font-bold text-white/50 italic sm:inline">
            VS
          </span>
          <PlayerCard
            name="Computer"
            kind="computer"
            points={hud?.points.black ?? 0}
            side="black"
            queen={queenBy === CPU}
            active={hud?.turn === CPU && hud.phase !== 'over'}
            status="Playing"
            mirrored
          />
        </div>
        <RoundButton label="New game" onClick={() => gameRef.current?.newGame()}>
          <RotateCcw className="h-5 w-5" aria-hidden="true" />
        </RoundButton>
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
                {hud.winner === PLAYER ? 'You win!' : 'Computer wins'}
              </h2>
              <p className="text-sm text-white/80">
                Final points — you {hud.points.white}, computer {hud.points.black}
              </p>
              <div className="flex flex-wrap justify-center gap-2">
                <Button variant="primary" onClick={() => gameRef.current?.newGame()}>
                  Play again
                </Button>
                <Button onClick={() => goTo('menu')}>Back to games</Button>
              </div>
            </div>
          </div>
        ) : null}
      </div>

      <div style={{ gridArea: 'ctrl' }} className="flex justify-center px-4 pb-3">
        <div className="flex w-full max-w-xl flex-col items-center gap-1.5">
          <input
            type="range"
            min={BASELINE_MIN}
            max={BASELINE_MAX}
            step={1}
            value={hud?.strikerX ?? 370}
            disabled={!playerTurn}
            onChange={(e) => gameRef.current?.setStrikerX(Number(e.target.value))}
            className="striker-rail w-full"
            aria-label="Striker position"
          />
          <p className="line-clamp-2 h-8 text-center text-[11px] leading-4 text-white/70">
            {hud?.phase === 'cpu'
              ? 'Computer is thinking…'
              : hud?.blocked && playerTurn
                ? 'The striker overlaps a coin — slide it clear.'
                : 'Slide the striker, pull back to aim, release to shoot. Pocket your white coins.'}
            {' · '}
            {queenText}
          </p>
        </div>
      </div>
    </div>
  );
}
