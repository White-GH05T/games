import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  ArrowLeft,
  Flame,
  Globe,
  Handshake,
  Leaf,
  Play,
  RotateCcw,
  Settings2,
  Skull,
  Swords,
  Trophy,
  User,
  Users,
  Zap,
  type LucideIcon,
} from 'lucide-react';
import { attachControls } from '../../arcade/pinball/controls';
import type { PinballMode } from '../../arcade/pinball/meta';
import { OnlinePinball } from '../../arcade/pinball/online';
import { PinballGame, type PinballHud } from '../../arcade/pinball/PinballGame';
import { BALLS, LEVEL_INFO, LEVELS, type Level } from '../../arcade/pinball/sim';
import { avatarOf, useProfile } from '../../online/profile';
import { headedForRoom, onlineAvailable, useRoom } from '../../online/roomStore';
import { useApp } from '../../state/appStore';
import { GameLogo } from '../components/GameLogo';
import { Chat } from '../online/Chat';
import { LeaveGame } from '../online/LeaveGame';
import { OnlineLobby } from '../online/OnlineLobby';
import { Presence, useFriend } from '../online/Presence';

const LIME = '#c8f43c';

const LEVEL_ICONS: Record<Level, LucideIcon> = {
  easy: Leaf,
  normal: Swords,
  difficult: Flame,
  hell: Skull,
};

const points = (n: number) => n.toLocaleString('en-US');

function Button({
  children,
  onClick,
  tone = 'lime',
  testId,
  disabled,
  autoFocus,
}: {
  children: ReactNode;
  onClick: () => void;
  tone?: 'lime' | 'plain';
  testId?: string;
  disabled?: boolean;
  autoFocus?: boolean;
}) {
  const tones = {
    lime: 'bg-gradient-to-b from-[#efffb0] to-[#9fce12] text-[#1a2404] shadow-[0_5px_0_#4c640a,0_0_26px_rgba(200,244,60,0.4)]',
    plain: 'bg-white/12 text-white shadow-[0_4px_0_rgba(0,0,0,0.35)]',
  };
  return (
    <button
      type="button"
      onClick={onClick}
      data-testid={testId}
      disabled={disabled}
      autoFocus={autoFocus}
      className={`inline-flex items-center justify-center gap-2 rounded-2xl px-6 py-3 text-lg font-extrabold tracking-wide uppercase transition-transform active:translate-y-1 disabled:opacity-40 ${tones[tone]}`}
    >
      {children}
    </button>
  );
}

const ICON_BUTTON =
  'grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-white/15 bg-black/55 text-white backdrop-blur transition-colors hover:bg-white/15 disabled:opacity-35';

function BackButton({ onClick }: { onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label="Back to games"
      title="Back to games"
      className={ICON_BUTTON}
    >
      <ArrowLeft className="h-5 w-5" aria-hidden="true" />
    </button>
  );
}

function Panel({ children }: { children: ReactNode }) {
  return (
    <div className="safe-area absolute inset-0 z-20 overflow-y-auto bg-[#04060f]/60 backdrop-blur-sm">
      <div className="grid min-h-full place-items-center p-3">
        <div className="flex w-full max-w-md flex-col items-center gap-4 rounded-3xl border border-[#c8f43c]/30 bg-gradient-to-b from-[#1b2a66]/95 to-[#080c22]/95 p-5 text-center shadow-[0_0_60px_rgba(80,120,255,0.25)] sm:p-6">
          {children}
        </div>
      </div>
    </div>
  );
}

function ModePicker({ value, onPick }: { value: PinballMode; onPick: (m: PinballMode) => void }) {
  const modes: { id: PinballMode; label: string; icon: LucideIcon }[] = [
    { id: 'solo', label: 'Solo', icon: User },
    { id: 'local', label: '2 Players', icon: Users },
  ];
  if (onlineAvailable) modes.push({ id: 'online', label: 'Online', icon: Globe });
  return (
    <div
      className="grid w-full gap-2"
      style={{ gridTemplateColumns: `repeat(${modes.length}, minmax(0, 1fr))` }}
      role="group"
      aria-label="How to play"
    >
      {modes.map((m) => {
        const on = m.id === value;
        return (
          <button
            key={m.id}
            type="button"
            aria-pressed={on}
            onClick={() => onPick(m.id)}
            className="flex items-center justify-center gap-1.5 rounded-xl border-2 px-1 py-2.5 text-sm font-extrabold whitespace-nowrap text-white transition-colors"
            style={{
              borderColor: on ? LIME : 'rgba(255,255,255,0.1)',
              background: on ? 'rgba(200,244,60,0.14)' : 'rgba(255,255,255,0.04)',
            }}
          >
            <m.icon
              className="h-4 w-4"
              style={{ color: on ? LIME : '#ffffffaa' }}
              aria-hidden="true"
            />
            {m.label}
          </button>
        );
      })}
    </div>
  );
}

function LevelPicker({ hud, onPick }: { hud: PinballHud; onPick: (l: Level) => void }) {
  const picked = hud.save.level;
  const info = LEVEL_INFO[picked];
  const best = hud.save.best[picked];
  return (
    <div className="w-full" data-testid="pinball-levels">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4" role="group" aria-label="Level">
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
              aria-label={`${m.label} level, points times ${m.prize}`}
              className="flex flex-col items-center gap-0.5 rounded-xl border-2 px-2 py-2 transition-colors"
              style={{
                borderColor: on ? m.color : 'rgba(255,255,255,0.1)',
                background: on ? `${m.color}24` : 'rgba(255,255,255,0.04)',
                boxShadow: on ? `0 0 18px ${m.color}55` : 'none',
              }}
            >
              <Icon className="h-5 w-5" style={{ color: m.color }} aria-hidden="true" />
              <span className="text-sm font-extrabold text-white">{m.label}</span>
              <span className="flex items-center gap-1 text-[11px] font-bold text-[#d9ff66]">
                <Zap className="h-3 w-3" aria-hidden="true" />
                {m.prize}x points
              </span>
            </button>
          );
        })}
      </div>
      <p className="mt-2 text-left text-xs text-white/65">
        <span className="font-bold" style={{ color: info.color }}>
          {info.label}:
        </span>{' '}
        {info.blurb}
      </p>
      {hud.save.mode === 'solo' && best > 0 ? (
        <p className="mt-2 flex items-center gap-1.5 text-sm font-bold text-[#d9ff66]">
          <Trophy className="h-4 w-4" aria-hidden="true" />
          Your best: <span data-testid="pinball-best">{points(best)}</span>
        </p>
      ) : null}
    </div>
  );
}

function Setup({ hud, game }: { hud: PinballHud; game: PinballGame }) {
  const { mode } = hud.save;
  const phase = useRoom((r) => r.phase);
  return (
    <Panel>
      <GameLogo id="pinball" className="h-16 w-16 drop-shadow-[0_0_20px_rgba(200,244,60,0.4)]" />
      <h1 className="text-3xl font-extrabold tracking-wide text-white">Thunder Pinball</h1>
      <ModePicker
        value={mode}
        onPick={(next) => {
          if (phase !== 'idle') useRoom.getState().leave();
          game.configure({ mode: next });
        }}
      />
      {mode === 'online' ? (
        <>
          <p className="text-left text-xs text-white/65">
            Both of you play {BALLS} balls at the same time and see each other’s table live. The
            higher score wins.
          </p>
          <OnlineLobby game="pinball" title="Thunder Pinball" accent={LIME} />
        </>
      ) : (
        <>
          <LevelPicker hud={hud} onPick={(level) => game.configure({ level })} />
          {mode === 'local' ? (
            <p className="w-full text-left text-xs text-white/65">
              Take turns on this device: when a ball is lost, it’s the other player’s go. The higher
              score after {BALLS} balls each wins.
            </p>
          ) : null}
          <Button onClick={() => game.start()} testId="pinball-start" autoFocus>
            <Play className="h-5 w-5" aria-hidden="true" />
            Play
          </Button>
        </>
      )}
      <p className="text-[11px] text-white/50">
        Hold anywhere to pull the plunger and let go to launch. Then the left side works the left
        flipper and the right side the right one. Keys: ← → and Space.
      </p>
    </Panel>
  );
}

/** The balls a player still has, the one in play included. */
function BallsLeft({ ball }: { ball: number }) {
  const left = Math.max(0, BALLS + 1 - ball);
  return (
    <span className="flex gap-1" role="img" aria-label={`${left} of ${BALLS} balls left`}>
      {Array.from({ length: BALLS }, (_, i) => (
        <span
          key={i}
          className="h-2.5 w-2.5 rounded-full"
          style={{
            background:
              i < left
                ? 'radial-gradient(circle at 35% 30%, #ffffff, #9fb0d8 55%, #4a5a8c)'
                : 'rgba(255,255,255,0.12)',
          }}
        />
      ))}
    </span>
  );
}

function ScoreCard({
  name,
  avatar,
  score,
  ball,
  active,
  testId,
  children,
}: {
  name: string;
  avatar?: string;
  score: number;
  ball: number;
  active: boolean;
  testId: string;
  children?: ReactNode;
}) {
  return (
    <div
      className="flex min-w-0 flex-1 items-center gap-2 rounded-xl border bg-black/55 px-2.5 py-1.5 landscape:w-full landscape:flex-none"
      style={{ borderColor: active ? LIME : 'rgba(255,255,255,0.12)' }}
    >
      {children}
      <div className="min-w-0 flex-1 text-left">
        <div className="flex items-center gap-1.5 text-xs font-bold text-white/75">
          {avatar ? <span aria-hidden="true">{avatar}</span> : null}
          <span className="truncate">{name}</span>
        </div>
        <div
          className="truncate text-lg leading-tight font-extrabold text-white tabular-nums sm:text-2xl"
          data-testid={testId}
        >
          {points(score)}
        </div>
        <BallsLeft ball={ball} />
      </div>
    </div>
  );
}

/** What the friend sees on their screen: small beside the scores, or large to watch the end. */
function FriendTable({ game, large }: { game: PinballGame; large?: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    game.showMap(ref.current);
    return () => game.showMap(null);
  }, [game]);
  return (
    <canvas
      ref={ref}
      width={large ? 400 : 160}
      height={large ? 800 : 320}
      className={
        large
          ? 'max-h-full min-h-0 rounded-3xl shadow-[0_0_60px_rgba(0,0,0,0.8)]'
          : 'h-16 w-8 shrink-0 rounded-md landscape:h-40 landscape:w-20 lg:landscape:h-72 lg:landscape:w-36'
      }
      role="img"
      aria-label="Your friend's table, live"
      data-testid="pinball-friend-table"
    />
  );
}

function Scores({ hud, game }: { hud: PinballHud; game: PinballGame }) {
  const profile = useProfile((s) => s.profile);
  const friend = useFriend();
  const { mode, scores, balls, turn } = hud;
  if (mode === 'solo')
    return (
      <ScoreCard
        name={LEVEL_INFO[hud.level].label}
        score={scores[0]}
        ball={balls[0]}
        active
        testId="pinball-score"
      />
    );
  if (mode === 'local')
    return (
      <>
        {([0, 1] as const).map((i) => (
          <ScoreCard
            key={i}
            name={`Player ${i + 1}`}
            score={scores[i]}
            ball={balls[i]}
            active={turn === i}
            testId={i === 0 ? 'pinball-score' : 'pinball-score-2'}
          />
        ))}
      </>
    );
  return (
    <>
      <ScoreCard
        name="You"
        avatar={avatarOf(profile)}
        score={scores[0]}
        ball={balls[0]}
        active={scores[0] >= scores[1]}
        testId="pinball-score"
      />
      <ScoreCard
        name={friend.name}
        avatar={friend.avatar}
        score={scores[1]}
        ball={balls[1]}
        active={scores[1] > scores[0]}
        testId="pinball-score-2"
      >
        {balls[0] > BALLS ? null : <FriendTable game={game} />}
      </ScoreCard>
    </>
  );
}

interface Votes {
  mine: boolean;
  theirs: boolean;
}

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
              : 'Want another go?'}
      </p>
      {playing ? (
        <Button onClick={onAgain} testId="pinball-again" disabled={votes.mine} autoFocus>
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
  hud: PinballHud;
  game: PinballGame;
  votes: Votes;
  onAgain: () => void;
}) {
  const friend = useFriend();
  const { mode, scores } = hud;
  const online = mode === 'online';
  const names = online ? ['You', friend.name] : ['Player 1', 'Player 2'];
  const lead = Math.sign(scores[0] - scores[1]);
  let title = hud.record ? 'New best score!' : 'Game over';
  if (mode !== 'solo')
    title =
      lead === 0
        ? 'It’s a tie'
        : online
          ? lead > 0
            ? 'You win!'
            : 'You lose'
          : `${names[lead > 0 ? 0 : 1]} wins!`;
  const Icon =
    mode === 'solo'
      ? hud.record
        ? Trophy
        : Zap
      : lead === 0
        ? Handshake
        : lead < 0 && online
          ? Skull
          : Trophy;
  return (
    <Panel>
      <Icon className="h-12 w-12 text-[#c8f43c]" aria-hidden="true" />
      <h2 className="text-3xl font-extrabold text-white" data-testid="pinball-result">
        {title}
      </h2>
      {mode === 'solo' ? (
        <div>
          <p className="text-4xl font-extrabold text-[#e9ff9a] tabular-nums">{points(scores[0])}</p>
          <p className="mt-1 text-sm text-white/65">
            {LEVEL_INFO[hud.level].label}
            {hud.record ? '' : ` · best ${points(hud.save.best[hud.level])}`}
          </p>
        </div>
      ) : (
        <div className="grid w-full grid-cols-2 gap-2">
          {names.map((name, i) => (
            <div key={i} className="min-w-0 rounded-xl bg-white/5 px-3 py-2">
              <p className="truncate text-xs font-bold text-white/70">{name}</p>
              <p className="truncate text-xl font-extrabold text-white tabular-nums">
                {points(scores[i]!)}
              </p>
            </div>
          ))}
        </div>
      )}
      <div className="flex flex-wrap justify-center gap-3">
        {online ? (
          <Rematch votes={votes} onAgain={onAgain} />
        ) : (
          <Button onClick={() => game.start()} testId="pinball-again" autoFocus>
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

export default function PinballScreen() {
  const goTo = useApp((s) => s.goTo);
  const stageRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [game, setGame] = useState<PinballGame | null>(null);
  const [hud, setHud] = useState<PinballHud | null>(null);
  const [confirmLeave, setConfirmLeave] = useState(false);
  const playRef = useRef<OnlinePinball | null>(null);
  const [votes, setVotes] = useState<Votes>({ mine: false, theirs: false });
  const friend = useFriend();

  useEffect(() => {
    const canvas = canvasRef.current;
    const stage = stageRef.current;
    if (!canvas || !stage) return;
    const made = new PinballGame(canvas, setHud);
    setGame(made);
    const room = useRoom.getState();
    const play = new OnlinePinball(made, room.act, room.live, (mine, theirs) =>
      setVotes({ mine, theirs }),
    );
    playRef.current = play;
    if (headedForRoom('pinball')) made.configure({ mode: 'online' });
    else if (!onlineAvailable && made.usesOnline) made.configure({ mode: 'solo' });
    const letGo = attachControls(stage, made);
    const detach = room.attach('pinball', play);
    return () => {
      detach();
      letGo();
      made.dispose();
      setGame(null);
    };
  }, []);

  const playing = hud?.phase === 'playing';
  const online = hud?.mode === 'online';
  // A question left open when the game ended must not come back in the next one.
  if (!playing && confirmLeave) setConfirmLeave(false);
  const back = () => {
    if (playing && online) setConfirmLeave(true);
    else goTo('menu');
  };
  const finished = playing && online && hud.balls[0] > BALLS;
  const message = finished
    ? `All your balls are played. Now watch ${friend.name}…`
    : (hud?.message ?? '');

  return (
    <div
      className="relative h-full overflow-hidden font-brand bg-[#03040a]"
      data-testid="pinball-screen"
    >
      <div className="safe-area flex h-full flex-col">
        {/* Portrait: a bar above the table. Landscape: down the left side, beside it. */}
        <div
          className={`z-10 flex min-h-16 shrink-0 items-stretch gap-2 px-2 pt-2 landscape:pointer-events-none landscape:absolute landscape:top-0 landscape:left-0 landscape:min-h-0 landscape:w-[27%] landscape:max-w-xs landscape:flex-col landscape:p-3 ${online ? 'pr-14 landscape:pr-3' : ''}`}
        >
          <div className="pointer-events-auto">
            <BackButton onClick={back} />
          </div>
          {hud && game && hud.phase !== 'setup' ? <Scores hud={hud} game={game} /> : null}
        </div>
        {/* Always the same height, so the table never moves when the words change. */}
        <div className="pointer-events-none z-10 grid h-11 shrink-0 place-items-center px-3 text-center landscape:absolute landscape:right-0 landscape:bottom-0 landscape:h-auto landscape:w-[27%] landscape:p-3">
          <p
            key={hud?.messageId}
            className={`line-clamp-2 text-sm leading-tight font-bold landscape:line-clamp-none ${
              hud?.big && !finished ? 'pinball-big text-[#e9ff9a]' : 'text-white/80'
            }`}
            role="status"
            data-testid="pinball-message"
          >
            {playing ? message : ''}
          </p>
        </div>
        <div ref={stageRef} className="relative min-h-0 flex-1 touch-none select-none">
          <canvas
            ref={canvasRef}
            className="absolute inset-0 block h-full w-full"
            aria-label="Pinball table. Left and right arrow keys work the flippers, hold and let go of Space to launch."
            data-waiting={playing && hud.waiting}
          />
          {finished && game ? (
            <div className="absolute inset-0 grid grid-rows-[minmax(0,1fr)] place-items-center bg-[#03040a]/75 p-3">
              <FriendTable game={game} large />
            </div>
          ) : null}
          <div className="pointer-events-none absolute inset-x-0 top-2 grid place-items-center">
            <Presence />
          </div>
        </div>
      </div>

      {hud && game && hud.phase === 'setup' ? (
        <>
          <Setup hud={hud} game={game} />
          <div className="safe-area absolute top-0 left-0 z-30">
            <div className="p-2 landscape:p-3">
              <BackButton onClick={back} />
            </div>
          </div>
        </>
      ) : null}
      {hud && game && hud.phase === 'over' ? (
        <Result hud={hud} game={game} votes={votes} onAgain={() => playRef.current?.again()} />
      ) : null}
      {online ? (
        <div className="safe-area pointer-events-none absolute top-0 right-0 z-30">
          <div className="p-2 landscape:p-3">
            <Chat game="pinball" className={ICON_BUTTON} />
          </div>
        </div>
      ) : null}
      {confirmLeave && playing ? (
        <LeaveGame onLeave={() => goTo('menu')} onStay={() => setConfirmLeave(false)} />
      ) : null}
    </div>
  );
}
