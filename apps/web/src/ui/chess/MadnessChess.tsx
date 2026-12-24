import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  ArrowLeft,
  Check,
  CircleQuestionMark,
  Coins,
  Crown,
  Eye,
  EyeOff,
  Flag,
  Flame,
  Hammer,
  Handshake,
  Minus,
  PiggyBank,
  Play,
  Plus,
  RotateCcw,
  Settings2,
  Smartphone,
  X,
} from 'lucide-react';
import { sideOf, squareName, type Color } from '@frontier/shared/chess';
import { BREAK_COST, MAX_BREAKS, type MadEvent } from '@frontier/shared/madness-chess';
import {
  MadnessChessGame,
  type MadChessHud,
  type Tool,
} from '../../arcade/chess/madness/MadnessChessGame';
import { coinsText, pieceAt, sideName } from '../../arcade/chess/madness/words';
import { useApp } from '../../state/appStore';
import { GameLogo } from '../components/GameLogo';
import { CoinSplit } from './CoinSplit';
import { MadnessRules, RAGE_LABEL, TOOLS } from './MadnessRules';
import { Button, DRAWN, GOLD, IconButton, Panel, Promotion, Resign, RulesPicker } from './parts';

const RAGE = '#ff5a4d';
const playerOf = (c: Color) => `Player ${c === 'w' ? 1 : 2}`;

function Setup({
  hud,
  game,
  onClassic,
}: {
  hud: MadChessHud;
  game: MadnessChessGame;
  onClassic: () => void;
}) {
  return (
    <Panel>
      <GameLogo id="chess-3d" className="h-16 w-16 drop-shadow-[0_0_20px_rgba(232,184,74,0.5)]" />
      <div>
        <h1 className="font-display text-3xl font-extrabold tracking-wide text-white">
          Madness Chess
        </h1>
        <p className="mt-1 text-sm text-white/70">
          Pay your army, bribe your friend's, and break the board.
        </p>
      </div>
      <RulesPicker madness onPick={onClassic} />
      <label className="flex w-full cursor-pointer items-center justify-between gap-3 rounded-xl border border-white/10 bg-white/5 px-3 py-2.5 text-left text-sm font-bold text-white">
        Turn the board for each player
        <input
          type="checkbox"
          checked={hud.rotate}
          onChange={(e) => game.setRotate(e.target.checked)}
          className="h-5 w-5 accent-[#e8b84a]"
        />
      </label>
      <details className="group w-full rounded-xl border border-white/10 bg-white/5 px-3 py-2.5">
        <summary className="cursor-pointer text-left text-sm font-bold text-white">
          How to play
        </summary>
        <div className="mt-3">
          <MadnessRules />
        </div>
      </details>
      <Button onClick={() => game.start()} testId="chess-start" autoFocus>
        <Play className="h-5 w-5" aria-hidden="true" />
        Play
      </Button>
      <p className="text-[11px] text-white/45">Two players take turns on this device.</p>
    </Panel>
  );
}

/** Between two players, so neither sees the other's coins. */
function PassDevice({ hud, game }: { hud: MadChessHud; game: MadnessChessGame }) {
  const name = playerOf(hud.who);
  return (
    <div
      className="safe-area absolute inset-0 z-20 grid place-items-center bg-[#0b0616] p-4 text-center"
      data-testid="pass-device"
    >
      <div className="flex max-w-sm flex-col items-center gap-4">
        <Smartphone className="h-16 w-16 text-[#e8b84a]" aria-hidden="true" />
        <h2 className="font-display text-3xl font-extrabold text-white">
          Pass the device to {name}
        </h2>
        <p className="text-sm text-white/70">
          {hud.starting
            ? `Both sides are ready. ${sideName(hud.who)} moves first.`
            : `${sideName(hud.who)} splits 250 coins in secret. The other player looks away.`}
        </p>
        <Button onClick={() => game.ready()} testId="pass-ready" autoFocus>
          {hud.starting ? 'Start the game' : `I'm ${name}`}
        </Button>
      </div>
    </div>
  );
}

function PlayerLine({ hud, color }: { hud: MadChessHud; color: Color }) {
  const active = hud.view.actor === color;
  const rage = hud.view.rage[color];
  const breaks = MAX_BREAKS - hud.view.breaks[color];
  return (
    <div
      className="flex h-10 min-w-0 items-center gap-2 rounded-xl border bg-black/55 px-2.5 transition-colors"
      style={{ borderColor: active ? GOLD : 'rgba(255,255,255,0.12)' }}
      data-testid={`chess-player-${color}`}
    >
      <span
        className="h-3.5 w-3.5 shrink-0 rounded-full border border-white/40"
        style={{ background: color === 'w' ? '#f2e7d3' : '#2b2733' }}
        aria-hidden="true"
      />
      <span className="min-w-0 flex-1 truncate text-left text-xs font-extrabold text-white">
        {playerOf(color)}
      </span>
      <span
        className="flex shrink-0 items-center gap-0.5 text-[11px] font-bold text-white/70"
        role="img"
        aria-label={`${breaks} squares left to break`}
        title={`${breaks} squares left to break`}
      >
        <Hammer className="h-3.5 w-3.5" aria-hidden="true" />
        {breaks}
      </span>
      <span role="img" aria-label={RAGE_LABEL[rage]} title={RAGE_LABEL[rage]} className="shrink-0">
        <Flame
          className="h-4 w-4"
          style={{ color: rage === 'ready' ? RAGE : 'rgba(255,255,255,0.25)' }}
          fill={rage === 'ready' ? 'currentColor' : 'none'}
          aria-hidden="true"
        />
      </span>
    </div>
  );
}

function statusLine(hud: MadChessHud): string {
  const { turn, actor, check, raging } = hud.view;
  if (actor !== turn) return `${sideName(actor)} has an offer`;
  const who = `${sideName(turn)} (${playerOf(turn)})`;
  if (raging) return `Rage! ${who} moves again`;
  return check ? `Check! ${who} to move` : `${who} to move`;
}

/** One line about the picked piece. */
function pieceInfo(hud: MadChessHud): string {
  const { view, secrets, selected } = hud;
  const piece = view.board[selected];
  if (piece === undefined || sideOf(piece) === 0) return '';
  const moves = view.moved[selected]!;
  const worth = secrets?.worth[selected];
  return [
    pieceAt(piece, selected).replace(/^./, (c) => c.toUpperCase()),
    `${moves} ${moves === 1 ? 'move' : 'moves'}`,
    ...(view.turned[selected] ? ['changed sides'] : []),
    ...(typeof worth === 'number'
      ? [`worth ${worth}`, secrets!.frustrated[selected] ? 'frustrated' : 'calm']
      : []),
  ].join(' · ');
}

function LogEntry({ e }: { e: MadEvent }) {
  if (e.t === 'move')
    return (
      <>
        {e.rage ? <Flame className="h-3 w-3 text-[#ff5a4d]" aria-label="Rage" /> : null}
        {e.san}
      </>
    );
  if (e.t !== 'bribe' && e.t !== 'buy' && e.t !== 'break' && e.t !== 'donate') return null;
  const { icon: Icon, label } = TOOLS[e.t === 'buy' ? 'offer' : e.t];
  const ok = e.t === 'bribe' || e.t === 'buy' ? e.ok : null;
  return (
    <>
      <Icon className="h-3 w-3 text-[#e8b84a]" aria-label={label} />
      {squareName(e.sq)}
      {ok === null ? null : ok ? (
        <Check className="h-3 w-3 text-[#5ee07a]" aria-label="worked" />
      ) : (
        <X className="h-3 w-3 text-[#ff7b7b]" aria-label="refused" />
      )}
    </>
  );
}

function Log({ log }: { log: readonly MadEvent[] }) {
  const ref = useRef<HTMLOListElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (el) el.scrollLeft = el.scrollWidth;
  }, [log.length]);
  return (
    <ol
      ref={ref}
      className="[scrollbar-width:none] flex h-7 items-center gap-2.5 overflow-x-auto rounded-lg border border-white/10 bg-black/40 px-2.5 text-xs font-bold whitespace-nowrap text-white/85"
      aria-label="Moves"
      data-testid="chess-moves"
    >
      {log.map((e, i) => (
        <li key={i} className="flex items-center gap-1">
          <span
            className="h-2 w-2 rounded-full border border-white/40"
            style={{ background: e.by === 'w' ? '#f2e7d3' : '#2b2733' }}
            aria-hidden="true"
          />
          <LogEntry e={e} />
        </li>
      ))}
    </ol>
  );
}

/** Storage and the peek button. Everything here belongs to the player who has to act. */
function Purse({ hud, game }: { hud: MadChessHud; game: MadnessChessGame }) {
  const { secrets } = hud;
  return (
    <div className="flex h-11 items-center gap-2 landscape:max-lg:h-auto landscape:max-lg:flex-col landscape:max-lg:items-stretch landscape:max-lg:gap-1.5 [&>*]:landscape:max-lg:h-9 [&>*]:landscape:max-lg:flex-none">
      <div
        className="flex h-full min-w-0 flex-1 items-center gap-2 rounded-xl border border-white/12 bg-black/55 px-2.5"
        data-testid="madness-storage"
      >
        <PiggyBank className="h-5 w-5 shrink-0 text-[#ff8fc4]" aria-hidden="true" />
        <span className="text-lg font-extrabold text-white tabular-nums">
          {secrets ? secrets.storage : '•••'}
        </span>
        {secrets?.gain ? (
          <span className="truncate text-[11px] font-bold text-white/60">
            last +{secrets.gain.coins}
          </span>
        ) : null}
      </div>
      <button
        type="button"
        onClick={() => game.peek()}
        aria-pressed={secrets !== null}
        data-testid="madness-peek"
        className="flex h-full shrink-0 items-center justify-center gap-1.5 rounded-xl border-2 border-white/15 bg-white/8 px-3 text-xs font-extrabold text-white aria-pressed:border-[#e8b84a] aria-pressed:bg-[#e8b84a]/20"
      >
        {secrets ? (
          <EyeOff className="h-4 w-4" aria-hidden="true" />
        ) : (
          <Eye className="h-4 w-4" aria-hidden="true" />
        )}
        {secrets ? 'Hide coins' : 'Peek at my coins'}
      </button>
    </div>
  );
}

function Actions({ hud, game }: { hud: MadChessHud; game: MadnessChessGame }) {
  const base =
    'flex h-12 min-w-0 flex-col items-center justify-center rounded-xl border-2 text-[11px] font-extrabold text-white transition-colors landscape:sm:h-10 landscape:sm:flex-row landscape:sm:gap-2 landscape:sm:text-sm';
  const tool = (id: Tool) => {
    const { label, icon: Icon } = TOOLS[id];
    const on = hud.tool === id;
    return (
      <button
        key={id}
        type="button"
        onClick={() => game.use(id)}
        aria-pressed={on}
        className={`${base} ${hud.blocked[id] ? 'opacity-40' : ''}`}
        style={{
          borderColor: on ? GOLD : 'rgba(255,255,255,0.12)',
          background: on ? 'rgba(232,184,74,0.22)' : 'rgba(255,255,255,0.06)',
        }}
      >
        <Icon className="h-5 w-5" style={{ color: on ? GOLD : '#fff' }} aria-hidden="true" />
        {label}
      </button>
    );
  };
  return (
    <div
      className="grid grid-cols-5 gap-1.5 landscape:grid-cols-2 landscape:lg:grid-cols-1"
      role="group"
      aria-label="Actions"
    >
      {tool('bribe')}
      {tool('offer')}
      {tool('donate')}
      {tool('break')}
      <button
        type="button"
        onClick={() => game.rage()}
        aria-pressed={hud.armed}
        className={`${base} landscape:max-lg:col-span-2 ${hud.blocked.rage ? 'opacity-40' : ''}`}
        style={{
          borderColor: hud.armed || !hud.blocked.rage ? RAGE : 'rgba(255,255,255,0.12)',
          background: hud.armed ? 'rgba(255,90,77,0.4)' : 'rgba(255,255,255,0.06)',
        }}
      >
        <Flame className="h-5 w-5" style={{ color: RAGE }} aria-hidden="true" />
        Rage
      </button>
    </div>
  );
}

/** A question at the edge of the screen, so the board stays in view. */
function Sheet({ children, label }: { children: ReactNode; label: string }) {
  return (
    <div className="safe-area absolute inset-0 z-20 grid items-end justify-items-center overflow-y-auto bg-black/35 p-3 landscape:items-center landscape:justify-items-end">
      <div
        className="flex w-full max-w-sm flex-col items-center gap-3 rounded-3xl border border-[#e8b84a]/40 bg-gradient-to-b from-[#2a1846] to-[#120a20] p-4 text-center shadow-2xl"
        role="dialog"
        aria-label={label}
        data-testid="madness-sheet"
      >
        {children}
      </div>
    </div>
  );
}

const PAY_TEXT: Record<Exclude<Tool, 'break'>, string> = {
  bribe:
    'It joins you only if it is frustrated and you pay at least its worth. The coins are gone either way, and so is your turn.',
  offer: 'The other player says yes or no. Yes ends your turn; after a no you play on.',
  donate: 'More coins calm it down and make it harder to bribe. You still have your turn.',
};

/** How much to pay for the picked piece, or whether to break the picked square. */
function Pay({ hud, game, tool }: { hud: MadChessHud; game: MadnessChessGame; tool: Tool }) {
  const [coins, setCoins] = useState(10);
  const { label, icon: Icon } = TOOLS[tool];
  const breaking = tool === 'break';
  const piece = hud.view.board[hud.target]!;
  const moves = hud.view.moved[hud.target]!;
  const problem = game.problem(coins);
  const title = breaking
    ? `Break ${squareName(hud.target)}?`
    : `${label === 'Donate' ? 'Donate to' : label} the ${pieceAt(piece, hud.target)}`;
  return (
    <Sheet label={title}>
      <h2 className="flex items-center gap-2 font-display text-xl font-extrabold text-white">
        <Icon className="h-6 w-6 shrink-0 text-[#e8b84a]" aria-hidden="true" />
        {title}
      </h2>
      <p className="text-xs text-white/70">
        {breaking
          ? `This costs ${coinsText(BREAK_COST)} and your turn. The square stays broken, and only knights get across.`
          : `It has moved ${moves} ${moves === 1 ? 'time' : 'times'}. ${PAY_TEXT[tool]}`}
      </p>
      {breaking ? null : (
        <div className="grid w-full grid-cols-[1fr_1fr_1.3fr_1fr_1fr] items-center gap-1.5">
          {[-10, -1, 0, 1, 10].map((step) =>
            step === 0 ? (
              <span
                key={step}
                className="flex items-center justify-center gap-1.5 text-2xl font-extrabold text-[#ffd84d] tabular-nums"
                aria-live="polite"
                data-testid="madness-amount"
              >
                <Coins className="h-5 w-5" aria-hidden="true" />
                {coins}
              </span>
            ) : (
              <button
                key={step}
                type="button"
                aria-label={`${Math.abs(step)} ${step > 0 ? 'more' : 'less'}`}
                onClick={() => setCoins((n) => Math.min(500, Math.max(1, n + step)))}
                className="flex h-11 items-center justify-center rounded-xl border border-white/15 bg-white/8 text-base font-extrabold text-white active:bg-white/20"
              >
                {step > 0 ? (
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                ) : (
                  <Minus className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                {Math.abs(step)}
              </button>
            ),
          )}
        </div>
      )}
      <div className="w-full">
        <Purse hud={hud} game={game} />
      </div>
      <p className="min-h-4 text-xs font-bold text-[#ff9a8f]" role="status">
        {problem}
      </p>
      <div className="flex w-full gap-2 [&>button]:flex-1 [&>button]:px-2">
        <Button tone="plain" onClick={() => game.cancel()}>
          Cancel
        </Button>
        <Button
          onClick={() => game.confirm(coins)}
          disabled={problem !== null}
          testId="madness-confirm"
        >
          {label}
        </Button>
      </div>
    </Sheet>
  );
}

/** The other player decides about an offer. */
function Answer({ hud, game }: { hud: MadChessHud; game: MadnessChessGame }) {
  const offer = hud.view.offer!;
  const piece = hud.view.board[offer.sq]!;
  const worth = hud.secrets?.worth[offer.sq];
  return (
    <Sheet label="Offer">
      <Handshake className="h-9 w-9 text-[#e8b84a]" aria-hidden="true" />
      <h2 className="font-display text-xl font-extrabold text-white" data-testid="madness-offer">
        {playerOf(hud.view.actor)}: sell your {pieceAt(piece, offer.sq).replace(/^\w+ /, '')} for{' '}
        {coinsText(offer.coins)}?
      </h2>
      <p className="text-xs text-white/70">
        {typeof worth === 'number'
          ? `It is worth ${coinsText(worth)} and is ${hud.secrets!.frustrated[offer.sq] ? 'frustrated' : 'calm'}.`
          : `${sideName(offer.by)} pays you, and the piece changes sides.`}
      </p>
      <div className="w-full">
        <Purse hud={hud} game={game} />
      </div>
      <div className="flex w-full gap-2 [&>button]:flex-1 [&>button]:px-2">
        <Button tone="plain" onClick={() => game.answer(false)}>
          Keep it
        </Button>
        <Button onClick={() => game.answer(true)}>Sell</Button>
      </div>
    </Sheet>
  );
}

function Result({ hud, game }: { hud: MadChessHud; game: MadnessChessGame }) {
  const { winner, status, resigned, log } = hud.view;
  const moves = log.filter((e) => e.t === 'move').length;
  return (
    <Panel>
      {winner ? (
        <Crown className="h-12 w-12 text-[#e8b84a]" aria-hidden="true" />
      ) : (
        <Handshake className="h-12 w-12 text-[#e8b84a]" aria-hidden="true" />
      )}
      <div>
        <h2 className="font-display text-3xl font-extrabold text-white" data-testid="chess-result">
          {winner ? `${sideName(winner)} wins!` : 'Draw'}
        </h2>
        <p className="mt-1 text-sm text-white/70">
          {winner === null
            ? (DRAWN[status] ?? 'The game is drawn.')
            : resigned
              ? `${sideName(winner === 'w' ? 'b' : 'w')} resigned.`
              : `Checkmate. Well played, ${playerOf(winner)}.`}
        </p>
        <p className="mt-1 text-xs text-white/45">
          {moves} {moves === 1 ? 'move' : 'moves'} played.
        </p>
      </div>
      <div className="flex flex-wrap justify-center gap-3">
        <Button onClick={() => game.start()} testId="chess-again" autoFocus>
          <RotateCcw className="h-5 w-5" aria-hidden="true" />
          Play again
        </Button>
        <Button tone="plain" onClick={() => game.setup()}>
          <Settings2 className="h-5 w-5" aria-hidden="true" />
          Setup
        </Button>
      </div>
    </Panel>
  );
}

/** Madness Chess for two players on this device. */
export function MadnessChess({ onClassic }: { onClassic: () => void }) {
  const goTo = useApp((s) => s.goTo);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [game, setGame] = useState<MadnessChessGame | null>(null);
  const [hud, setHud] = useState<MadChessHud | null>(null);
  const [asking, setAsking] = useState<'resign' | 'rules' | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const made = new MadnessChessGame(canvas, setHud);
    setGame(made);
    return () => {
      made.dispose();
      setGame(null);
    };
  }, []);

  const playing = hud?.step === 'playing';
  if (hud && !playing && asking) setAsking(null);
  // The player you face sits at the top; that follows the board.
  const bottom: Color = hud?.rotate ? hud.view.turn : 'w';
  const top: Color = bottom === 'w' ? 'b' : 'w';
  const side =
    'z-10 flex shrink-0 flex-col gap-1.5 p-2 landscape:h-full landscape:w-[27%] landscape:max-w-64 landscape:overflow-y-auto sm:p-3';

  return (
    <div className="relative h-full overflow-hidden bg-[#08090e]" data-testid="madness-chess">
      <div className="safe-area flex h-full flex-col landscape:flex-row">
        <div className={side}>
          <div className="flex items-center gap-2 landscape:flex-wrap">
            <IconButton icon={ArrowLeft} label="Back to games" onClick={() => goTo('menu')} />
            {hud && playing ? (
              <>
                <div className="min-w-0 flex-1 landscape:order-last landscape:basis-full">
                  <PlayerLine hud={hud} color={top} />
                </div>
                <IconButton
                  icon={CircleQuestionMark}
                  label="How to play"
                  onClick={() => setAsking('rules')}
                />
                <IconButton
                  icon={Flag}
                  label="Resign"
                  onClick={() => setAsking('resign')}
                  testId="chess-resign"
                />
              </>
            ) : null}
          </div>
          {hud && playing ? (
            <>
              <div
                className="flex h-8 items-center justify-center rounded-full border bg-black/60 px-3 text-center text-sm leading-tight font-extrabold text-white landscape:h-11 landscape:rounded-xl"
                style={{
                  borderColor: hud.view.check || hud.view.raging ? RAGE : 'rgba(232,184,74,0.45)',
                }}
                data-testid="chess-status"
                aria-live="polite"
              >
                {statusLine(hud)}
              </div>
              <Log log={hud.view.log} />
            </>
          ) : null}
        </div>
        <div className="relative min-h-0 min-w-0 flex-1">
          <canvas
            ref={canvasRef}
            tabIndex={0}
            className="absolute inset-0 block h-full w-full touch-none outline-none"
            aria-label="3D chess board. Tap a piece and then a highlighted square to move."
          />
        </div>
        <div className={side}>
          {hud && game && playing ? (
            <>
              {/* Always the same height, so the board never moves when the words change. */}
              <p
                className="grid h-9 place-items-center text-center text-xs leading-tight font-bold text-white/85 landscape:h-12 landscape:lg:h-16"
                role="status"
                data-testid="madness-message"
              >
                <span className="line-clamp-2 landscape:line-clamp-3">
                  {hud.message || pieceInfo(hud)}
                </span>
              </p>
              <Actions hud={hud} game={game} />
              <Purse hud={hud} game={game} />
              <PlayerLine hud={hud} color={bottom} />
            </>
          ) : null}
        </div>
      </div>

      {hud && game ? (
        <>
          {hud.step === 'setup' ? (
            <>
              <Setup hud={hud} game={game} onClassic={onClassic} />
              <div className="safe-area absolute top-0 left-0 z-30">
                <div className="p-2 sm:p-3">
                  <IconButton icon={ArrowLeft} label="Back to games" onClick={() => goTo('menu')} />
                </div>
              </div>
            </>
          ) : null}
          {hud.step === 'pass' ? <PassDevice hud={hud} game={game} /> : null}
          {hud.step === 'split' ? (
            <CoinSplit key={hud.who} who={hud.who} onDone={(coins) => game.split(coins)} />
          ) : null}
          {playing && hud.tool && hud.target >= 0 ? (
            <Pay key={hud.target} hud={hud} game={game} tool={hud.tool} />
          ) : null}
          {playing && hud.view.offer ? <Answer hud={hud} game={game} /> : null}
          {playing && hud.promoting ? (
            <Promotion
              color={hud.view.turn}
              onPick={(type) => game.promote(type)}
              onCancel={() => game.cancelPromotion()}
            />
          ) : null}
          {hud.step === 'over' ? <Result hud={hud} game={game} /> : null}
          {asking === 'resign' ? (
            <Resign
              onYes={() => {
                setAsking(null);
                game.resign();
              }}
              onNo={() => setAsking(null)}
            />
          ) : null}
          {asking === 'rules' ? (
            <Panel>
              <h2 className="font-display text-2xl font-extrabold text-white">How to play</h2>
              <MadnessRules />
              <Button onClick={() => setAsking(null)} autoFocus>
                Got it
              </Button>
            </Panel>
          ) : null}
        </>
      ) : null}
    </div>
  );
}
