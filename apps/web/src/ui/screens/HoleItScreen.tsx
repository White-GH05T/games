import { useEffect, useRef, useState } from 'react';
import { HoleItGame, type HoleHud } from '../../arcade/holeit/HoleItGame';
import { themeForStage } from '../../arcade/holeit/themes';
import { useApp } from '../../state/appStore';
import { ArrowLeft, Check, Lock, Pause, Play, Star, Target, Timer } from 'lucide-react';
import { Button } from '../components/Button';
import { GameLogo } from '../components/GameLogo';
import { GameIcon } from '../components/icons';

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

function Stars({ count }: { count: number }) {
  return (
    <div className="flex gap-1.5" aria-label={`${count} of 3 stars`}>
      {[0, 1, 2].map((i) => (
        <Star
          key={i}
          aria-hidden="true"
          className={`h-9 w-9 ${i < count ? 'fill-[#ffd84d] text-[#c27c0e] drop-shadow-[0_2px_8px_rgba(255,216,77,0.6)]' : 'fill-white/10 text-white/20'}`}
        />
      ))}
    </div>
  );
}

function StagePicker({ hud, onPick }: { hud: HoleHud; onPick: (n: number) => void }) {
  const last = Math.max(hud.progress.unlocked, hud.stage) + 1;
  return (
    <div className="flex max-w-full flex-wrap justify-center gap-1.5" aria-label="Stages">
      {Array.from({ length: last }, (_, i) => i + 1).map((n) => {
        const locked = n > hud.progress.unlocked;
        const stars = hud.progress.stars[n - 1] ?? 0;
        const theme = themeForStage(n);
        return (
          <button
            key={n}
            type="button"
            disabled={locked}
            onClick={() => onPick(n)}
            aria-label={locked ? `Stage ${n} (locked)` : `Stage ${n}: ${theme.name}`}
            title={theme.name}
            aria-pressed={n === hud.stage}
            className={`flex w-11 flex-col items-center rounded-lg border px-1 py-1 text-sm font-semibold transition-colors ${
              n === hud.stage
                ? 'border-ember bg-ember/20 text-ink'
                : 'border-edge bg-night/60 text-ink-muted enabled:hover:border-ink-faint'
            } disabled:opacity-40`}
          >
            {locked ? (
              <Lock className="h-3 w-3" aria-hidden="true" />
            ) : (
              <GameIcon name={theme.icon} className="h-3 w-3" />
            )}
            {n}
            <span className="flex h-2 items-center gap-px" aria-hidden="true">
              {locked
                ? null
                : [0, 1, 2].map((i) => (
                    <Star
                      key={i}
                      className={`h-2 w-2 ${i < stars ? 'fill-[#ffd84d] text-[#ffd84d]' : 'text-white/25'}`}
                    />
                  ))}
            </span>
          </button>
        );
      })}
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
  const targetPct = Math.round((hud?.target ?? 0.3) * 100);
  const missionDone = hud ? hud.mission.got >= hud.mission.need : false;
  const world = hud ? hud.theme.name.toLowerCase() : 'world';
  const stagePicker = hud ? (
    <StagePicker hud={hud} onPick={(n) => gameRef.current?.selectStage(n)} />
  ) : null;

  return (
    <div className="relative h-full bg-night" data-testid="holeit-screen">
      <div className="absolute inset-0">
        <canvas
          ref={canvasRef}
          tabIndex={0}
          className="block h-full w-full touch-none outline-none"
          aria-label="Hole It world. Move the mouse, drag on touch screens, or use WASD or the arrow keys to steer the black hole."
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
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            <span aria-hidden="true" className="hidden sm:inline">
              Games
            </span>
          </Button>
          {hud?.phase === 'playing' || hud?.phase === 'paused' ? (
            <Button
              className="bg-night/70 px-3 backdrop-blur sm:px-4"
              onClick={() => gameRef.current?.togglePause()}
              aria-label={hud.phase === 'paused' ? 'Resume' : 'Pause'}
            >
              {hud.phase === 'paused' ? (
                <Play className="h-4 w-4 fill-current" aria-hidden="true" />
              ) : (
                <Pause className="h-4 w-4 fill-current" aria-hidden="true" />
              )}
              <span aria-hidden="true" className="hidden sm:inline">
                {hud.phase === 'paused' ? 'Resume' : 'Pause'}
              </span>
            </Button>
          ) : null}
        </div>
        <div className="ml-auto grid min-w-0 grid-cols-4 gap-1 sm:flex sm:gap-2">
          <Stat label="Time" value={formatTime(hud?.timeLeft ?? 0)} testId="holeit-time" />
          <Stat label="Score" value={String(hud?.score ?? 0)} testId="holeit-score" />
          <Stat label="Stage" value={String(hud?.stage ?? 1)} testId="holeit-stage" />
          <Stat label={`Goal ${targetPct}%`} value={`${pct}%`} testId="holeit-eaten" />
        </div>
      </div>

      {hud && (hud.phase === 'playing' || hud.phase === 'paused') ? (
        <div className="pointer-events-none absolute inset-x-0 top-[3.6rem] flex justify-end px-2 sm:top-[4.4rem] sm:px-3">
          <div
            className={`flex items-center gap-1.5 rounded-full border px-3 py-1 text-sm font-semibold backdrop-blur ${
              missionDone
                ? 'border-[#7ae05a]/70 bg-[#1d4a1d]/80 text-[#b8ffa8]'
                : 'border-edge bg-night/70 text-ink'
            }`}
            data-testid="holeit-mission"
          >
            <GameIcon name={hud.mission.icon} className="h-4 w-4" />
            {hud.mission.got}/{hud.mission.need}
            <span className="text-xs font-normal text-ink-muted">{hud.mission.label}</span>
            {missionDone ? <Check className="h-4 w-4" aria-label="done" /> : null}
          </div>
        </div>
      ) : null}

      {hud && hud.phase !== 'playing' ? (
        <div className="absolute inset-0 grid place-items-center bg-night/55 p-4 backdrop-blur-sm">
          <div className="panel flex max-h-full max-w-md flex-col items-center gap-3 overflow-y-auto px-5 py-5 text-center sm:px-8 sm:py-6">
            {hud.phase === 'ready' ? (
              <>
                <div className="flex items-center gap-3">
                  <GameLogo id="hole-it" className="h-12 w-12 drop-shadow-lg" />
                  <h1 className="font-brand text-3xl font-extrabold tracking-tight text-ink sm:text-4xl">
                    Hole It
                  </h1>
                </div>
                <p className="text-sm text-ink-muted">
                  You are a black hole. Swallow anything smaller than you to grow, from tiny things
                  to the biggest of all. Every stage is a new world.
                </p>
                <div
                  className="w-full rounded-xl border border-edge bg-night/60 px-4 py-3"
                  data-testid="holeit-world"
                >
                  <div className="flex items-center justify-center gap-2 font-display text-xl text-ink">
                    <GameIcon name={hud.theme.icon} className="h-5 w-5 text-[#a78bfa]" />
                    Stage {hud.stage}: {hud.theme.name}
                  </div>
                  <p className="text-xs text-ink-faint">{hud.theme.blurb}</p>
                  <ul className="mt-2 space-y-1 text-left text-sm text-ink">
                    <li className="flex items-center gap-2">
                      <Target className="h-4 w-4 shrink-0 text-[#a78bfa]" aria-hidden="true" />
                      <span>
                        Devour <span className="text-ember">{targetPct}%</span> of the {world}
                      </span>
                    </li>
                    <li className="flex items-center gap-2">
                      <GameIcon
                        name={hud.mission.icon}
                        className="h-4 w-4 shrink-0 text-[#a78bfa]"
                      />
                      <span>
                        Eat{' '}
                        <span className="text-ember">
                          {hud.mission.need} {hud.mission.label}
                        </span>
                      </span>
                    </li>
                    <li className="flex items-center gap-2">
                      <Timer className="h-4 w-4 shrink-0 text-[#a78bfa]" aria-hidden="true" />
                      <span>{formatTime(hud.seconds)} on the clock; big things add time</span>
                    </li>
                  </ul>
                </div>
                <p className="text-xs text-ink-faint">
                  {touch
                    ? 'Put your finger anywhere and drag to steer.'
                    : 'Steer with the mouse or WASD / arrow keys. Esc pauses.'}
                </p>
                {stagePicker}
                <Button variant="primary" onClick={() => gameRef.current?.start()} autoFocus>
                  Start stage {hud.stage}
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
                <h2 className="font-display text-3xl text-ink">
                  {hud.stars > 0 ? `Stage ${hud.stage} cleared!` : "Time's up!"}
                </h2>
                <Stars count={hud.stars} />
                <p className="text-sm text-ink-muted">
                  You devoured {hud.eaten} things, {pct}% of the {world} (goal {targetPct}%), for{' '}
                  <span className="text-ink">{hud.score}</span> points.
                </p>
                <p
                  className={`flex items-center gap-1.5 text-sm ${missionDone ? 'text-[#b8ffa8]' : 'text-ink-muted'}`}
                >
                  <GameIcon name={hud.mission.icon} className="h-4 w-4" />
                  {hud.mission.got}/{hud.mission.need} {hud.mission.label}
                  {missionDone ? (
                    <Check className="h-4 w-4" aria-label="done" />
                  ) : (
                    ' — mission not finished'
                  )}
                </p>
                <p className="text-sm text-ember">
                  {hud.newBest ? 'New best score!' : `Best score: ${hud.best}`}
                </p>
                <div className="flex flex-wrap justify-center gap-2">
                  {hud.stars > 0 ? (
                    <Button
                      variant="primary"
                      onClick={() => {
                        gameRef.current?.selectStage(hud.stage + 1);
                        gameRef.current?.start();
                      }}
                      autoFocus
                    >
                      Next: {themeForStage(hud.stage + 1).name}
                    </Button>
                  ) : null}
                  <Button
                    variant={hud.stars > 0 ? 'secondary' : 'primary'}
                    onClick={() => gameRef.current?.start()}
                    autoFocus={hud.stars === 0}
                  >
                    {hud.stars > 0 ? 'Replay' : 'Try again'}
                  </Button>
                  <Button onClick={() => goTo('menu')}>Back to games</Button>
                </div>
                {stagePicker}
              </>
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}
