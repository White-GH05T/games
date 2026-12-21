import { useEffect, useRef, useState } from 'react';
import { CarromGame, CPU, PLAYER, type CarromHud } from '../../arcade/carrom/CarromGame';
import { BASELINE_MAX, BASELINE_MIN } from '../../arcade/carrom/physics';
import { useApp } from '../../state/appStore';
import { Button } from '../components/Button';

function CoinTally({
  label,
  count,
  side,
  active,
}: {
  label: string;
  count: number;
  side: 'white' | 'black';
  active: boolean;
}) {
  return (
    <div
      className={`flex items-center gap-2 rounded-lg border px-3 py-1.5 transition-colors ${
        active ? 'border-ember/70 bg-ember/10' : 'border-edge bg-surface/60'
      }`}
    >
      <span
        className={`inline-block h-3.5 w-3.5 rounded-full ring-1 ${
          side === 'white' ? 'bg-[#f6ecd6] ring-black/30' : 'bg-[#2b2420] ring-white/30'
        }`}
        aria-hidden="true"
      />
      <span className="text-xs text-ink-muted">{label}</span>
      <span className="font-display text-lg text-ink tabular-nums">{count}</span>
    </div>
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
  const queenText =
    !hud || hud.queen.status === 'board'
      ? 'Queen on the board'
      : hud.queen.status === 'pending'
        ? `Queen awaiting cover (${hud.queen.by === PLAYER ? 'you' : 'computer'})`
        : `Queen won by ${hud.queen.by === PLAYER ? 'you' : 'the computer'}`;

  return (
    <div className="menu-backdrop flex h-full flex-col" data-testid="carrom-screen">
      <header className="flex flex-wrap items-center gap-3 border-b border-edge px-3 py-2 sm:px-5">
        <Button variant="ghost" onClick={() => goTo('menu')}>
          ← Games
        </Button>
        <h1 className="font-display text-2xl text-ink">Carrom</h1>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <CoinTally
            label="You"
            count={hud?.points.white ?? 0}
            side="white"
            active={hud?.turn === PLAYER}
          />
          <CoinTally
            label="Computer"
            count={hud?.points.black ?? 0}
            side="black"
            active={hud?.turn === CPU}
          />
          <Button onClick={() => gameRef.current?.newGame()}>New game</Button>
        </div>
      </header>

      <div className="flex min-h-0 flex-1 flex-col items-center gap-2 px-3 py-3">
        <p
          className="min-h-5 text-center text-sm text-ink"
          aria-live="polite"
          data-testid="carrom-message"
        >
          <span key={hud?.messageId} className="inline-block animate-[fadein_300ms_ease-out]">
            {hud?.message}
          </span>
        </p>
        <div className="relative min-h-0 w-full flex-1">
          <canvas
            ref={canvasRef}
            tabIndex={0}
            className="block h-full w-full touch-none outline-none"
            aria-label="Carrom board. Drag along your baseline to place the striker, pull back anywhere to aim and release to shoot. Arrow keys move the striker."
            data-testid="carrom-canvas"
          />
          {hud?.phase === 'over' ? (
            <div className="absolute inset-0 grid place-items-center bg-night/60 backdrop-blur-sm">
              <div className="panel flex flex-col items-center gap-3 px-8 py-6 text-center">
                <h2 className="font-display text-3xl text-ink">
                  {hud.winner === PLAYER ? 'You win!' : 'Computer wins'}
                </h2>
                <p className="text-sm text-ink-muted">
                  Final points — you {hud.points.white}, computer {hud.points.black}
                </p>
                <div className="flex gap-2">
                  <Button variant="primary" onClick={() => gameRef.current?.newGame()}>
                    Play again
                  </Button>
                  <Button onClick={() => goTo('menu')}>Back to games</Button>
                </div>
              </div>
            </div>
          ) : null}
        </div>
        <div className="flex w-full max-w-xl flex-col items-center gap-1">
          <label className="flex w-full items-center gap-3 text-xs text-ink-muted">
            <span className="shrink-0">Striker</span>
            <input
              type="range"
              min={BASELINE_MIN}
              max={BASELINE_MAX}
              step={1}
              value={hud?.strikerX ?? 370}
              disabled={!playerTurn}
              onChange={(e) => gameRef.current?.setStrikerX(Number(e.target.value))}
              className="w-full accent-[#7fb0d8]"
              aria-label="Striker position"
            />
          </label>
          <p className="text-center text-[11px] text-ink-faint">
            {hud?.phase === 'cpu'
              ? 'Computer is thinking…'
              : hud?.blocked && playerTurn
                ? 'The striker overlaps a coin — slide it clear.'
                : 'Place the striker, pull back to aim, release to shoot. Pocket your white coins. '}
            {' · '}
            {queenText}
          </p>
        </div>
      </div>
    </div>
  );
}
