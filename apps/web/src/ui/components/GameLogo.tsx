import { useId } from 'react';
import { GAMES, type GameEntry } from '../../arcade/catalog';

/** Rounded-square tile with the game's gradient, sheen and edge, shared by every logo. */
function Tile({ game, uid }: { game: GameEntry; uid: string }) {
  return (
    <>
      <defs>
        <linearGradient id={`${uid}-bg`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor={game.gradient[0]} />
          <stop offset="100%" stopColor={game.gradient[1]} />
        </linearGradient>
        <linearGradient id={`${uid}-sheen`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#fff" stopOpacity="0.28" />
          <stop offset="45%" stopColor="#fff" stopOpacity="0" />
        </linearGradient>
      </defs>
      <rect width="64" height="64" rx="15" fill={`url(#${uid}-bg)`} />
    </>
  );
}

function Finish({ uid }: { uid: string }) {
  return (
    <>
      <rect width="64" height="64" rx="15" fill={`url(#${uid}-sheen)`} />
      <rect
        x="0.75"
        y="0.75"
        width="62.5"
        height="62.5"
        rx="14.25"
        fill="none"
        stroke="#fff"
        strokeOpacity="0.22"
        strokeWidth="1.5"
      />
    </>
  );
}

function FrontierArt({ game, uid }: { game: GameEntry; uid: string }) {
  return (
    <>
      <defs>
        <radialGradient id={`${uid}-sun`}>
          <stop offset="0%" stopColor="#fff4c2" />
          <stop offset="55%" stopColor={game.detail} />
          <stop offset="100%" stopColor={game.detail} stopOpacity="0" />
        </radialGradient>
      </defs>
      <circle cx="42" cy="24" r="15" fill={`url(#${uid}-sun)`} opacity="0.9" />
      <circle cx="42" cy="24" r="7" fill="#fde68a" />
      <path d="M2 50 L20 28 L30 38 L40 26 L62 50 L62 64 L2 64 Z" fill="#0b4a33" />
      <path d="M-2 64 L24 34 L46 64 Z" fill="#06301f" />
      <path d="M24 34 L29.5 40.5 L26 39 L23 42 L20.5 39 L18.5 40.5 Z" fill="#ecfdf5" />
      <path d="M40 26 L44.5 31 L41.5 30 L39 32.5 L36.5 30.5 Z" fill="#d1fae5" opacity="0.85" />
      <path d="M24 34 V20" stroke="#fef3c7" strokeWidth="1.6" strokeLinecap="round" />
      <path d="M24 20.5 L33 23.5 L24 26.5 Z" fill={game.detail} />
      <path d="M44 58 l3-6 3 6 Z M38 60 l2.4-5 2.4 5 Z" fill="#0f5c3f" />
      <path d="M10 60 h10" stroke={game.detail} strokeOpacity="0.5" strokeWidth="1" />
    </>
  );
}

function CarromArt({ game }: { game: GameEntry }) {
  const coins: [number, number, string][] = [
    [27, 32, '#fdf6e9'],
    [37, 32, '#2a1d18'],
    [29.5, 27.7, '#2a1d18'],
    [34.5, 27.7, '#fdf6e9'],
    [29.5, 36.3, '#fdf6e9'],
    [34.5, 36.3, '#2a1d18'],
  ];
  return (
    <>
      <rect x="9" y="9" width="46" height="46" rx="7" fill="#4a1710" />
      <rect x="13" y="13" width="38" height="38" rx="3" fill={game.detail} />
      <rect
        x="13"
        y="13"
        width="38"
        height="38"
        rx="3"
        fill="none"
        stroke="#7c2d12"
        strokeOpacity="0.35"
      />
      {[
        [16.5, 16.5],
        [47.5, 16.5],
        [16.5, 47.5],
        [47.5, 47.5],
      ].map(([cx, cy]) => (
        <circle key={`${cx}-${cy}`} cx={cx} cy={cy} r="3" fill="#1a0b08" />
      ))}
      <rect x="18" y="43" width="28" height="3" rx="1.5" fill="none" stroke="#9a3412" />
      <circle cx="32" cy="32" r="9.5" fill="none" stroke="#9a3412" strokeWidth="0.9" />
      {coins.map(([cx, cy, fill]) => (
        <circle
          key={`${cx}-${cy}`}
          cx={cx}
          cy={cy}
          r="2.4"
          fill={fill}
          stroke="#000"
          strokeOpacity="0.25"
          strokeWidth="0.5"
        />
      ))}
      <circle cx="32" cy="32" r="2.6" fill="#e11d48" stroke="#fff" strokeOpacity="0.6" />
      <circle cx="32" cy="44.5" r="3.6" fill={game.accent} stroke="#fff" strokeWidth="1" />
    </>
  );
}

function HoleItArt({ game, uid }: { game: GameEntry; uid: string }) {
  return (
    <>
      <defs>
        <radialGradient id={`${uid}-halo`}>
          <stop offset="30%" stopColor="#000" />
          <stop offset="44%" stopColor="#000" />
          <stop offset="52%" stopColor="#fff7ed" />
          <stop offset="62%" stopColor={game.detail} />
          <stop offset="80%" stopColor={game.accent} stopOpacity="0.55" />
          <stop offset="100%" stopColor={game.accent} stopOpacity="0" />
        </radialGradient>
        <linearGradient id={`${uid}-disk`} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor={game.detail} stopOpacity="0" />
          <stop offset="30%" stopColor="#fde68a" />
          <stop offset="70%" stopColor={game.detail} />
          <stop offset="100%" stopColor={game.accent} stopOpacity="0" />
        </linearGradient>
      </defs>
      {[
        [10, 12, 0.9],
        [52, 10, 0.7],
        [54, 50, 0.8],
        [9, 46, 0.6],
      ].map(([cx, cy, r]) => (
        <circle key={`${cx}`} cx={cx} cy={cy} r={r} fill="#fff" opacity="0.8" />
      ))}
      <circle cx="32" cy="32" r="24" fill={`url(#${uid}-halo)`} />
      <ellipse
        cx="32"
        cy="32"
        rx="25"
        ry="6.5"
        fill="none"
        stroke={`url(#${uid}-disk)`}
        strokeWidth="2.6"
        transform="rotate(-18 32 32)"
      />
      <circle cx="32" cy="32" r="9.6" fill="#05010d" />
      <path
        d="M22.5 28.5 a10 10 0 0 1 19 0"
        fill="none"
        stroke="#fff7ed"
        strokeWidth="1.3"
        strokeLinecap="round"
        transform="rotate(-18 32 32)"
      />
      <rect x="45" y="15" width="5" height="5" rx="1" fill="#e2e8f0" transform="rotate(30 47 17)" />
      <rect
        x="13"
        y="38"
        width="6"
        height="3.2"
        rx="1"
        fill="#f87171"
        transform="rotate(-25 16 39)"
      />
      <circle cx="49" cy="42" r="1.8" fill="#86efac" />
    </>
  );
}

function StickyArt({ game, uid }: { game: GameEntry; uid: string }) {
  return (
    <>
      <defs>
        <radialGradient id={`${uid}-burst`}>
          <stop offset="0%" stopColor="#fffbe6" />
          <stop offset="40%" stopColor={game.detail} stopOpacity="0.9" />
          <stop offset="100%" stopColor={game.detail} stopOpacity="0" />
        </radialGradient>
      </defs>
      <path
        d="M45 7 L48 15 L56 12 L52 19.5 L59 24 L50.5 25 L52 33 L45.5 27.5 L40 34 L39.5 25.5 L31 24 L38.5 19.5 L35 12 L42.5 15 Z"
        fill={game.detail}
        opacity="0.95"
      />
      <circle cx="45" cy="21" r="12" fill={`url(#${uid}-burst)`} />
      <path
        d="M14 47 C 22 26, 40 16, 55 14"
        fill="none"
        stroke="#fff"
        strokeOpacity="0.55"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeDasharray="1 5"
      />
      <g stroke="#fff" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" fill="none">
        <path d="M24 33 L20 45 L13 50" />
        <path d="M20 45 L28 54" />
        <path d="M24 33 L26 22" />
        <path d="M25.5 25 L17 29 L13 25" />
        <path d="M25.5 25 L35 24 L41 18" />
      </g>
      <circle cx="27.5" cy="16" r="5" fill="#fff" />
      <path d="M23 14.5 L32.5 14" stroke="#e0287c" strokeWidth="2" strokeLinecap="round" />
      <path d="M40 19 L51 8" stroke={game.detail} strokeWidth="3.2" strokeLinecap="round" />
      <path d="M38 16 L43 21" stroke="#fff" strokeWidth="2.2" strokeLinecap="round" />
    </>
  );
}

function PinballArt({ game, uid }: { game: GameEntry; uid: string }) {
  return (
    <>
      <defs>
        <radialGradient id={`${uid}-ball`} cx="0.36" cy="0.3" r="0.75">
          <stop offset="0%" stopColor="#ffffff" />
          <stop offset="38%" stopColor="#c3d0f0" />
          <stop offset="72%" stopColor="#51649f" />
          <stop offset="100%" stopColor="#141c40" />
        </radialGradient>
        <linearGradient id={`${uid}-bolt`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#f8ffd8" />
          <stop offset="100%" stopColor={game.accent} />
        </linearGradient>
        <radialGradient id={`${uid}-halo`}>
          <stop offset="0%" stopColor={game.detail} stopOpacity="0.6" />
          <stop offset="100%" stopColor={game.detail} stopOpacity="0" />
        </radialGradient>
      </defs>
      <circle cx="33" cy="25" r="25" fill={`url(#${uid}-halo)`} />
      <path
        d="M39 3 L17 31 H28 L22 50 L47 21 H35 Z"
        fill={`url(#${uid}-bolt)`}
        stroke="#1a2404"
        strokeOpacity="0.55"
        strokeWidth="1.2"
        strokeLinejoin="round"
      />
      <g stroke="#0a1030" strokeWidth="1.2" strokeLinejoin="round" fill="#f3f6ff">
        <path d="M7.6 43.8 L26.6 53.2 A2.7 2.7 0 0 1 24.4 58.2 L5.2 50.9 A4 4 0 0 1 7.6 43.8 Z" />
        <path d="M56.4 43.8 L37.4 53.2 A2.7 2.7 0 0 0 39.6 58.2 L58.8 50.9 A4 4 0 0 0 56.4 43.8 Z" />
      </g>
      <circle cx="6.6" cy="47.4" r="1.6" fill={game.accent} />
      <circle cx="57.4" cy="47.4" r="1.6" fill={game.accent} />
      <circle cx="46" cy="36" r="8.6" fill={`url(#${uid}-ball)`} />
      <ellipse
        cx="43.2"
        cy="32.6"
        rx="2.6"
        ry="1.6"
        fill="#fff"
        transform="rotate(-35 43.2 32.6)"
      />
    </>
  );
}

function ChessArt({ game, uid }: { game: GameEntry; uid: string }) {
  const tiles = [];
  for (let r = 0; r < 4; r++)
    for (let f = 0; f < 6; f++)
      if ((r + f) % 2 === 0)
        tiles.push(<rect key={`${r}-${f}`} x={2 + f * 10} y={44 + r * 5} width="10" height="5" />);
  return (
    <>
      <defs>
        <linearGradient id={`${uid}-gold`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#fff4c9" />
          <stop offset="55%" stopColor={game.accent} />
          <stop offset="100%" stopColor="#8a5a12" />
        </linearGradient>
        <radialGradient id={`${uid}-halo`}>
          <stop offset="0%" stopColor={game.accent} stopOpacity="0.55" />
          <stop offset="100%" stopColor={game.accent} stopOpacity="0" />
        </radialGradient>
      </defs>
      <rect x="0" y="44" width="64" height="20" fill="#f6e7c1" opacity="0.16" />
      <g fill="#f6e7c1" opacity="0.32">
        {tiles}
      </g>
      <circle cx="32" cy="26" r="22" fill={`url(#${uid}-halo)`} />
      <path
        d="M30.4 6 h3.2 v3.4 h3.4 v3.2 h-3.4 v3 c3.6 0.8 6 3.6 6 7.2 c0 3-1.8 5.4-4.2 6.6 l2.4 10.6 h3.6 v3.6 h-21 v-3.6 h3.6 l2.4-10.6 c-2.4-1.2-4.2-3.6-4.2-6.6 c0-3.6 2.4-6.4 6-7.2 v-3 h-3.4 v-3.2 h3.4 Z"
        fill={`url(#${uid}-gold)`}
        stroke="#3b2208"
        strokeOpacity="0.5"
        strokeWidth="0.8"
        strokeLinejoin="round"
      />
      <path d="M25.5 33.5 h13" stroke="#3b2208" strokeOpacity="0.45" strokeWidth="1.2" />
      <ellipse cx="29.4" cy="21.5" rx="1.6" ry="3.6" fill="#fff" opacity="0.55" />
      <path
        d="M11 44 c0-4 1.6-6.5 3-8 c-1.3-1-1.6-2.6-0.6-4 c-1.4-1.4-0.6-4 1.6-4.4 c2.2-0.4 4.4 1.2 4.6 3.4 c1.4 2 1.8 5.2 0.6 7.6 l1.8 5.4 Z"
        fill="#1a0f2e"
        opacity="0.75"
      />
      <path
        d="M47 44 l1.6-9 c-1.4-0.8-2-2.4-1.2-3.8 c0.9-1.6 3-2 4.4-0.9 c1.4-1.1 3.5-0.7 4.4 0.9 c0.8 1.4 0.2 3-1.2 3.8 l1.6 9 Z"
        fill="#1a0f2e"
        opacity="0.75"
      />
    </>
  );
}

function NovaArt({ game, uid }: { game: GameEntry; uid: string }) {
  return (
    <>
      <defs>
        <radialGradient id={`${uid}-flame`}>
          <stop offset="0%" stopColor="#fff" />
          <stop offset="50%" stopColor={game.accent} stopOpacity="0.85" />
          <stop offset="100%" stopColor={game.accent} stopOpacity="0" />
        </radialGradient>
        <linearGradient id={`${uid}-hull`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#ffffff" />
          <stop offset="100%" stopColor="#93c5fd" />
        </linearGradient>
      </defs>
      <g stroke={game.accent} strokeLinecap="round" opacity="0.55">
        <path d="M9 10 v9" strokeWidth="1.2" />
        <path d="M55 14 v12" strokeWidth="1.2" />
        <path d="M13 34 v7" strokeWidth="1" />
        <path d="M52 40 v8" strokeWidth="1" />
      </g>
      <ellipse cx="27" cy="53" rx="3.4" ry="7" fill={`url(#${uid}-flame)`} />
      <ellipse cx="37" cy="53" rx="3.4" ry="7" fill={`url(#${uid}-flame)`} />
      <path
        d="M32 8 L36 22 L37 30 L52 40 L52 45 L38 42 L37 48 L27 48 L26 42 L12 45 L12 40 L27 30 L28 22 Z"
        fill={`url(#${uid}-hull)`}
        stroke="#0b1e4a"
        strokeOpacity="0.35"
        strokeWidth="0.8"
      />
      <path d="M32 8 L34 22 L32 46 L30 22 Z" fill="#1d4ed8" opacity="0.35" />
      <ellipse cx="32" cy="26" rx="2.6" ry="5.5" fill="#0b1e4a" />
      <ellipse cx="31.2" cy="24.5" rx="0.9" ry="2.4" fill={game.accent} opacity="0.9" />
      <path
        d="M12 40 L12 45 L18 44 L18 39.5 Z M52 40 L52 45 L46 44 L46 39.5 Z"
        fill={game.accent}
      />
      <path d="M20 37 v-9 M44 37 v-9" stroke="#e0f2fe" strokeWidth="1.6" strokeLinecap="round" />
    </>
  );
}

function JetArt({ game, uid }: { game: GameEntry; uid: string }) {
  return (
    <>
      <defs>
        <radialGradient id={`${uid}-sun`}>
          <stop offset="0%" stopColor="#fff6dc" />
          <stop offset="60%" stopColor="#ffd890" />
          <stop offset="100%" stopColor="#ffb65c" />
        </radialGradient>
        <linearGradient id={`${uid}-jet`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#ffffff" />
          <stop offset="100%" stopColor="#b9c6d8" />
        </linearGradient>
      </defs>
      <circle cx="32" cy="35" r="19" fill={`url(#${uid}-sun)`} />
      <path d="M0 45 h64 v19 h-64 Z" fill="#0c1734" />
      <g stroke={game.accent} strokeLinecap="round" strokeWidth="1.8">
        <path d="M14 50 h9 M41 50 h9" />
        <path d="M20 55 h7 M37 55 h7" opacity="0.7" />
      </g>
      <path d="M29.6 47 L32 60 L34.4 47 Z" fill="#ffcf7a" />
      <path
        d="M32 6 L35 17 L36 25 L56 37 L56 41.5 L37.4 38.4 L36.6 42.6 L44 48.4 L44 51.4 L32 49 L20 51.4 L20 48.4 L27.4 42.6 L26.6 38.4 L8 41.5 L8 37 L28 25 L29 17 Z"
        fill={`url(#${uid}-jet)`}
        stroke="#0c1734"
        strokeWidth="1.8"
        strokeLinejoin="round"
      />
      <path d="M32 27 L33.2 47.6 L32 49 L30.8 47.6 Z" fill="#5a6a85" />
      <ellipse cx="32" cy="20" rx="1.9" ry="5" fill="#0c1734" />
      <path
        d="M56 37 L56 41.5 L49.5 40.4 L49.5 33.1 Z M8 37 L8 41.5 L14.5 40.4 L14.5 33.1 Z"
        fill={game.accent}
      />
    </>
  );
}

/** A game's logo: its emblem on a tile in the game's own colours. */
export function GameLogo({
  id,
  className = 'h-12 w-12',
  title,
}: {
  id: string;
  className?: string;
  /** Accessible name; leave out where the game's title is already next to the logo. */
  title?: string;
}) {
  const uid = `g${useId().replace(/:/g, '')}`;
  const game = GAMES.find((g) => g.id === id) ?? GAMES[0]!;
  let art;
  switch (game.id) {
    case 'carrom':
      art = <CarromArt game={game} />;
      break;
    case 'hole-it':
      art = <HoleItArt game={game} uid={uid} />;
      break;
    case 'sticky-fight':
      art = <StickyArt game={game} uid={uid} />;
      break;
    case 'nova-strike':
      art = <NovaArt game={game} uid={uid} />;
      break;
    case 'chess-3d':
      art = <ChessArt game={game} uid={uid} />;
      break;
    case 'pinball':
      art = <PinballArt game={game} uid={uid} />;
      break;
    case 'jet-ace':
      art = <JetArt game={game} uid={uid} />;
      break;
    default:
      art = <FrontierArt game={game} uid={uid} />;
  }
  return (
    <svg
      viewBox="0 0 64 64"
      className={className}
      role={title ? 'img' : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
    >
      {title ? <title>{title}</title> : null}
      <clipPath id={`${uid}-clip`}>
        <rect width="64" height="64" rx="15" />
      </clipPath>
      <Tile game={game} uid={uid} />
      <g clipPath={`url(#${uid}-clip)`}>{art}</g>
      <Finish uid={uid} />
    </svg>
  );
}

/** The collection's own mark: a gamepad on a tile in every game's colours. */
export function BrandMark({ className = 'h-10 w-10' }: { className?: string }) {
  const uid = `b${useId().replace(/:/g, '')}`;
  return (
    <svg viewBox="0 0 64 64" className={className} aria-hidden="true">
      <defs>
        <linearGradient id={`${uid}-bg`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#ff4fa3" />
          <stop offset="50%" stopColor="#8b5cf6" />
          <stop offset="100%" stopColor="#22d3ee" />
        </linearGradient>
        <linearGradient id={`${uid}-sheen`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#fff" stopOpacity="0.35" />
          <stop offset="50%" stopColor="#fff" stopOpacity="0" />
        </linearGradient>
      </defs>
      <rect width="64" height="64" rx="16" fill={`url(#${uid}-bg)`} />
      <path
        d="M19 24 h26 a10 10 0 0 1 9.6 7.3 l2.6 9.6 a5.6 5.6 0 0 1 -9.4 5.3 L42 40 H22 l-5.8 6.2 a5.6 5.6 0 0 1 -9.4 -5.3 l2.6 -9.6 A10 10 0 0 1 19 24 Z"
        fill="#fff"
      />
      <path d="M21 29 v8 M17 33 h8" stroke="#6d28d9" strokeWidth="2.6" strokeLinecap="round" />
      <circle cx="42" cy="30.5" r="2.3" fill="#e0287c" />
      <circle cx="47" cy="35.5" r="2.3" fill="#0891b2" />
      <rect width="64" height="64" rx="16" fill={`url(#${uid}-sheen)`} />
    </svg>
  );
}
