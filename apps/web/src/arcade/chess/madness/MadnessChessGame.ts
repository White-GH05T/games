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
import { randomSplit } from './splits';
import { against, BY_COLOR, tell } from './words';

export type MadStep =
  | 'setup'
  /** The device goes to `who`. */
  | 'pass'
  /** `who` splits their coins. */
  | 'split'
  | 'playing'
  | 'over';

type Secret = 'worth' | 'frustrated' | 'storage' | 'gain';

export interface MadChessHud {
  step: MadStep;
  save: ChessSave;
  opponent: MadOpponent;
  level: Level;
  /** Whose side this device shows: the player against the computer, or whoever has to act. */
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

/** Before the computer acts, so the player sees their own move land first. */
const PAUSE = 450;
/** Between two actions of the computer, so the player can follow. */
const BETWEEN = 950;

/** Madness Chess against the computer, or for two players on one device. */
export class MadnessChessGame {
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
  /** The player's colour against the computer. */
  private human: Color = 'w';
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

  private get alone() {
    return this.opponent === 'cpu';
  }

  /** Whose side of the game is shown. */
  private get me(): Color {
    return this.alone ? this.human : this.game.actor;
  }

  private get cast() {
    return this.alone ? against(this.human) : BY_COLOR;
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
    if (this.step !== 'split' || !this.game.act(this.who, { a: 'split', coins })) return;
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
    return this.step === 'playing' && this.game.actor === this.me;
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
    if (this.step !== 'playing' || !this.commit(this.me, act)) return;
    this.askComputer();
  }

  /** Does what `by` asks, shows it, and tells about it. */
  private commit(by: Color, act: MadAct): boolean {
    const { game } = this;
    const locked = other(game.turn);
    const wasLocked = game.view('w').rage[locked] === 'locked';
    const e = game.act(by, act);
    if (!e) return false;
    this.watch(by !== this.human && act.a === 'bribe' ? act.coins : 0);
    // On a shared device the coins stay in view only while the same player goes on.
    if (!this.alone && game.actor !== by) this.peeking = false;
    this.letGo();
    this.show(e);
    const theirs = this.alone && by !== this.human;
    let words = theirs && e.t === 'donate' ? '' : tell(e, this.cast);
    if (wasLocked && game.view('w').rage[locked] !== 'locked')
      words = `${words} ${this.cast.name(locked)} can rage now!`.trim();
    if (game.view(by).raging) words = theirs ? 'The computer rages!' : 'Rage! One more move.';
    // A plain move of the computer leaves the news about the player's own action in place.
    if (words || !theirs) this.message = words;
    if (game.phase === 'over') this.finish();
    else if (!this.alone && this.save.rotate) this.view.face(game.turn);
    this.refresh();
    return true;
  }

  private finish() {
    this.step = 'over';
    this.peeking = false;
    this.stopComputer();
    if (!this.alone) return;
    const { winner } = this.game;
    const result = winner === null ? 'drawn' : winner === this.human ? 'won' : 'lost';
    this.earned = countResult(this.save, 'madRecord', this.level, result);
  }

  // ── The computer ───────────────────────────────────────────────────────────

  /** The computer sees what happened, as far as a player in its seat would. */
  private watch(paid = 0) {
    if (this.alone && this.notes) takeNotes(this.notes, this.game.view(this.notes.me), paid);
  }

  private stopComputer() {
    this.request++;
    window.clearTimeout(this.timer);
    this.thinking = false;
  }

  /** Lets the computer think, if it has something to decide. */
  private askComputer() {
    const { notes, game, level } = this;
    if (!this.alone || !notes || this.step !== 'playing' || game.actor !== notes.me) return;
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
    if (e.t === 'move') {
      this.view.animateMove(e.move, sideOf(e.move.piece), board);
      this.last = [e.move.from, e.move.to];
    } else if (e.t === 'break') {
      this.view.breakSquare(e.sq);
      // The hole shows for itself.
      this.last = null;
    } else if ((e.t === 'bribe' || e.t === 'buy') && e.ok) {
      this.view.turnPiece(e.sq, board[e.sq]!);
      this.last = [e.sq, e.sq];
    }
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
      secrets: open ? { worth, frustrated, storage, gain } : null,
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
