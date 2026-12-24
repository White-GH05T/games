import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  ArrowLeft,
  ChessBishop,
  ChessKing,
  ChessKnight,
  ChessPawn,
  ChessQueen,
  ChessRook,
  Cpu,
  Crown,
  Flag,
  Flame,
  Globe,
  Handshake,
  Leaf,
  Play,
  RotateCcw,
  Settings2,
  Shuffle,
  Skull,
  Swords,
  Undo2,
  Users,
  type LucideIcon,
} from 'lucide-react';
import { LEVEL_INFO, LEVELS, type Level } from '../../arcade/chess/ai';
import { ChessGame, type ChessHud } from '../../arcade/chess/ChessGame';
import type { Opponent, SidePick } from '../../arcade/chess/meta';
import { OnlineChess } from '../../arcade/chess/online';
import { BISHOP, KNIGHT, QUEEN, ROOK, type Color, type PieceType } from '../../arcade/chess/rules';
import { avatarOf, useProfile } from '../../online/profile';
import { headedForRoom, onlineAvailable, useRoom } from '../../online/roomStore';
import { useApp } from '../../state/appStore';
import { GameLogo } from '../components/GameLogo';
import { LeaveGame } from '../online/LeaveGame';
import { OnlineLobby } from '../online/OnlineLobby';
import { Chat } from '../online/Chat';
import { Presence, useFriend } from '../online/Presence';

const GOLD = '#e8b84a';

const LEVEL_ICONS: Record<Level, LucideIcon> = {
  easy: Leaf,
  normal: Swords,
  difficult: Flame,
  hell: Skull,
};

const PIECE_ICONS: Record<PieceType, LucideIcon> = {
  p: ChessPawn,
  n: ChessKnight,
  b: ChessBishop,
  r: ChessRook,
  q: ChessQueen,
  k: ChessKing,
};

const PIECE_VALUE: Record<PieceType, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };

const colorName = (c: Color) => (c === 'w' ? 'White' : 'Black');

function Button({
  children,
  onClick,
  tone = 'gold',
  label,
  testId,
  disabled,
  autoFocus,
}: {
  children: ReactNode;
  onClick: () => void;
  tone?: 'gold' | 'plain';
  label?: string;
  testId?: string;
  disabled?: boolean;
  autoFocus?: boolean;
}) {
  const tones = {
    gold: 'bg-gradient-to-b from-[#ffe7a3] to-[#c98a1f] text-[#3b2208] shadow-[0_5px_0_#6b440c,0_0_26px_rgba(232,184,74,0.45)]',
    plain: 'bg-white/12 text-white shadow-[0_4px_0_rgba(0,0,0,0.35)]',
  };
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      data-testid={testId}
      disabled={disabled}
      autoFocus={autoFocus}
      className={`inline-flex items-center justify-center gap-2 rounded-2xl px-6 py-3 font-display text-lg font-extrabold tracking-wide uppercase transition-transform active:translate-y-1 disabled:opacity-40 ${tones[tone]}`}
    >
      {children}
    </button>
  );
}

const ICON_BUTTON =
  'grid h-10 w-10 place-items-center rounded-xl border border-white/15 bg-black/55 text-white backdrop-blur transition-colors hover:bg-white/15 disabled:opacity-35';

function IconButton({
  icon: Icon,
  label,
  onClick,
  disabled,
  testId,
}: {
  icon: LucideIcon;
  label: string;
  onClick: () => void;
  disabled?: boolean;
  testId?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      title={label}
      data-testid={testId}
      className={ICON_BUTTON}
    >
      <Icon className="h-5 w-5" aria-hidden="true" />
    </button>
  );
}

function Panel({ children }: { children: ReactNode }) {
  return (
    <div className="safe-area absolute inset-0 z-20 grid place-items-center overflow-y-auto bg-[#0b0616]/55 p-3 backdrop-blur-sm">
      <div className="flex w-full max-w-md flex-col items-center gap-4 rounded-3xl border border-[#e8b84a]/30 bg-gradient-to-b from-[#2a1846]/95 to-[#120a20]/95 p-5 text-center shadow-[0_0_60px_rgba(232,184,74,0.22)] sm:p-6">
        {children}
      </div>
    </div>
  );
}

function Segmented<T extends string>({
  label,
  value,
  options,
  onPick,
}: {
  label: string;
  value: T;
  options: { id: T; label: string; icon: LucideIcon }[];
  onPick: (v: T) => void;
}) {
  return (
    <div className="w-full">
      <div className="mb-1.5 text-left text-[11px] font-bold tracking-wide text-white/60 uppercase">
        {label}
      </div>
      <div
        className="grid gap-2"
        style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}
        role="group"
        aria-label={label}
      >
        {options.map((o) => {
          const on = o.id === value;
          return (
            <button
              key={o.id}
              type="button"
              aria-pressed={on}
              onClick={() => onPick(o.id)}
              className="flex items-center justify-center gap-2 rounded-xl border-2 px-2 py-2.5 text-sm font-extrabold text-white transition-colors"
              style={{
                borderColor: on ? GOLD : 'rgba(255,255,255,0.1)',
                background: on ? 'rgba(232,184,74,0.16)' : 'rgba(255,255,255,0.04)',
              }}
            >
              <o.icon
                className="h-4 w-4"
                style={{ color: on ? GOLD : '#ffffffaa' }}
                aria-hidden="true"
              />
              {o.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function LevelPicker({ hud, onPick }: { hud: ChessHud; onPick: (l: Level) => void }) {
  const picked = hud.save.level;
  const info = LEVEL_INFO[picked];
  const rec = hud.save.record[picked];
  return (
    <div className="w-full" data-testid="chess-levels">
      <div className="mb-1.5 text-left text-[11px] font-bold tracking-wide text-white/60 uppercase">
        Computer level
      </div>
      <div
        className="grid grid-cols-2 gap-2 sm:grid-cols-4"
        role="group"
        aria-label="Computer level"
      >
        {LEVELS.map((l) => {
          const m = LEVEL_INFO[l];
          const Icon = LEVEL_ICONS[l];
          const on = l === picked;
          return (
            <button
              key={l}
              type="button"
              onClick={() => onPick(l)}
              aria-pressed={on}
              aria-label={`${m.label} level, win ${m.prize} crowns`}
              className="flex flex-col items-center gap-0.5 rounded-xl border-2 px-2 py-2 transition-colors"
              style={{
                borderColor: on ? m.color : 'rgba(255,255,255,0.1)',
                background: on ? `${m.color}24` : 'rgba(255,255,255,0.04)',
                boxShadow: on ? `0 0 18px ${m.color}55` : 'none',
              }}
            >
              <Icon className="h-5 w-5" style={{ color: m.color }} aria-hidden="true" />
              <span className="font-display text-sm font-extrabold text-white">{m.label}</span>
              <span className="flex items-center gap-1 text-[11px] font-bold text-[#ffd84d]">
                <Crown className="h-3 w-3" aria-hidden="true" />
                {m.prize}
              </span>
            </button>
          );
        })}
      </div>
      <p className="mt-2 text-left text-xs text-white/60">
        <span className="font-bold" style={{ color: info.color }}>
          {info.label}:
        </span>{' '}
        {info.blurb} Win {info.prize} crowns, or {Math.floor(info.prize / 3)} for a draw.
        {rec.won + rec.lost + rec.drawn > 0
          ? ` Your record: ${rec.won} won, ${rec.lost} lost, ${rec.drawn} drawn.`
          : ''}
      </p>
    </div>
  );
}

function Setup({ hud, game }: { hud: ChessHud; game: ChessGame }) {
  const s = hud.save;
  const phase = useRoom((r) => r.phase);
  const opponents: { id: Opponent; label: string; icon: LucideIcon }[] = [
    { id: 'cpu', label: 'Computer', icon: Cpu },
    { id: 'local', label: '2 Players', icon: Users },
  ];
  if (onlineAvailable) opponents.push({ id: 'online', label: 'Online', icon: Globe });
  return (
    <Panel>
      <GameLogo id="chess-3d" className="h-16 w-16 drop-shadow-[0_0_20px_rgba(232,184,74,0.5)]" />
      <div>
        <h1 className="font-display text-3xl font-extrabold tracking-wide text-white">Chess 3D</h1>
        <p className="mt-1 flex items-center justify-center gap-1.5 text-sm font-bold text-[#ffd84d]">
          <Crown className="h-4 w-4" aria-hidden="true" />
          <span data-testid="chess-crowns">{s.crowns}</span> crowns
        </p>
      </div>
      <Segmented
        label="Opponent"
        value={s.opponent}
        options={opponents}
        onPick={(opponent) => {
          if (phase !== 'idle') useRoom.getState().leave();
          game.configure({ opponent });
        }}
      />
      {s.opponent === 'online' ? (
        <OnlineLobby game="chess" title="Chess" accent={GOLD} />
      ) : s.opponent === 'cpu' ? (
        <>
          <LevelPicker hud={hud} onPick={(level) => game.configure({ level })} />
          <Segmented<SidePick>
            label="Play as"
            value={s.side}
            options={[
              { id: 'w', label: 'White', icon: ChessKing },
              { id: 'b', label: 'Black', icon: ChessQueen },
              { id: 'random', label: 'Random', icon: Shuffle },
            ]}
            onPick={(side) => game.configure({ side })}
          />
        </>
      ) : (
        <div className="w-full text-left">
          <p className="text-xs text-white/65">
            Take turns on this device. White moves first. Undo is allowed; no crowns are won.
          </p>
          <label className="mt-3 flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-white/10 bg-white/5 px-3 py-2.5 text-sm font-bold text-white">
            Turn the board for each player
            <input
              type="checkbox"
              checked={s.rotate}
              onChange={(e) => game.configure({ rotate: e.target.checked })}
              className="h-5 w-5 accent-[#e8b84a]"
            />
          </label>
        </div>
      )}
      {s.opponent === 'online' ? null : (
        <Button onClick={() => game.start()} testId="chess-start" autoFocus>
          <Play className="h-5 w-5" aria-hidden="true" />
          Play
        </Button>
      )}
      <p className="text-[11px] text-white/45">
        Tap a piece, then a glowing square. Drag to turn the board; pinch or scroll to zoom.
      </p>
    </Panel>
  );
}

function Taken({ pieces, color }: { pieces: PieceType[]; color: Color }) {
  // Pieces taken BY `color` belong to the other side, so draw them in that colour.
  const fill = color === 'w' ? '#2b2733' : '#f2e7d3';
  return (
    <span className="flex min-h-4 flex-wrap items-center">
      {pieces.map((p, i) => {
        const Icon = PIECE_ICONS[p];
        return (
          <Icon
            key={i}
            className="-ml-0.5 h-4 w-4 first:ml-0"
            style={{ color: fill, filter: 'drop-shadow(0 0 1.5px rgba(255,255,255,0.7))' }}
            aria-hidden="true"
          />
        );
      })}
    </span>
  );
}

function PlayerCard({ hud, color }: { hud: ChessHud; color: Color }) {
  const active = hud.phase === 'playing' && hud.turn === color;
  const profile = useProfile((s) => s.profile);
  const friend = useFriend();
  const online = hud.opponent === 'online';
  const name =
    hud.opponent === 'local'
      ? `Player ${color === 'w' ? 1 : 2}`
      : color === hud.human
        ? online
          ? `${profile?.name ?? ''} (you)`
          : 'You'
        : online
          ? friend.name
          : `Computer · ${LEVEL_INFO[hud.level].label}`;
  const taken = hud.taken[color];
  const mine = taken.reduce((a, p) => a + PIECE_VALUE[p], 0);
  const theirs = hud.taken[color === 'w' ? 'b' : 'w'].reduce((a, p) => a + PIECE_VALUE[p], 0);
  return (
    <div
      className="flex min-w-0 items-center gap-2 rounded-xl border bg-black/55 px-2.5 py-1.5 backdrop-blur transition-colors"
      style={{ borderColor: active ? GOLD : 'rgba(255,255,255,0.12)' }}
      data-testid={`chess-player-${color}`}
    >
      <span
        className="h-3.5 w-3.5 shrink-0 rounded-full border border-white/40"
        style={{ background: color === 'w' ? '#f2e7d3' : '#2b2733' }}
        aria-hidden="true"
      />
      {online ? (
        <span className="text-xl leading-none" aria-hidden="true">
          {color === hud.human ? avatarOf(profile) : friend.avatar}
        </span>
      ) : null}
      <div className="min-w-0 text-left">
        <div className="flex items-center gap-1.5 truncate text-xs font-extrabold text-white">
          {name}
          {active && hud.thinking && color !== hud.human ? (
            <span className="animate-pulse text-[10px] font-bold text-[#ffd84d]">thinking…</span>
          ) : null}
        </div>
        <div className="flex items-center gap-1 text-[10px] font-bold text-white/60">
          <Taken pieces={taken} color={color} />
          {mine > theirs ? <span>+{mine - theirs}</span> : null}
        </div>
      </div>
    </div>
  );
}

function statusLine(hud: ChessHud, friend: string): string {
  if (hud.phase !== 'playing') return '';
  if (hud.opponent !== 'local') {
    const them = hud.opponent === 'cpu' ? 'Computer' : friend;
    if (hud.turn !== hud.human) return hud.check ? `${them} is in check` : `${them} to move`;
    return hud.check ? 'Check! Your move' : 'Your move';
  }
  const who = `${colorName(hud.turn)} (Player ${hud.turn === 'w' ? 1 : 2})`;
  return hud.check ? `Check! ${who} to move` : `${who} to move`;
}

function MoveList({ moves }: { moves: string[] }) {
  const ref = useRef<HTMLOListElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (el) el.scrollLeft = el.scrollWidth;
  }, [moves.length]);
  if (moves.length === 0) return null;
  const pairs: string[][] = [];
  for (let i = 0; i < moves.length; i += 2) pairs.push(moves.slice(i, i + 2));
  return (
    <ol
      ref={ref}
      className="[scrollbar-width:none] flex max-w-full gap-2 overflow-x-auto rounded-xl border border-white/10 bg-black/55 px-2.5 py-1.5 text-xs font-bold whitespace-nowrap text-white/85 backdrop-blur"
      aria-label="Moves"
      data-testid="chess-moves"
    >
      {pairs.map((p, i) => (
        <li key={i} className="flex gap-1">
          <span className="text-white/40">{i + 1}.</span>
          {p.map((m, j) => (
            <span key={j} className={i * 2 + j === moves.length - 1 ? 'text-[#ffd84d]' : ''}>
              {m}
            </span>
          ))}
        </li>
      ))}
    </ol>
  );
}

function Promotion({ hud, game }: { hud: ChessHud; game: ChessGame }) {
  const options = [
    { type: QUEEN, name: 'Queen', icon: ChessQueen },
    { type: ROOK, name: 'Rook', icon: ChessRook },
    { type: BISHOP, name: 'Bishop', icon: ChessBishop },
    { type: KNIGHT, name: 'Knight', icon: ChessKnight },
  ];
  return (
    <Panel>
      <h2 className="font-display text-2xl font-extrabold text-white">Promote your pawn</h2>
      <div className="grid w-full grid-cols-4 gap-2">
        {options.map((o) => (
          <button
            key={o.type}
            type="button"
            onClick={() => game.promote(o.type)}
            aria-label={`Promote to ${o.name}`}
            className="flex flex-col items-center gap-1 rounded-xl border-2 border-white/10 bg-white/5 py-3 text-xs font-extrabold text-white hover:border-[#e8b84a]"
          >
            <o.icon
              className="h-9 w-9"
              style={{ color: hud.turn === 'w' ? '#f2e7d3' : '#a99fc0' }}
              aria-hidden="true"
            />
            {o.name}
          </button>
        ))}
      </div>
      <Button tone="plain" onClick={() => game.cancelPromotion()}>
        Cancel
      </Button>
    </Panel>
  );
}

interface Votes {
  mine: boolean;
  theirs: boolean;
}

const REASONS: Record<string, string> = {
  stalemate: 'Stalemate: no legal moves, but no check.',
  'fifty-moves': 'Fifty moves without a capture or pawn move.',
  repetition: 'The same position came up three times.',
  insufficient: 'Neither side has enough pieces left to mate.',
};

/** Rematch for an online game: it starts once both players have asked for it. */
function Rematch({ votes, onAgain }: { votes: Votes; onAgain: () => void }) {
  const playing = useRoom((s) => s.phase === 'playing');
  const friend = useFriend();
  return (
    <>
      <p className="w-full text-sm font-bold text-white/80" role="status">
        {!playing
          ? `${friend.name} left the game.`
          : votes.mine
            ? `Waiting for ${friend.name}…`
            : votes.theirs
              ? `${friend.name} wants a rematch!`
              : 'Colours swap in a rematch.'}
      </p>
      {playing ? (
        <Button onClick={onAgain} testId="chess-again" disabled={votes.mine} autoFocus>
          <RotateCcw className="h-5 w-5" aria-hidden="true" />
          Rematch
        </Button>
      ) : null}
    </>
  );
}

function Result({
  hud,
  game,
  votes,
  onAgain,
}: {
  hud: ChessHud;
  game: ChessGame;
  votes: Votes;
  onAgain: () => void;
}) {
  const friend = useFriend();
  const online = hud.opponent === 'online';
  const w = hud.winner;
  let title: string;
  let sub: string;
  if (w === null) {
    title = 'Draw';
    sub = REASONS[hud.status] ?? 'The game is drawn.';
  } else if (hud.opponent !== 'local') {
    title = w === hud.human ? 'You win!' : 'You lose';
    sub = hud.resigned
      ? `${w === hud.human ? friend.name : 'You'} resigned.`
      : w === hud.human
        ? 'Checkmate.'
        : 'Checkmated.';
  } else {
    title = `${colorName(w)} wins!`;
    sub = hud.resigned
      ? `${colorName(w === 'w' ? 'b' : 'w')} resigned.`
      : `Checkmate. Well played, Player ${w === 'w' ? 1 : 2}.`;
  }
  const Icon = w === null ? Handshake : hud.opponent !== 'local' && w !== hud.human ? Skull : Crown;
  return (
    <Panel>
      <Icon className="h-12 w-12 text-[#e8b84a]" aria-hidden="true" />
      <div>
        <h2 className="font-display text-3xl font-extrabold text-white" data-testid="chess-result">
          {title}
        </h2>
        <p className="mt-1 text-sm text-white/70">{sub}</p>
        <p className="mt-1 text-xs text-white/45">
          {hud.moves.length} {hud.moves.length === 1 ? 'move' : 'moves'} played.
        </p>
      </div>
      {hud.opponent === 'cpu' ? (
        <p className="flex items-center gap-1.5 text-lg font-extrabold text-[#ffd84d]">
          <Crown className="h-5 w-5" aria-hidden="true" />+{hud.earned} crowns
          <span className="text-xs font-bold text-white/50">({LEVEL_INFO[hud.level].label})</span>
        </p>
      ) : null}
      <div className="flex flex-wrap justify-center gap-3">
        {online ? (
          <Rematch votes={votes} onAgain={onAgain} />
        ) : (
          <Button onClick={() => game.start()} testId="chess-again" autoFocus>
            <RotateCcw className="h-5 w-5" aria-hidden="true" />
            Play again
          </Button>
        )}
        <Button
          tone="plain"
          onClick={() => {
            if (online) useRoom.getState().leave();
            game.setup();
          }}
        >
          <Settings2 className="h-5 w-5" aria-hidden="true" />
          {online ? 'Leave' : 'Setup'}
        </Button>
      </div>
    </Panel>
  );
}

export default function ChessScreen() {
  const goTo = useApp((s) => s.goTo);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const gameRef = useRef<ChessGame | null>(null);
  const [hud, setHud] = useState<ChessHud | null>(null);
  const [confirmResign, setConfirmResign] = useState(false);
  const [confirmLeave, setConfirmLeave] = useState(false);
  const playRef = useRef<OnlineChess | null>(null);
  const [votes, setVotes] = useState<Votes>({ mine: false, theirs: false });
  const friend = useFriend();

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const game = new ChessGame(canvas, setHud);
    gameRef.current = game;
    const room = useRoom.getState();
    const play = new OnlineChess(game, room.act, (mine, theirs) => setVotes({ mine, theirs }));
    playRef.current = play;
    if (headedForRoom('chess')) game.configure({ opponent: 'online' });
    else if (!onlineAvailable && game.usesOnline) game.configure({ opponent: 'cpu' });
    const detach = room.attach('chess', play);
    return () => {
      detach();
      game.dispose();
      gameRef.current = null;
    };
  }, []);

  const game = gameRef.current;
  const playing = hud?.phase === 'playing';
  // A question left open when the game ended must not come back in the next one.
  if (!playing && confirmLeave) setConfirmLeave(false);
  if (!playing && confirmResign) setConfirmResign(false);
  const back = () => {
    if (playing && hud.opponent === 'online') setConfirmLeave(true);
    else goTo('menu');
  };
  // The player you face sits at the top; in 2-player games that follows the board.
  const bottom: Color = hud
    ? hud.opponent === 'local'
      ? hud.save.rotate
        ? hud.turn
        : 'w'
      : hud.human
    : 'w';
  const top: Color = bottom === 'w' ? 'b' : 'w';

  return (
    <div
      className="relative h-full overflow-hidden bg-[radial-gradient(circle_at_50%_40%,#2a1846,#07040d_75%)]"
      data-testid="chess-screen"
    >
      <canvas
        ref={canvasRef}
        tabIndex={0}
        className="absolute inset-0 block h-full w-full touch-none outline-none"
        aria-label="3D chess board. Tap a piece and then a highlighted square to move."
      />

      {hud && playing ? (
        <div className="safe-area pointer-events-none absolute inset-0 z-10 flex flex-col justify-between p-2 sm:p-3">
          {/* Online, the chat button sits in the corner. */}
          <div className={`flex items-start gap-2 ${hud.opponent === 'online' ? 'pr-12' : ''}`}>
            <div className="pointer-events-auto">
              <IconButton icon={ArrowLeft} label="Back to games" onClick={back} />
            </div>
            <div className="flex min-w-0 flex-1 justify-center">
              <div className="w-full max-w-sm">
                <PlayerCard hud={hud} color={top} />
              </div>
            </div>
            <div className="pointer-events-auto flex gap-2">
              {hud.opponent === 'online' ? null : (
                <IconButton
                  icon={Undo2}
                  label="Undo move"
                  onClick={() => game?.undo()}
                  disabled={!hud.canUndo}
                  testId="chess-undo"
                />
              )}
              <IconButton
                icon={Flag}
                label="Resign"
                onClick={() => setConfirmResign(true)}
                testId="chess-resign"
              />
            </div>
          </div>
          <div className="flex flex-col items-center gap-2">
            <Presence />
            <div
              className="rounded-full border bg-black/60 px-4 py-1 text-sm font-extrabold text-white backdrop-blur"
              style={{ borderColor: hud.check ? '#ff5a5a' : 'rgba(232,184,74,0.45)' }}
              data-testid="chess-status"
              aria-live="polite"
            >
              {statusLine(hud, friend.name)}
            </div>
            <div className="pointer-events-auto max-w-full">
              <MoveList moves={hud.moves} />
            </div>
            <div className="w-full max-w-sm">
              <PlayerCard hud={hud} color={bottom} />
            </div>
          </div>
        </div>
      ) : null}

      {hud && hud.phase === 'setup' ? (
        <>
          <div className="safe-area absolute top-0 left-0 z-30 p-2 sm:p-3">
            <IconButton icon={ArrowLeft} label="Back to games" onClick={() => goTo('menu')} />
          </div>
          {game ? <Setup hud={hud} game={game} /> : null}
        </>
      ) : null}
      {hud && game && hud.promoting ? <Promotion hud={hud} game={game} /> : null}
      {hud && game && hud.phase === 'over' ? (
        <Result hud={hud} game={game} votes={votes} onAgain={() => playRef.current?.again()} />
      ) : null}
      {hud?.opponent === 'online' ? (
        <div className="safe-area pointer-events-none absolute top-0 right-0 z-30 p-2 sm:p-3">
          <Chat game="chess" className={ICON_BUTTON} />
        </div>
      ) : null}
      {confirmLeave && playing ? (
        <LeaveGame onLeave={() => goTo('menu')} onStay={() => setConfirmLeave(false)} />
      ) : null}
      {confirmResign && playing && game ? (
        <Panel>
          <Flag className="h-10 w-10 text-[#e8b84a]" aria-hidden="true" />
          <h2 className="font-display text-2xl font-extrabold text-white">Resign this game?</h2>
          <div className="flex gap-3">
            <Button
              onClick={() => {
                setConfirmResign(false);
                // Online, the resignation takes effect once the room has recorded it.
                if (hud?.opponent === 'online') playRef.current?.resign();
                else game.resign();
              }}
              testId="chess-resign-confirm"
            >
              Resign
            </Button>
            <Button tone="plain" onClick={() => setConfirmResign(false)} autoFocus>
              Keep playing
            </Button>
          </div>
        </Panel>
      ) : null}
    </div>
  );
}
