import { QUEEN, sideOf, type Color, type Move } from '@frontier/shared/chess';
import {
  MadnessChess,
  other,
  type MadAct,
  type MadEvent,
  type MadView,
  type Tool,
} from '@frontier/shared/madness-chess';
import type { Level } from '../ai';
import {
  countResult,
  loadSave,
  pickSide,
  writeSave,
  type ChessSave,
  type MadOpponent,
} from '../meta';
import type { Badge, ChessScene } from '../scene';
import { ChessStage } from '../stage';
import { think } from './computer';
import type { Question, Reply } from './computer.worker';
import { startNotes, takeNotes, type Notes } from './notes';
import type { OnlineBoard } from './online';
import { randomSplit } from './splits';
import { against, BY_COLOR, tell } from './words';

export type MadStep =
  | 'setup'
  /** The device goes to `who`. */
  | 'pass'
  /** `who` splits their coins. */
  | 'split'
  /** Online: the friend is still splitting theirs. */
  | 'waiting'
  | 'playing'
  | 'over';

type Secret = 'worth' | 'frustrated' | 'storage' | 'gain';

export interface MadChessHud {
  step: MadStep;
  save: ChessSave;
  opponent: MadOpponent;
  level: Level;
  /** Whose side this device shows: its one player's, or that of whoever has to act. */
  me: Color;
  /** The computer is working out what to do. */
  thinking: boolean;
  /** Crowns won by the game that just ended. */
  earned: number;
  who: Color;
  /** Passing the device for the first move, with both splits done. */
  starting: boolean;
  view: Omit<MadView, Secret>;
  /** What only `me` may see. Null while it is hidden from people sharing the device. */
  secrets: Pick<MadView, Secret> | null;
  /** The coins are shown on the board. */
  peeking: boolean;
  selected: number;
  tool: Tool | null;
  /** The square picked for the tool, waiting for an amount or a yes; -1 if none. */
  target: number;
  /** The next move starts a rage. */
  armed: boolean;
  promoting: boolean;
  /** Why an action can't be started now. */
  blocked: Record<Tool | 'rage', string | null>;
  message: string;
}

const PROMPTS: Record<Tool, string> = {
  bribe: 'Tap an enemy piece you can reach. The numbers show how often each has moved.',
  offer: 'Tap the enemy piece you want to buy.',
  donate: 'Tap one of your pieces to give it coins.',
  break: 'Tap a marked square to break it for good.',
};

/** The squares to mark for what happened last. A broken square shows for itself. */
function squaresOf(e: MadEvent | undefined): [number, number] | null {
  if (e?.t === 'move') return [e.move.from, e.move.to];
  return (e?.t === 'bribe' || e?.t === 'buy') && e.ok ? [e.sq, e.sq] : null;
}

/** Before the computer acts, so the player sees their own move land first. */
const PAUSE = 450;
/** Between two actions of the computer, so the player can follow. */
const BETWEEN = 950;

/**
 * Madness Chess against the computer, for two players on one device, or online. Online, `game`
 * is what this player knows of the real one, which the server has. The same rules apply to it,
 * so most of what the player does shows at once, before the server has answered.
 */
export class MadnessChessGame implements OnlineBoard {
  onAct: ((act: MadAct) => void) | null = null;
  /** The name of the friend playing online. */
  friend = () => 'Your friend';
  private readonly stage: ChessStage;
  private readonly view: ChessScene;
  private readonly save = loadSave();
  private game = new MadnessChess();
  private step: MadStep = 'setup';
  private who: Color = 'w';
  private starting = false;
  private peeking = false;
  private selected = -1;
  private tool: Tool | null = null;
  private target = -1;
  private armed = false;
  private pendingPromo: { from: number; to: number } | null = null;
  /** Squares of the latest action. */
  private last: [number, number] | null = null;
  private message = '';
  private opponent: MadOpponent;
  private level: Level;
  /** The colour of the only player on this device. */
  private human: Color = 'w';
  /** Only the server knows how the player's last action turned out. */
  private asking = false;
  /** The purse as it was, until the server says what a captured piece was worth. */
  private owed: Pick<MadView, 'storage' | 'gain'> | null = null;
  /** What the computer has seen so far. It gets nothing else but its own view of the game. */
  private notes: Notes | null = null;
  private worker: Worker | null = null;
  private thinking = false;
  /** Goes up whenever an answer the computer still owes no longer counts. */
  private request = 0;
  private timer = 0;
  private earned = 0;

  constructor(
    canvas: HTMLCanvasElement,
    private readonly onHud: (hud: MadChessHud) => void,
  ) {
    this.stage = new ChessStage(canvas, (sq, again) => this.tap(sq, again));
    this.view = this.stage.view;
    this.opponent = this.save.madOpponent;
    this.level = this.save.level;
    this.view.setPosition(this.game.chess.board);
    try {
      this.worker = new Worker(new URL('./computer.worker.ts', import.meta.url), {
        type: 'module',
      });
      this.worker.onmessage = (e: MessageEvent<Reply>) => this.perform(e.data.id, e.data.acts);
      // It couldn't be loaded, or it broke: think right here instead of leaving the player waiting.
      this.worker.onerror = () => {
        this.worker?.terminate();
        this.worker = null;
        if (this.thinking) this.askComputer();
      };
    } catch {
      this.worker = null;
    }
    this.refresh();
  }

  dispose() {
    this.stopComputer();
    this.worker?.terminate();
    this.stage.dispose();
  }

  /** One player has this device to themselves. */
  private get alone() {
    return this.opponent !== 'local';
  }

  get online() {
    return this.opponent === 'online';
  }

  /** Whose side of the game is shown. */
  private get me(): Color {
    return this.alone ? this.human : this.game.actor;
  }

  private get cast() {
    if (!this.alone) return BY_COLOR;
    return against(this.human, this.online ? this.friend() : undefined);
  }

  // ── Setup ──────────────────────────────────────────────────────────────────

  configure(change: Partial<Pick<ChessSave, 'madOpponent' | 'level' | 'side' | 'rotate'>>) {
    Object.assign(this.save, change);
    writeSave(this.save);
    this.opponent = this.save.madOpponent;
    this.level = this.save.level;
    this.emit();
  }

  /** A new game. Two people pass the device around, White first; one person splits right away. */
  start() {
    this.stopComputer();
    this.game = new MadnessChess();
    this.human = this.alone ? pickSide(this.save.side) : 'w';
    this.view.setPosition(this.game.chess.board);
    this.view.face(this.human, true);
    this.last = null;
    this.message = '';
    this.earned = 0;
    this.peeking = false;
    this.notes = null;
    if (!this.alone) {
      this.hand('w', false);
      return;
    }
    const computer = other(this.human);
    this.game.act(computer, { a: 'split', coins: randomSplit() });
    this.notes = startNotes(computer);
    this.step = 'split';
    this.who = this.human;
    this.letGo();
    this.refresh();
  }

  setup() {
    this.stopComputer();
    this.peeking = false;
    this.step = 'setup';
    this.letGo();
    this.refresh();
  }

  private hand(who: Color, starting: boolean) {
    this.step = 'pass';
    this.who = who;
    this.starting = starting;
    this.peeking = false;
    this.letGo();
    this.refresh();
  }

  /** The player the device was passed to has it. */
  ready() {
    if (this.step !== 'pass') return;
    this.step = this.starting ? 'playing' : 'split';
    this.refresh();
  }

  split(coins: readonly number[]) {
    const act: MadAct = { a: 'split', coins };
    if (this.step !== 'split' || !this.game.act(this.who, act)) return;
    if (this.online) {
      this.follow();
      this.refresh();
      this.onAct?.(act);
      return;
    }
    if (!this.alone) {
      this.hand(other(this.who), this.who === 'b');
      return;
    }
    this.step = 'playing';
    this.watch();
    this.refresh();
    this.askComputer();
  }

  // ── Play ───────────────────────────────────────────────────────────────────

  /** The player on this device may act now. */
  private get mine() {
    return this.step === 'playing' && !this.asking && this.game.actor === this.me;
  }

  /** Puts down whatever the player was about to do. */
  private letGo() {
    this.selected = -1;
    this.tool = null;
    this.target = -1;
    this.armed = false;
    this.pendingPromo = null;
  }

  tap(sq: number, again = false) {
    const { game } = this;
    if (!this.mine || this.pendingPromo || this.target >= 0) return;
    if (game.actor !== game.turn) return;
    // Double-tapping one piece picks it up; the second tap must not put it down again.
    if (again && sq === this.selected) return;
    this.message = '';
    if (this.tool) {
      this.message = game.problem(game.turn, this.toolAct(this.tool, sq, 1)) ?? '';
      if (!this.message) this.target = sq;
      this.refresh();
      return;
    }
    if (this.selected >= 0) {
      const to = (m: Move) => m.to === sq;
      const m = game.moves(this.selected, this.armed).find(to);
      if (m?.promo) {
        this.pendingPromo = { from: m.from, to: m.to };
        this.emit();
        return;
      }
      if (m) {
        this.move(m.from, m.to);
        return;
      }
      if (this.armed && game.moves(this.selected).some(to))
        this.message = "The first move of a rage can't give check.";
    }
    const piece = sideOf(game.chess.board[sq]!) !== 0;
    this.selected = piece && sq !== this.selected ? sq : -1;
    this.refresh();
  }

  promote(promo: number) {
    const p = this.pendingPromo;
    if (p) this.move(p.from, p.to, promo);
  }

  cancelPromotion() {
    this.pendingPromo = null;
    this.emit();
  }

  private move(from: number, to: number, promo = 0) {
    this.act({ a: 'move', from, to, promo, rage: this.armed });
  }

  /** Shows or hides the player's coins on the board. */
  peek() {
    if (this.step !== 'playing') return;
    this.peeking = !this.peeking;
    this.refresh();
  }

  /** Picks up an action, or puts it down again. */
  use(tool: Tool) {
    if (!this.mine) return;
    const why = this.game.cannotStart(this.me, tool);
    const on = !why && this.tool !== tool;
    this.tool = on ? tool : null;
    this.target = -1;
    this.selected = -1;
    this.armed = false;
    this.message = why ?? (on ? PROMPTS[tool] : '');
    this.refresh();
  }

  rage() {
    if (!this.mine) return;
    const why = this.game.cannotStart(this.me, 'rage');
    this.tool = null;
    this.target = -1;
    this.armed = !why && !this.armed;
    this.message =
      why ?? (this.armed ? "Rage! Make two moves in a row. The first can't give check." : '');
    this.refresh();
  }

  private toolAct(tool: Tool, sq: number, coins: number): MadAct {
    return tool === 'break' ? { a: 'break', sq } : { a: tool, sq, coins };
  }

  /** Why the picked action can't be done with this many coins, or null. */
  problem(coins: number): string | null {
    if (!this.tool || this.target < 0) return null;
    return this.game.problem(this.game.turn, this.toolAct(this.tool, this.target, coins));
  }

  confirm(coins: number) {
    if (this.tool && this.target >= 0) this.act(this.toolAct(this.tool, this.target, coins));
  }

  cancel() {
    this.tool = null;
    this.target = -1;
    this.message = '';
    this.refresh();
  }

  answer(yes: boolean) {
    this.act({ a: 'answer', yes });
  }

  resign() {
    this.act({ a: 'resign' });
  }

  /** Something the player on this device does. */
  private act(act: MadAct) {
    if (this.step !== 'playing' || this.asking) return;
    if (this.online && act.a === 'bribe') {
      if (this.game.problem(this.me, act)) return;
      this.asking = true;
      this.letGo();
      this.message = 'Offering the bribe…';
      this.refresh();
    } else if (!this.commit(this.me, act)) return;
    if (this.online) this.onAct?.(act);
    else this.askComputer();
  }

  /** Does what `by` asks, shows it, and tells about it. */
  private commit(by: Color, act: MadAct): boolean {
    const { game } = this;
    const was = game.view(by);
    const e = game.act(by, act);
    if (!e) return false;
    if (this.online && e.t === 'move' && e.move.captured)
      this.owed ??= { storage: was.storage, gain: was.gain };
    this.watch(by !== this.human && act.a === 'bribe' ? act.coins : 0);
    // On a shared device the coins stay in view only while the same player goes on.
    if (!this.alone && game.actor !== by) this.peeking = false;
    this.letGo();
    this.show(e);
    this.report(e, was);
    if (game.phase === 'over') this.finish();
    else if (!this.alone && this.save.rotate) this.view.face(game.turn);
    this.refresh();
    return true;
  }

  /** Finds the words for what just happened. `was` is the game before it. */
  private report(e: MadEvent, was: MadView) {
    const { cast } = this;
    const now = this.game.view('w');
    const loser = other(e.by);
    const theirs = this.alone && e.by !== this.human;
    let words = theirs && e.t === 'donate' ? '' : tell(e, cast);
    if (was.rage[loser] === 'locked' && now.rage[loser] !== 'locked')
      words = `${words} ${cast.name(loser)} can rage now!`.trim();
    if (now.raging) words = theirs ? `${cast.name(e.by)} rages!` : 'Rage! One more move.';
    // A plain move of theirs leaves the news about the player's own action in place.
    if (words || !theirs) this.message = words;
  }

  private finish() {
    this.step = 'over';
    this.peeking = false;
    this.stopComputer();
    if (this.opponent !== 'cpu') return;
    const { winner } = this.game;
    const result = winner === null ? 'drawn' : winner === this.human ? 'won' : 'lost';
    this.earned = countResult(this.save, 'madRecord', this.level, result);
  }

  // ── Online ─────────────────────────────────────────────────────────────────

  receive(view: MadView, fresh: boolean) {
    const was = this.game.view(view.me);
    const asked = this.asking;
    this.game = MadnessChess.known(view);
    this.human = this.who = view.me;
    this.asking = false;
    this.owed = null;
    this.notes = null;
    const news = fresh ? [] : view.log.slice(was.log.length);
    const latest = news.at(-1);
    if (fresh || asked || latest) this.letGo();
    if (latest && news.length === 1) this.show(latest);
    else if (fresh || view.fen !== was.fen) this.jump(view);
    if (fresh) {
      this.peeking = false;
      this.message = '';
      // At once: the player is still splitting coins, or has just come back to the game.
      this.view.face(view.me, false);
    } else if (latest) this.report(latest, was);
    else if (asked) this.message = '';
    this.follow();
    this.refresh();
  }

  endOnline() {
    if (this.online && this.step !== 'over' && this.step !== 'setup') this.setup();
  }

  /** Shows the board as it is, without playing out how it got there. */
  private jump(view: MadView) {
    this.view.setPosition(this.game.chess.board);
    this.view.setTurned(view.turned);
    this.last = squaresOf(view.log.at(-1));
  }

  /** Goes to the step the game is at. */
  private follow() {
    const { phase, ready } = this.game.view(this.human);
    if (phase === 'over') this.finish();
    else if (phase === 'playing') this.step = 'playing';
    else this.step = ready[this.human] ? 'waiting' : 'split';
  }

  // ── The computer ───────────────────────────────────────────────────────────

  /** The computer sees what happened, as far as a player in its seat would. */
  private watch(paid = 0) {
    if (this.notes) takeNotes(this.notes, this.game.view(this.notes.me), paid);
  }

  private stopComputer() {
    this.request++;
    window.clearTimeout(this.timer);
    this.thinking = false;
  }

  /** Lets the computer think, if it has something to decide. */
  private askComputer() {
    const { notes, game, level } = this;
    if (!notes || this.step !== 'playing' || game.actor !== notes.me) return;
    const id = ++this.request;
    this.thinking = true;
    this.emit();
    this.timer = window.setTimeout(() => {
      const question: Question = { id, view: game.view(notes.me), notes, level };
      if (this.worker) this.worker.postMessage(question);
      else this.perform(id, think(question.view, notes, level));
    }, PAUSE);
  }

  /** Plays what the computer decided, one action at a time. */
  private perform(id: number, acts: readonly MadAct[]) {
    const { notes, game } = this;
    if (id !== this.request || this.step !== 'playing' || !notes) return;
    const [act, ...rest] = acts;
    // Should it ever come up with something that is not allowed, any move will do.
    const [spare] = game.moves();
    const done =
      (act && this.commit(notes.me, act)) ||
      (spare && this.commit(notes.me, { a: 'move', from: spare.from, to: spare.to }));
    if (!done || this.step !== 'playing') return;
    if (game.actor !== notes.me) {
      this.thinking = false;
      this.emit();
    } else if (rest.length > 0) {
      // A donation is the computer's secret, so nothing may show that it made one.
      const wait = act?.a === 'donate' ? 0 : BETWEEN;
      this.timer = window.setTimeout(() => this.perform(id, rest), wait);
    } else this.askComputer();
  }

  // ── Showing it ─────────────────────────────────────────────────────────────

  private show(e: MadEvent) {
    const { board } = this.game.chess;
    const tookOver = (e.t === 'bribe' || e.t === 'buy') && e.ok;
    if (e.t === 'move') this.view.animateMove(e.move, sideOf(e.move.piece), board);
    else if (e.t === 'break') this.view.breakSquare(e.sq);
    else if (tookOver) this.view.turnPiece(e.sq, board[e.sq]!);
    if (e.t === 'move' || e.t === 'break' || tookOver) this.last = squaresOf(e);
    this.view.setTurned(this.game.view('w').turned);
  }

  // ── View ───────────────────────────────────────────────────────────────────

  private refresh() {
    const { game } = this;
    const { chess } = game;
    const view = game.view(this.me);
    const playing = this.step === 'playing';
    this.view.setHighlights({
      selected: this.target >= 0 ? this.target : this.selected,
      targets: this.mine ? this.targets() : [],
      last: this.last,
      check: view.check ? chess.kingSquare(chess.side) : -1,
    });
    const badges: Badge[] = [];
    if (playing) {
      const usable = new Set(this.tool && this.tool !== 'break' ? game.squares(this.tool) : []);
      view.board.forEach((_, sq) => {
        const coins = view.worth[sq];
        if (this.peeking && typeof coins === 'number') {
          badges.push({ sq, text: String(coins), tone: view.frustrated[sq] ? 'angry' : 'coins' });
          return;
        }
        if (usable.has(sq)) badges.push({ sq, text: String(view.moved[sq]), tone: 'moves' });
      });
    }
    this.view.setBadges(badges, chess.board);
    this.emit();
  }

  /** Where the selected piece can go, or what the tool in hand can be used on. */
  private targets(): { sq: number; capture: boolean }[] {
    const { game } = this;
    const { tool } = this;
    if (this.target >= 0) return [];
    if (tool) return game.squares(tool).map((sq) => ({ sq, capture: tool !== 'break' }));
    if (this.selected < 0) return [];
    return game
      .moves(this.selected, this.armed)
      .filter((m) => m.promo === 0 || m.promo === QUEEN)
      .map((m) => ({ sq: m.to, capture: m.captured !== 0 }));
  }

  private emit() {
    const { game, me } = this;
    const { worth, frustrated, storage, gain, ...view } = game.view(me);
    const open = this.alone || this.peeking;
    if (!open) view.log = view.log.filter((e) => e.t !== 'donate');
    this.onHud({
      step: this.step,
      save: structuredClone(this.save),
      opponent: this.opponent,
      level: this.level,
      me,
      thinking: this.thinking,
      earned: this.earned,
      who: this.who,
      starting: this.starting,
      view,
      secrets: open ? { worth, frustrated, storage, gain, ...this.owed } : null,
      peeking: this.peeking,
      selected: this.selected,
      tool: this.tool,
      target: this.target,
      armed: this.armed,
      promoting: this.pendingPromo !== null,
      blocked: {
        bribe: game.cannotStart(me, 'bribe'),
        offer: game.cannotStart(me, 'offer'),
        donate: game.cannotStart(me, 'donate'),
        break: game.cannotStart(me, 'break'),
        rage: game.cannotStart(me, 'rage'),
      },
      message: this.message,
    });
  }
}
