import { GAMES, type GameEntry } from '../../arcade/catalog';
import { useApp } from '../../state/appStore';

/** Small hand-drawn artwork for each game card. */
function GameArt({ game }: { game: GameEntry }) {
  switch (game.id) {
    case 'carrom':
      return (
        <svg viewBox="0 0 48 48" aria-hidden="true" className="h-full w-full">
          <rect x="3" y="3" width="42" height="42" rx="4" fill="#5a3a20" />
          <rect x="7" y="7" width="34" height="34" rx="2" fill="#e8cf9c" />
          {[
            [9, 9],
            [39, 9],
            [9, 39],
            [39, 39],
          ].map(([cx, cy]) => (
            <circle key={`${cx}-${cy}`} cx={cx} cy={cy} r="3.2" fill="#1d1410" />
          ))}
          <circle cx="24" cy="24" r="7" fill="none" stroke="#a5452f" strokeWidth="0.8" />
          <circle cx="24" cy="24" r="2.2" fill="#c8323a" />
          <circle cx="19.6" cy="24" r="2.2" fill="#f3ead8" />
          <circle cx="28.4" cy="24" r="2.2" fill="#2b2420" />
          <circle cx="21.8" cy="20.2" r="2.2" fill="#2b2420" />
          <circle cx="26.2" cy="20.2" r="2.2" fill="#f3ead8" />
          <circle cx="21.8" cy="27.8" r="2.2" fill="#f3ead8" />
          <circle cx="26.2" cy="27.8" r="2.2" fill="#2b2420" />
          <circle cx="24" cy="36" r="3" fill="#7fb0d8" stroke="#fff" strokeWidth="0.6" />
        </svg>
      );
    case 'hole-it':
      return (
        <svg viewBox="0 0 48 48" aria-hidden="true" className="h-full w-full">
          <defs>
            <radialGradient id="hole-glow">
              <stop offset="45%" stopColor="#000" />
              <stop offset="62%" stopColor="#f0a24b" />
              <stop offset="78%" stopColor="#9b7bf0" stopOpacity="0.6" />
              <stop offset="100%" stopColor="#9b7bf0" stopOpacity="0" />
            </radialGradient>
          </defs>
          <rect width="48" height="48" rx="6" fill="#3d4650" />
          <rect x="0" y="20" width="48" height="8" fill="#2a3037" />
          <rect x="4" y="4" width="10" height="12" rx="1" fill="#8fa3b8" />
          <rect x="34" y="32" width="10" height="12" rx="1" fill="#b98c6a" />
          <circle cx="38" cy="9" r="4" fill="#5d9e57" />
          <circle cx="8" cy="38" r="3.5" fill="#5d9e57" />
          <circle cx="24" cy="24" r="14" fill="url(#hole-glow)" />
          <rect
            x="18"
            y="13"
            width="5"
            height="3"
            rx="1"
            fill="#d94a3d"
            transform="rotate(25 20 14)"
          />
        </svg>
      );
    case 'sticky-fight':
      return (
        <svg viewBox="0 0 48 48" aria-hidden="true" className="h-full w-full">
          <defs>
            <radialGradient id="sticky-glow">
              <stop offset="0%" stopColor="#5fe8ff" stopOpacity="0.8" />
              <stop offset="100%" stopColor="#5fe8ff" stopOpacity="0" />
            </radialGradient>
          </defs>
          <rect width="48" height="48" rx="6" fill="#2a1760" />
          <circle cx="24" cy="26" r="14" fill="url(#sticky-glow)" />
          <g stroke="#ff4d6d" strokeWidth="2" strokeLinecap="round" fill="none">
            <path d="M6 40 L8 34 L10 40 M8 34 L9 28 M14 30 L9 30 L13 33" />
            <path d="M38 40 L40 34 L42 40 M40 34 L39 28 M34 30 L39 30 L35 33" />
          </g>
          <circle cx="9" cy="25" r="2.4" fill="#ff4d6d" />
          <circle cx="39" cy="25" r="2.4" fill="#ffc43d" />
          <g stroke="#ffffff" strokeWidth="2.4" strokeLinecap="round" fill="none">
            <path d="M20 38 L24 31 L28 38 M24 31 L24 22 M24 24 L18 28 M24 24 L31 19" />
          </g>
          <circle cx="24" cy="18" r="3.2" fill="#ffffff" />
          <path d="M21 16.5 L27 16.5" stroke="#ff3b6b" strokeWidth="1.6" />
          <path d="M31 19 L40 10" stroke="#ffe08a" strokeWidth="2.4" strokeLinecap="round" />
          <circle
            cx="36"
            cy="14"
            r="5"
            fill="none"
            stroke="#fff8c8"
            strokeWidth="1"
            opacity="0.7"
          />
        </svg>
      );
    case 'nova-strike':
      return (
        <svg viewBox="0 0 48 48" aria-hidden="true" className="h-full w-full">
          <defs>
            <linearGradient id="nova-sky" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#0b0f3a" />
              <stop offset="100%" stopColor="#3a1466" />
            </linearGradient>
            <radialGradient id="nova-flame">
              <stop offset="0%" stopColor="#ffffff" />
              <stop offset="60%" stopColor="#5fd3ff" stopOpacity="0.8" />
              <stop offset="100%" stopColor="#5fd3ff" stopOpacity="0" />
            </radialGradient>
          </defs>
          <rect width="48" height="48" rx="6" fill="url(#nova-sky)" />
          <g fill="#ffffff" opacity="0.8">
            <circle cx="7" cy="8" r="0.8" />
            <circle cx="40" cy="6" r="0.7" />
            <circle cx="33" cy="16" r="0.6" />
            <circle cx="12" cy="20" r="0.6" />
            <circle cx="42" cy="28" r="0.8" />
          </g>
          <path d="M10 12 h4 M12 10 v4" stroke="#ff4a4a" strokeWidth="1.6" />
          <circle cx="36" cy="10" r="2.6" fill="#c9ced8" />
          <circle cx="36" cy="10" r="1" fill="#ff3b3b" />
          <path
            d="M23 20 v-8 M25 20 v-8"
            stroke="#5fe8ff"
            strokeWidth="1.4"
            strokeLinecap="round"
          />
          <ellipse cx="24" cy="43" rx="4" ry="5" fill="url(#nova-flame)" />
          <path
            d="M24 18 L27 28 L38 35 L38 38 L27 36 L26 40 L22 40 L21 36 L10 38 L10 35 L21 28 Z"
            fill="#3d8fff"
            stroke="#e8f0ff"
            strokeWidth="0.8"
          />
          <ellipse cx="24" cy="27" rx="1.6" ry="3" fill="#0c1830" />
          <path
            d="M10 35 L13 35.5 L13 37.6 L10 38 Z M38 35 L35 35.5 L35 37.6 L38 38 Z"
            fill="#e8f0ff"
          />
        </svg>
      );
    default:
      return (
        <svg viewBox="0 0 48 48" aria-hidden="true" className="h-full w-full">
          <rect width="48" height="48" rx="6" fill="#1d2a22" />
          <path d="M0 36 L14 20 L24 30 L33 18 L48 34 L48 48 L0 48 Z" fill="#3e5a3a" />
          <path d="M14 20 L18 25 L10 25 Z" fill="#ece4d6" opacity="0.8" />
          <circle cx="36" cy="10" r="4" fill="#e0a64b" />
          <path d="M20 40 L24 32 L28 40 Z" fill="#e0a64b" />
        </svg>
      );
  }
}

/** The home page's list of every game in the collection. */
export function GamesPanel() {
  const goTo = useApp((s) => s.goTo);
  return (
    <section
      className="panel w-full p-4"
      aria-labelledby="my-games-heading"
      data-testid="games-panel"
    >
      <div className="mb-3 flex items-baseline justify-between">
        <h2 id="my-games-heading" className="font-display text-xl text-ink">
          My games
        </h2>
        <span className="text-xs text-ink-faint">{GAMES.length} games</span>
      </div>
      <ul className="grid gap-2 md:grid-cols-2">
        {GAMES.map((game) => (
          <li key={game.id}>
            <article
              className="group flex items-center gap-3 rounded-lg border border-edge bg-surface/60 p-2.5 transition-colors hover:border-edge-strong"
              data-testid={`game-card-${game.id}`}
            >
              <div
                className="h-14 w-14 shrink-0 overflow-hidden rounded-md"
                style={{ boxShadow: `0 0 0 1px ${game.accent}55` }}
              >
                <GameArt game={game} />
              </div>
              <div className="min-w-0 flex-1">
                <h3 className="text-sm font-semibold text-ink">{game.title}</h3>
                <p className="mt-0.5 line-clamp-2 text-xs text-ink-muted">{game.tagline}</p>
                <div className="mt-1 flex flex-wrap gap-1">
                  {game.tags.map((tag) => (
                    <span
                      key={tag}
                      className="rounded-full border border-edge px-1.5 py-px text-[10px] text-ink-faint"
                    >
                      {tag}
                    </span>
                  ))}
                </div>
              </div>
              <button
                type="button"
                onClick={() => goTo(game.screen)}
                className="shrink-0 rounded-md px-3 py-1.5 text-xs font-semibold text-night transition-opacity hover:opacity-90"
                style={{ background: game.accent }}
                aria-label={`Play ${game.title}`}
              >
                Play
              </button>
            </article>
          </li>
        ))}
      </ul>
    </section>
  );
}
