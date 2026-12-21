import { useEffect, useRef, useState } from 'react';
import { HoleItGame, type HoleHud } from '../../arcade/holeit/HoleItGame';
import { useApp } from '../../state/appStore';
import { Button } from '../components/Button';

function Stat({ label, value, testId }: { label: string; value: string; testId?: string }) {
  return (
    <div className="min-w-0 rounded-lg border border-edge bg-night/70 px-1.5 py-1 text-center backdrop-blur sm:px-3 sm:py-1.5">
      <div className="truncate text-[9px] tracking-wide text-ink-faint uppercase sm:text-[10px]">
        {label}
      </div>
      <div
        className="font-display text-base leading-tight text-ink tabular-nums sm:text-lg"
        data-testid={testId}
      >
        {value}
      </div>
    </div>
  );
}

function formatTime(seconds: number) {
  const s = Math.ceil(seconds);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

export default function HoleItScreen() {
  const goTo = useApp((s) => s.goTo);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const gameRef = useRef<HoleItGame | null>(null);
  const [hud, setHud] = useState<HoleHud | null>(null);
  const [touch] = useState(() => window.matchMedia('(pointer: coarse)').matches);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const game = new HoleItGame(canvas, setHud);
    gameRef.current = game;
    return () => {
      game.dispose();
      gameRef.current = null;
    };
  }, []);

  const pct = Math.min(100, Math.round((hud?.devoured ?? 0) * 1000) / 10);

  return (
    <div className="relative h-full bg-night" data-testid="holeit-screen">
      <div className="absolute inset-0">
        <canvas
          ref={canvasRef}
          tabIndex={0}
          className="block h-full w-full touch-none outline-none"
          aria-label="Hole It city. Move the mouse, drag on touch screens, or use WASD or the arrow keys to steer the black hole."
          data-testid="holeit-canvas"
        />
      </div>

      <div className="safe-area pointer-events-none absolute inset-x-0 top-0 flex items-start gap-2 p-2 sm:p-3">
        <div className="pointer-events-auto flex shrink-0 gap-1.5 sm:gap-2">
          <Button
            variant="ghost"
            className="bg-night/70 px-3 backdrop-blur sm:px-4"
            onClick={() => goTo('menu')}
            aria-label="Back to games"
          >
            <span aria-hidden="true" className="sm:hidden">
              ←
            </span>
            <span aria-hidden="true" className="hidden sm:inline">
              ← Games
            </span>
          </Button>
          {hud?.phase === 'playing' || hud?.phase === 'paused' ? (
            <Button
              className="bg-night/70 px-3 backdrop-blur sm:px-4"
              onClick={() => gameRef.current?.togglePause()}
              aria-label={hud.phase === 'paused' ? 'Resume' : 'Pause'}
            >
              <span aria-hidden="true" className="sm:hidden">
                {hud.phase === 'paused' ? '▶' : '❚❚'}
              </span>
              <span aria-hidden="true" className="hidden sm:inline">
                {hud.phase === 'paused' ? 'Resume' : 'Pause'}
              </span>
            </Button>
          ) : null}
        </div>
        <div className="ml-auto grid min-w-0 grid-cols-4 gap-1 sm:flex sm:gap-2">
          <Stat label="Time" value={formatTime(hud?.timeLeft ?? 0)} testId="holeit-time" />
          <Stat label="Score" value={String(hud?.score ?? 0)} testId="holeit-score" />
          <Stat label="Size" value={`Lv ${hud?.level ?? 1}`} />
          <Stat label="Eaten" value={`${pct}%`} />
        </div>
      </div>

      {hud && hud.phase !== 'playing' ? (
        <div className="absolute inset-0 grid place-items-center bg-night/55 p-4 backdrop-blur-sm">
          <div className="panel flex max-h-full max-w-md flex-col items-center gap-3 overflow-y-auto px-5 py-5 text-center sm:px-8 sm:py-6">
            {hud.phase === 'ready' ? (
              <>
                <h1 className="font-display text-3xl text-ink sm:text-4xl">Hole It</h1>
                <p className="text-sm text-ink-muted">
                  You are a black hole loose in the city. Swallow anything smaller than you to grow
                  — people and cones first, then cars, houses and finally whole towers. You have two
                  minutes.
                </p>
                <p className="text-xs text-ink-faint">
                  {touch
                    ? 'Put your finger anywhere and drag to steer.'
                    : 'Steer with the mouse or WASD / arrow keys. Esc pauses.'}
                </p>
                <Button variant="primary" onClick={() => gameRef.current?.start()} autoFocus>
                  Start devouring
                </Button>
                {hud.best > 0 ? (
                  <p className="text-xs text-ink-faint">Best score: {hud.best}</p>
                ) : null}
              </>
            ) : hud.phase === 'paused' ? (
              <>
                <h2 className="font-display text-3xl text-ink">Paused</h2>
                <Button variant="primary" onClick={() => gameRef.current?.togglePause()} autoFocus>
                  Resume
                </Button>
              </>
            ) : (
              <>
                <h2 className="font-display text-3xl text-ink">Time's up!</h2>
                <p className="text-sm text-ink-muted">
                  You devoured {hud.eaten} things — {pct}% of the city — for{' '}
                  <span className="text-ink">{hud.score}</span> points.
                </p>
                <p className="text-sm text-ember">
                  {hud.newBest ? 'New best score!' : `Best score: ${hud.best}`}
                </p>
                <div className="flex gap-2">
                  <Button variant="primary" onClick={() => gameRef.current?.start()} autoFocus>
                    Play again
                  </Button>
                  <Button onClick={() => goTo('menu')}>Back to games</Button>
                </div>
              </>
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}
