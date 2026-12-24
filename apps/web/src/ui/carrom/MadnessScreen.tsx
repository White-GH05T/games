import { useEffect, useRef, useState, type CSSProperties } from 'react';
import {
  ArrowLeft,
  Cpu,
  Crown,
  FastForward,
  Heart,
  LoaderCircle,
  RotateCcw,
  Settings2,
  Trophy,
  WifiOff,
} from 'lucide-react';
import { colorOf, TASK_COLORS } from '../../arcade/carrom/madness/art';
import { MadnessGame, type MadHud } from '../../arcade/carrom/madness/MadnessGame';
import { leaderOf, OnlineMadness, type MadRoom } from '../../arcade/carrom/madness/online';
import {
  MAD_LEVEL_INFO,
  POWERS,
  RARITY_INFO,
  TASKS,
  type PowerId,
} from '../../arcade/carrom/madness/powers';
import {
  defaultName,
  FIRST_COLORS,
  loadMadSave,
  tidyName,
  writeMadSave,
  type MadSave,
} from '../../arcade/carrom/madness/setup';
import { MAX_PLAYERS } from '../../arcade/carrom/madness/board';
import { Madness } from '../../arcade/carrom/madness/sim';
import { useProfile } from '../../online/profile';
import { headedForRoom, onlineAvailable, useRoom } from '../../online/roomStore';
import { useApp } from '../../state/appStore';
import { Chat } from '../online/Chat';
import { LeaveGame } from '../online/LeaveGame';
import { OnlineLobby } from '../online/OnlineLobby';
import { Presence } from '../online/Presence';
import { Coin, POWER_ICONS, TaskIcon } from './looks';
import { MadnessLobby } from './MadnessLobby';
import { MAD_BUTTON, MAD_GOLD, MAD_PLAIN, MadnessSetup, type MadPlace } from './MadnessSetup';
import type { CarromPlay } from './ModeToggle';

const ROUND_BUTTON =
  'grid h-9 w-9 shrink-0 place-items-center rounded-full border border-white/12 bg-white/10 text-white transition-colors hover:bg-white/20 sm:h-10 sm:w-10';

const newSeed = () => 1 + Math.floor(Math.random() * 2147483645);

/** The game the setup describes. */
function deal(save: MadSave) {
  return new Madness(save.seats.slice(0, save.count), save.level, newSeed());
}

/** Somebody who can't play for themselves right now, or the player at this device. */
type Mark = 'you' | 'lost' | 'gone' | null;

function PlayerChip({ hud, seat, mark }: { hud: MadHud; seat: number; mark: Mark }) {
  const p = hud.players[seat]!;
  const active = hud.turn === seat && hud.phase !== 'over';
  const { accent } = colorOf(p.color);
  return (
    <li
      className="flex min-w-0 items-center gap-1 rounded-lg border bg-black/35 px-1.5 py-1 sm:gap-2 sm:rounded-xl sm:px-2.5"
      style={{
        borderColor: active ? accent : 'rgba(255,255,255,0.08)',
        boxShadow: active ? `0 0 14px ${accent}66` : 'none',
      }}
      aria-current={active}
      data-testid={`madness-player-${seat}`}
    >
      <Coin color={p.color} className="h-4 w-4 sm:h-5 sm:w-5" />
      <span className="min-w-0 flex-1 truncate text-left text-[11px] font-bold text-white sm:text-sm">
        {mark === 'you' ? 'You' : p.name}
      </span>
      {mark === 'lost' ? (
        <WifiOff className="h-3.5 w-3.5 shrink-0 text-[#ffd9a0]" aria-label="Lost connection" />
      ) : mark === 'gone' ? (
        <Cpu className="h-3.5 w-3.5 shrink-0 text-white/60" aria-label="Now a computer" />
      ) : null}
      {p.lives > 0 ? (
        <span
          className="flex shrink-0 items-center text-[11px] font-bold text-[#ff7b8c]"
          aria-label={`${p.lives} extra ${p.lives === 1 ? 'life' : 'lives'}`}
        >
          <Heart className="h-3 w-3" fill="currentColor" aria-hidden="true" />
          {p.lives > 1 ? p.lives : ''}
        </span>
      ) : null}
      <span
        className="shrink-0 text-sm font-extrabold text-white tabular-nums sm:text-base"
        aria-label={`${p.left} coins left`}
      >
        {p.left}
      </span>
    </li>
  );
}

function PowerBadge({ power, className }: { power: PowerId; className: string }) {
  const Icon = POWER_ICONS[power];
  const { color } = RARITY_INFO[POWERS[power].rarity];
  return (
    <span
      className={`grid shrink-0 place-items-center rounded-xl ${className}`}
      style={{ background: `${color}22`, color, boxShadow: `inset 0 0 0 1.5px ${color}77` }}
    >
      <Icon className="h-[58%] w-[58%]" aria-hidden="true" />
    </span>
  );
}

/** Three cards; the player keeps one. */
function PowerCards({ offer, onPick }: { offer: PowerId[]; onPick: (i: number) => void }) {
  return (
    <div className="absolute inset-0 z-10 overflow-y-auto bg-[#080612]/60 backdrop-blur-[2px]">
      <div className="grid min-h-full place-items-center p-2">
        <div className="w-full max-w-2xl" data-testid="madness-powers">
          <h2 className="mb-2 text-center text-xl font-extrabold text-white drop-shadow sm:text-2xl">
            Pick a power
          </h2>
          <div className="grid gap-2 sm:grid-cols-3 sm:gap-3">
            {offer.map((id, i) => {
              const power = POWERS[id];
              const rarity = RARITY_INFO[power.rarity];
              return (
                <button
                  key={id}
                  type="button"
                  autoFocus={i === 0}
                  onClick={() => onPick(i)}
                  className="mad-card flex items-center gap-3 rounded-2xl border-2 bg-gradient-to-b from-[#2a2146] to-[#141026] p-2.5 text-left shadow-xl transition-transform hover:-translate-y-0.5 sm:flex-col sm:p-4 sm:text-center"
                  style={{ borderColor: rarity.color, animationDelay: `${i * 70}ms` }}
                >
                  <PowerBadge power={id} className="h-12 w-12 sm:h-16 sm:w-16" />
                  <span className="min-w-0">
                    <span className="block text-base leading-tight font-extrabold text-white">
                      {power.name}
                    </span>
                    <span
                      className="block text-[11px] font-extrabold tracking-wide uppercase"
                      style={{ color: rarity.color }}
                    >
                      {rarity.label}
                    </span>
                    <span className="mt-0.5 block text-xs leading-snug text-white/75">
                      {power.text}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}

/** Tells everyone which power has just been played. */
function News({ news }: { news: NonNullable<MadHud['news']> }) {
  const power = POWERS[news.power];
  return (
    <div className="pointer-events-none absolute inset-x-0 top-1 z-10 flex justify-center px-2">
      <div
        key={news.id}
        className="mad-news flex max-w-md items-center gap-3 rounded-2xl border bg-[#171128]/95 px-3 py-2 shadow-2xl"
        style={{ borderColor: RARITY_INFO[power.rarity].color }}
        data-testid="madness-news"
      >
        <PowerBadge power={news.power} className="h-10 w-10" />
        <div className="min-w-0 text-left">
          <p className="text-sm leading-tight font-extrabold text-white">
            {power.name}
            <span className="font-bold text-white/60">
              {' · '}
              {news.by ? `from ${news.by}` : 'surprise!'}
              {news.on && news.on !== news.by ? ` to ${news.on}` : ''}
            </span>
          </p>
          <p className="text-xs leading-snug text-white/75">{power.text}</p>
        </div>
      </div>
    </div>
  );
}

function Result({
  hud,
  prize,
  onAgain,
  onSetup,
  onBack,
  me = -1,
  waiting = null,
  alone = false,
  setupLabel = 'Players',
}: {
  hud: MadHud;
  prize: number;
  onAgain: () => void;
  onSetup: () => void;
  onBack: () => void;
  /** Online: the player at this device. */
  me?: number;
  /** Online: what has to happen before there can be another game. */
  waiting?: string | null;
  alone?: boolean;
  setupLabel?: string;
}) {
  const winner = hud.players[hud.winner!]!;
  const { accent } = colorOf(winner.color);
  const table = hud.players.map((p, i) => ({ ...p, i })).sort((a, b) => a.left - b.left);
  return (
    <div className="absolute inset-0 z-10 overflow-y-auto bg-[#080612]/65 backdrop-blur-[3px]">
      <div className="grid min-h-full place-items-center p-3">
        <div
          className="flex w-full max-w-sm flex-col items-center gap-3 rounded-3xl border-2 bg-gradient-to-b from-[#2a2146] to-[#110d20] p-5 text-center shadow-2xl"
          style={{ borderColor: accent }}
          data-testid="madness-result"
        >
          <Crown className="h-10 w-10" style={{ color: accent }} aria-hidden="true" />
          <h2 className="text-3xl leading-tight font-extrabold text-white">
            {hud.winner === me ? 'You win!' : `${winner.name} wins!`}
          </h2>
          {prize > 0 ? (
            <p className="flex items-center gap-1.5 text-lg font-extrabold text-[#ffd84d]">
              <Trophy className="h-5 w-5" aria-hidden="true" />+{prize}
            </p>
          ) : null}
          <ol className="grid w-full grid-cols-2 gap-1.5 text-sm">
            {table.map((p) => (
              <li
                key={p.i}
                className="flex min-w-0 items-center gap-2 rounded-lg bg-white/6 px-2 py-1"
              >
                <Coin color={p.color} className="h-4 w-4" />
                <span className="min-w-0 flex-1 truncate text-left font-bold text-white">
                  {p.name}
                </span>
                <span className="text-white/70 tabular-nums">{p.left}</span>
              </li>
            ))}
          </ol>
          {waiting ? (
            <p className="flex items-center gap-2 py-2 text-sm font-bold text-white" role="status">
              {alone ? null : <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" />}
              {waiting}
            </p>
          ) : (
            <button type="button" onClick={onAgain} className={`${MAD_BUTTON} ${MAD_GOLD} w-full`}>
              <RotateCcw className="h-5 w-5" aria-hidden="true" />
              Play again
            </button>
          )}
          <div className="grid w-full grid-cols-2 gap-2">
            <button
              type="button"
              onClick={onSetup}
              className={`${MAD_BUTTON} ${MAD_PLAIN} px-2 text-sm`}
            >
              {setupLabel}
            </button>
            <button
              type="button"
              onClick={onBack}
              className={`${MAD_BUTTON} ${MAD_PLAIN} px-2 text-sm`}
            >
              All games
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

const chip =
  'flex h-7 shrink-0 items-center gap-1.5 rounded-full border px-2 text-[11px] font-bold whitespace-nowrap text-white';

/** What is going on at the table: open tasks and powers at work. Tap one to read what it does. */
function Chips({ hud, onNote }: { hud: MadHud; onNote: (text: string) => void }) {
  return (
    <div className="mad-chips flex h-8 w-full items-center gap-1.5 overflow-x-auto">
      {hud.tasks.map((t, i) => (
        <button
          key={`t${i}`}
          type="button"
          onClick={() => onNote(`${TASKS[t.kind].name}: ${TASKS[t.kind].text}`)}
          className={chip}
          style={{ borderColor: `${TASK_COLORS[t.kind]}88`, background: 'rgba(0,0,0,0.35)' }}
        >
          <span style={{ color: TASK_COLORS[t.kind] }}>
            <TaskIcon kind={t.kind} className="h-3.5 w-3.5" />
          </span>
          <Coin color={t.color} className="h-3.5 w-3.5" />
          {TASKS[t.kind].name}
        </button>
      ))}
      {hud.effects.map((e, i) => {
        const Icon = POWER_ICONS[e.power];
        const { color } = RARITY_INFO[POWERS[e.power].rarity];
        const unit = e.shots ? 'shot' : 'turn';
        return (
          <button
            key={`e${i}`}
            type="button"
            onClick={() =>
              onNote(
                `${POWERS[e.power].name}: ${POWERS[e.power].text} ${e.left} ${unit}${e.left === 1 ? '' : 's'} left.`,
              )
            }
            className={chip}
            style={{ borderColor: `${color}88`, background: `${color}22` }}
          >
            <Icon className="h-3.5 w-3.5" style={{ color }} aria-hidden="true" />
            {POWERS[e.power].name}
            <span className="text-white/60 tabular-nums">{e.left}</span>
          </button>
        );
      })}
    </div>
  );
}

/** Madness Carrom: two to eight players on a board with a side for each of them. */
export function MadnessScreen({ onMode }: { onMode: (mode: CarromPlay) => void }) {
  const goTo = useApp((s) => s.goTo);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const gameRef = useRef<MadnessGame | null>(null);
  const [hud, setHud] = useState<MadHud | null>(null);
  const [setup, setSetup] = useState(true);
  const [prize, setPrize] = useState(0);
  const [note, setNote] = useState<{ text: string; at: number } | null>(null);
  const [place, setPlace] = useState<MadPlace>(() =>
    onlineAvailable && headedForRoom('madness') ? 'online' : 'here',
  );
  const playRef = useRef<OnlineMadness | null>(null);
  const [room, setRoom] = useState<MadRoom>({
    game: 0,
    running: false,
    mine: -1,
    seats: [],
    colors: FIRST_COLORS,
  });
  const [computers, setComputers] = useState(0);
  const [confirmLeave, setConfirmLeave] = useState(false);
  const { phase, role, players, here, seat } = useRoom();
  const [save, setSave] = useState<MadSave>(() => {
    const saved = loadMadSave();
    // The first seat takes the name this device plays under online.
    const name = useProfile.getState().profile?.name;
    const [first] = saved.seats;
    if (name && first && !first.computer && first.name === defaultName(0, false))
      saved.seats[0] = { ...first, name: tidyName(name) };
    return saved;
  });

  // The latest save, for callbacks from the game.
  const saveRef = useRef(save);
  const change = (next: Partial<MadSave>) => {
    saveRef.current = { ...saveRef.current, ...next };
    writeMadSave(saveRef.current);
    setSave(saveRef.current);
  };
  const changeRef = useRef(change);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const game = new MadnessGame(
      canvas,
      setHud,
      (state, winner) => {
        const { game: played, trophies } = saveRef.current;
        // Beating computers pays; beating friends is its own reward.
        const bots = played?.players.filter((p) => p.computer).length ?? 0;
        const won =
          played && winner && !winner.computer ? bots * MAD_LEVEL_INFO[played.level].prize : 0;
        if (winner) setPrize(won);
        changeRef.current({ game: state, trophies: trophies + won });
      },
      deal(saveRef.current),
    );
    gameRef.current = game;
    const rooms = useRoom.getState();
    let dealt = 0;
    const play = new OnlineMadness(game, rooms.act, rooms.live, (next) => {
      setRoom(next);
      if (next.game === dealt) return;
      dealt = next.game;
      setPrize(0);
      setPlace('online');
      setSetup(false);
      setNote(null);
    });
    playRef.current = play;
    game.onWin = (winner) => {
      const { level: on, seats, mine } = play.table;
      if (winner !== mine) return;
      const won = seats.filter((s) => s < 0).length * MAD_LEVEL_INFO[on].prize;
      setPrize(won);
      changeRef.current({ trophies: saveRef.current.trophies + won });
    };
    const detach = rooms.attach('madness', play);
    return () => {
      detach();
      game.dispose();
      gameRef.current = null;
    };
  }, []);

  useEffect(() => gameRef.current?.setFast(save.fast), [save.fast]);

  const { level } = save;
  const online = place === 'online' && room.running;
  const together = phase === 'playing';
  const leader = leaderOf(players, here);
  const taken = players.flatMap((p, i) => (p ? [i] : []));
  const free = players.flatMap((p, i) => (p ? [] : [i]));
  const bots = Math.min(Math.max(computers, 2 - taken.length), MAX_PLAYERS - taken.length);
  // The panel is open, and online also whenever no game is on the table.
  const settingUp = place === 'online' ? !room.running : setup;

  // While the table is being set up, the board behind shows how it will look.
  const colors = (
    place === 'online' && together
      ? [...taken, ...free.slice(0, bots)].map((i) => room.colors[i]!)
      : save.seats.slice(0, save.count).map((s) => s.color)
  ).join();
  useEffect(() => {
    if (!settingUp) return;
    const seats = colors.split(',').map((c) => ({ name: '', color: Number(c), computer: true }));
    gameRef.current?.play(new Madness(seats, 'easy', newSeed()), true);
  }, [settingUp, colors]);

  const start = (resume: boolean) => {
    const { game } = save;
    setPrize(0);
    setNote(null);
    setSetup(false);
    gameRef.current?.play(
      resume && game ? new Madness(game.players, game.level, game.seed, game) : deal(save),
    );
    canvasRef.current?.focus();
  };

  const back = () => {
    if (online && hud?.phase !== 'over') setConfirmLeave(true);
    else goTo('menu');
  };
  /** Leaves the room, if there is one, to play in another way. */
  const quit = () => {
    if (phase !== 'idle') useRoom.getState().leave();
    playRef.current?.close();
  };
  // A question left open when the game ended must not come back in the next one.
  if (confirmLeave && (!online || hud?.phase === 'over')) setConfirmLeave(false);
  const markOf = (player: number): Mark => {
    if (!online) return null;
    if (player === room.mine) return 'you';
    const at = room.seats[player] ?? -1;
    return at < 0 ? null : !players[at] ? 'gone' : here[at] ? null : 'lost';
  };

  const n = hud?.players.length ?? save.count;
  const now = hud?.players[hud.turn];
  const fresh = note && note.at === hud?.messageId ? note.text : null;
  const hint =
    !hud || !now
      ? ''
      : hud.phase === 'corner' && hud.mine
        ? 'Tap a corner of the board to cover it.'
        : hud.phase === 'choose' && hud.mine
          ? 'Pick one of the three powers.'
          : hud.blocked && hud.canShoot
            ? 'Something is in the way: slide the striker clear of it.'
            : online && room.mine < 0
              ? 'You are watching. You can play in the next game.'
              : now.computer
                ? `${now.name} is playing.`
                : online && hud.turn !== room.mine
                  ? `${now.name} is playing. You can see where they aim.`
                  : `${online ? 'Your turn' : now.name}: slide the striker, pull back to aim and let go. Pocket the ${colorOf(now.color).name.toLowerCase()} coins.`;

  return (
    <div className="mad-bg safe-area carrom-layout relative" data-testid="madness-screen">
      <header
        style={{ gridArea: 'header' }}
        className="flex h-14 items-center gap-2 px-2 pt-1 sm:gap-3 sm:px-4"
      >
        <button
          type="button"
          onClick={back}
          aria-label="Back to games"
          title="Back to games"
          className={ROUND_BUTTON}
        >
          <ArrowLeft className="h-5 w-5" aria-hidden="true" />
        </button>
        <p
          className="line-clamp-2 flex-1 text-center text-xs leading-snug font-medium text-white/90 sm:text-sm"
          aria-live="polite"
          data-testid="madness-message"
        >
          {settingUp ? null : (
            <span key={hud?.messageId} className="animate-[fadein_300ms_ease-out]">
              {hud?.message}
            </span>
          )}
        </p>
        {online ? (
          together && !settingUp ? (
            <Chat game="madness" className={ROUND_BUTTON} />
          ) : (
            <span className={`${ROUND_BUTTON} invisible`} />
          )
        ) : (
          <button
            type="button"
            onClick={() => setSetup(true)}
            aria-label="Players and new game"
            title="Players and new game"
            className={ROUND_BUTTON}
          >
            <Settings2 className="h-5 w-5" aria-hidden="true" />
          </button>
        )}
      </header>

      <ul
        style={{ gridArea: 'msg', '--cols': Math.min(n, 4), '--wide': n } as CSSProperties}
        className="mad-players grid gap-1 px-2 pb-1 sm:gap-1.5 sm:px-4"
      >
        {hud && !settingUp
          ? hud.players.map((_, i) => <PlayerChip key={i} hud={hud} seat={i} mark={markOf(i)} />)
          : null}
      </ul>

      <div style={{ gridArea: 'board' }} className="relative min-h-0 min-w-0 p-1">
        <canvas
          ref={canvasRef}
          tabIndex={0}
          className="block h-full w-full touch-none outline-none"
          aria-label="Carrom board. Drag along your line to place the striker, pull back anywhere to aim and release to shoot. Arrow keys move the striker."
          data-testid="madness-canvas"
        />
        {hud?.news && !settingUp ? <News news={hud.news} /> : null}
        {hud && hud.offer.length > 0 && !settingUp ? (
          <PowerCards
            offer={hud.offer}
            onPick={(i) => {
              gameRef.current?.choose(i);
              canvasRef.current?.focus();
            }}
          />
        ) : null}
        {hud?.phase === 'over' && !settingUp ? (
          online ? (
            <Result
              hud={hud}
              prize={prize}
              me={room.mine}
              alone={!together}
              waiting={
                !together
                  ? 'Everyone else has left.'
                  : leader === seat
                    ? null
                    : `Waiting for ${players[leader]?.name ?? 'your friend'} to start another…`
              }
              setupLabel="Lobby"
              onAgain={() => playRef.current?.start(level, bots)}
              onSetup={() => playRef.current?.close()}
              onBack={() => goTo('menu')}
            />
          ) : (
            <Result
              hud={hud}
              prize={prize}
              onAgain={() => start(false)}
              onSetup={() => setSetup(true)}
              onBack={() => goTo('menu')}
            />
          )
        ) : null}
        {online ? (
          <div className="pointer-events-none absolute inset-x-0 bottom-1 flex justify-center px-2">
            <Presence />
          </div>
        ) : null}
      </div>

      <div style={{ gridArea: 'ctrl' }} className="flex justify-center px-3 pb-2">
        <div className="flex w-full max-w-xl flex-col items-center gap-1">
          <div className="flex w-full items-center gap-2">
            {hud && !settingUp ? (
              <Chips hud={hud} onNote={(text) => setNote({ text, at: hud.messageId })} />
            ) : (
              <div className="h-8 flex-1" />
            )}
            {place === 'online' ? null : (
              <button
                type="button"
                aria-pressed={save.fast}
                onClick={() => change({ fast: !save.fast })}
                aria-label="Fast computer turns"
                title="Fast computer turns"
                className={`grid h-8 w-9 shrink-0 place-items-center rounded-full border border-white/12 ${
                  save.fast ? 'bg-[#ffd84d] text-[#3a2000]' : 'bg-white/10 text-white'
                }`}
              >
                <FastForward className="h-4 w-4" aria-hidden="true" />
              </button>
            )}
          </div>
          <input
            type="range"
            min={-(hud?.half ?? 100)}
            max={hud?.half ?? 100}
            step={1}
            value={hud?.place ?? 0}
            disabled={!hud?.canShoot}
            onChange={(e) => gameRef.current?.slideTo(Number(e.target.value))}
            className="striker-rail mad-rail w-full"
            aria-label="Striker position"
          />
          <p className="line-clamp-2 h-8 text-center text-[11px] leading-4 text-white/65">
            {settingUp ? '' : (fresh ?? hint)}
          </p>
        </div>
      </div>

      {settingUp ? (
        <>
          <MadnessSetup
            save={save}
            onChange={change}
            onStart={() => start(false)}
            onResume={save.game ? () => start(true) : null}
            onMode={(mode) => {
              quit();
              onMode(mode);
            }}
            place={place}
            onPlace={(next) => {
              quit();
              setSetup(true);
              setPlace(next);
            }}
            lobby={
              together ? (
                <MadnessLobby
                  room={room}
                  leader={leader}
                  computers={bots}
                  onComputers={setComputers}
                  level={level}
                  onLevel={(next) => change({ level: next })}
                  onPaint={(color) => playRef.current?.paint(color)}
                  onStart={() => playRef.current?.start(level, bots)}
                />
              ) : (
                <OnlineLobby game="madness" title="Carrom Madness" accent="#ffd84d" />
              )
            }
          />
          <button
            type="button"
            onClick={() => goTo('menu')}
            aria-label="Back to games"
            title="Back to games"
            className={`${ROUND_BUTTON} absolute top-2 left-2 z-30 bg-[#231a3d] sm:top-3 sm:left-4`}
          >
            <ArrowLeft className="h-5 w-5" aria-hidden="true" />
          </button>
          {place === 'online' && together ? (
            <div className="absolute top-2 right-2 z-30 rounded-full bg-[#231a3d] sm:top-3 sm:right-4">
              <Chat game="madness" className={ROUND_BUTTON} />
            </div>
          ) : null}
        </>
      ) : null}
      {confirmLeave && online && hud?.phase !== 'over' ? (
        <LeaveGame
          text={
            role === 'host'
              ? 'You opened this game, so it ends for everyone.'
              : 'The others go on, and the computer plays for you.'
          }
          onLeave={() => goTo('menu')}
          onStay={() => setConfirmLeave(false)}
        />
      ) : null}
      <span className="sr-only" data-testid="madness-level">
        {MAD_LEVEL_INFO[level].label}
      </span>
    </div>
  );
}
