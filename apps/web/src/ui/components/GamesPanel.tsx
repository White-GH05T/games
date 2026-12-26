import type { CSSProperties } from 'react';
import {
  Box,
  Castle,
  Cpu,
  Crosshair,
  Flame,
  Globe,
  Infinity as Endless,
  Joystick,
  Layers,
  Map as MapIcon,
  Plane,
  Play,
  Sparkles,
  Swords,
  User,
  Users,
  Brain,
  type LucideIcon,
} from 'lucide-react';
import { GAMES, type GameEntry } from '../../arcade/catalog';
import { useApp } from '../../state/appStore';
import { GameLogo } from './GameLogo';

const TAG_ICONS: Record<string, LucideIcon> = {
  '3D strategy': Castle,
  Survival: Flame,
  'Single player': User,
  'vs Computer': Cpu,
  '2 players': Users,
  Online: Globe,
  Strategy: Brain,
  Arcade: Joystick,
  Stages: Layers,
  Action: Swords,
  Endless,
  Shooter: Crosshair,
  Flight: Plane,
  Missions: MapIcon,
  '3D': Box,
};

function Tag({ label }: { label: string }) {
  const Icon = TAG_ICONS[label];
  return (
    <span className="inline-flex items-center gap-1 rounded-full border border-white/10 bg-white/5 px-2 py-0.5 text-[11px] font-medium text-white/70">
      {Icon ? <Icon className="h-3 w-3" strokeWidth={2.2} aria-hidden="true" /> : null}
      {label}
    </span>
  );
}

function accentStyle(game: GameEntry): CSSProperties {
  return { '--accent': game.accent } as CSSProperties;
}

/** Big banner for the newest game at the top of the home page. */
export function FeaturedGame() {
  const goTo = useApp((s) => s.goTo);
  const game = GAMES[GAMES.length - 1]!;
  return (
    <section
      className="glass relative mb-10 overflow-hidden rounded-3xl"
      style={accentStyle(game)}
      aria-labelledby="featured-heading"
      data-testid="featured-game"
    >
      <div
        className="absolute inset-0"
        style={{
          background: `radial-gradient(ellipse 70% 90% at 85% 50%, ${game.accent}40, transparent 65%), linear-gradient(120deg, ${game.gradient[1]}f0 0%, ${game.gradient[1]}99 45%, ${game.gradient[0]}66 100%)`,
        }}
        aria-hidden="true"
      />
      <div className="arcade-grid absolute inset-0 opacity-60" aria-hidden="true" />
      <div className="relative flex flex-col-reverse items-start gap-6 p-6 sm:flex-row sm:items-center sm:p-10">
        <div className="min-w-0 flex-1">
          <span
            className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold tracking-wider text-white uppercase"
            style={{
              background: `${game.accent}33`,
              boxShadow: `inset 0 0 0 1px ${game.accent}66`,
            }}
          >
            <Sparkles className="h-3.5 w-3.5" aria-hidden="true" style={{ color: game.accent }} />
            New game
          </span>
          <h2
            id="featured-heading"
            className="mt-4 text-3xl font-extrabold tracking-tight text-white sm:text-6xl"
          >
            {game.title}
          </h2>
          <p className="mt-3 max-w-xl text-sm leading-relaxed text-white/70 sm:text-base">
            {game.tagline}
          </p>
          <div className="mt-4 flex flex-wrap gap-1.5">
            {game.tags.map((tag) => (
              <Tag key={tag} label={tag} />
            ))}
          </div>
          <button
            type="button"
            onClick={() => goTo(game.screen)}
            aria-label={`Start ${game.title}`}
            className="mt-6 inline-flex items-center gap-2 rounded-full px-6 py-3 text-sm font-bold text-[#04101f] transition-transform hover:scale-[1.03] active:scale-[0.98]"
            style={{
              background: `linear-gradient(135deg, #ffffff, ${game.accent})`,
              boxShadow: `0 12px 32px -8px ${game.accent}`,
            }}
          >
            <Play className="h-4 w-4 fill-current" aria-hidden="true" />
            Play now
          </button>
        </div>
        <div className="relative shrink-0 self-center">
          <div
            className="absolute inset-[-30%] rounded-full blur-3xl"
            style={{ background: `${game.accent}55` }}
            aria-hidden="true"
          />
          <div
            className="absolute inset-[-14%] rounded-full border border-white/10"
            aria-hidden="true"
          />
          <GameLogo id={game.id} className="relative h-20 w-20 drop-shadow-2xl sm:h-44 sm:w-44" />
        </div>
      </div>
    </section>
  );
}

function GameCard({ game }: { game: GameEntry }) {
  const goTo = useApp((s) => s.goTo);
  return (
    <article
      className="game-card glass group relative flex h-full flex-col overflow-hidden rounded-2xl"
      style={accentStyle(game)}
      data-testid={`game-card-${game.id}`}
    >
      <div
        className="relative h-32 overflow-hidden"
        style={{
          background: `radial-gradient(circle at 78% 30%, ${game.accent}55, transparent 55%), linear-gradient(135deg, ${game.gradient[0]}, ${game.gradient[1]})`,
        }}
      >
        <div className="arcade-grid absolute inset-0 opacity-70" aria-hidden="true" />
        <GameLogo
          id={game.id}
          className="pointer-events-none absolute -top-8 -right-10 h-48 w-48 rotate-12 opacity-[0.14]"
        />
        <div className="absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-black/40 to-transparent" />
        <GameLogo
          id={game.id}
          className="game-card-logo absolute bottom-4 left-5 h-20 w-20 drop-shadow-[0_10px_18px_rgba(0,0,0,0.55)]"
        />
      </div>
      <div className="flex flex-1 flex-col p-5">
        <h3 className="text-lg font-bold tracking-tight text-white">{game.title}</h3>
        <p className="mt-1 line-clamp-2 text-sm leading-relaxed text-white/60">{game.tagline}</p>
        <div className="mt-auto flex items-end justify-between gap-3 pt-4">
          <div className="flex flex-wrap gap-1.5">
            {game.tags.map((tag) => (
              <Tag key={tag} label={tag} />
            ))}
          </div>
          <button
            type="button"
            onClick={() => goTo(game.screen)}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-full py-2 pr-4 pl-3 text-sm font-bold text-[#0a0a14] transition-transform hover:scale-105 active:scale-95"
            style={{ background: game.accent, boxShadow: `0 8px 22px -8px ${game.accent}` }}
            aria-label={`Play ${game.title}`}
          >
            <Play className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
            Play
          </button>
        </div>
      </div>
    </article>
  );
}

/** The home page's list of every game in the collection. */
export function GamesPanel() {
  return (
    <section aria-labelledby="my-games-heading" data-testid="games-panel">
      <div className="mb-5 flex items-end justify-between gap-4">
        <div>
          <h2 id="my-games-heading" className="text-2xl font-bold tracking-tight text-white">
            My games
          </h2>
          <p className="mt-1 text-sm text-white/50">Tap a game to jump straight in.</p>
        </div>
        <span className="rounded-full border border-white/10 bg-white/5 px-3 py-1 text-xs font-semibold text-white/70">
          {GAMES.length} games
        </span>
      </div>
      <ul className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
        {GAMES.map((game) => (
          <li key={game.id}>
            <GameCard game={game} />
          </li>
        ))}
      </ul>
    </section>
  );
}
