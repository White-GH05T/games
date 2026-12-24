import { KING, QUEEN, sideOf, type Color, type Move } from '@frontier/shared/chess';
import {
  MadnessChess,
  other,
  type MadAct,
  type MadEvent,
  type MadView,
} from '@frontier/shared/madness-chess';
import { loadSave, writeSave } from '../meta';
import type { Badge, ChessScene } from '../scene';
import { ChessStage } from '../stage';
import { sideName, tell } from './words';

export type MadStep =
  | 'setup'
  /** The device goes to `who`. */
  | 'pass'
  /** `who` splits their coins. */
  | 'split'
  | 'playing'
  | 'over';

/** Actions that need a square picked on the board. */
export type Tool = 'bribe' | 'offer' | 'donate' | 'break';

type Secret = 'worth' | 'frustrated' | 'storage' | 'gain';

export interface MadChessHud {
  step: MadStep;
  who: Color;
  /** Passing the device for the first move, with both splits done. */
  starting: boolean;
  view: Omit<MadView, Secret>;
  /** What only the player to act may see. Null unless they are peeking. */
  secrets: Pick<MadView, Secret> | null;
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
  rotate: boolean;
}

const PROMPTS: Record<Tool, string> = {
  bribe: 'Tap the enemy piece to bribe. The numbers show how often each has moved.',
  offer: 'Tap the enemy piece you want to buy.',
  donate: 'Tap one of your pieces to give it coins.',
  break: 'Tap an empty square to break it for good.',
};

/** Madness Chess for two players on one device. */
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

  constructor(
    canvas: HTMLCanvasElement,
    private readonly onHud: (hud: MadChessHud) => void,
  ) {
    this.stage = new ChessStage(canvas, (sq) => this.tap(sq));
    this.view = this.stage.view;
    this.view.setPosition(this.game.chess.board);
    this.refresh();
  }

  dispose() {
    this.stage.dispose();
  }

  // ── Setup ──────────────────────────────────────────────────────────────────

  setRotate(rotate: boolean) {
    this.save.rotate = rotate;
    writeSave(this.save);
    this.emit();
  }

  /** A new game: White gets the device first. */
  start() {
    this.game = new MadnessChess();
    this.view.setPosition(this.game.chess.board);
    this.view.face('w', true);
    this.last = null;
    this.message = '';
    this.hand('w', false);
  }

  setup() {
    this.step = 'setup';
    this.letGo();
    this.refresh();
  }

  private hand(who: Color, starting: boolean) {
    this.step = 'pass';
    this.who = who;
    this.starting = starting;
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
    this.hand(other(this.who), this.who === 'b');
  }

  // ── Play ───────────────────────────────────────────────────────────────────

  private letGo() {
    this.peeking = false;
    this.selected = -1;
    this.tool = null;
    this.target = -1;
    this.armed = false;
    this.pendingPromo = null;
  }

  tap(sq: number) {
    const { game } = this;
    if (this.step !== 'playing' || this.pendingPromo || this.target >= 0) return;
    if (game.actor !== game.turn) return;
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

  /** Shows or hides the coins of the player who has to act. */
  peek() {
    if (this.step !== 'playing') return;
    this.peeking = !this.peeking;
    this.refresh();
  }

  /** Picks up an action, or puts it down again. */
  use(tool: Tool) {
    if (this.step !== 'playing') return;
    const why = this.game.cannotStart(this.game.actor, tool);
    const on = !why && this.tool !== tool;
    this.tool = on ? tool : null;
    this.target = -1;
    this.selected = -1;
    this.armed = false;
    this.message = why ?? (on ? PROMPTS[tool] : '');
    this.refresh();
  }

  rage() {
    if (this.step !== 'playing') return;
    const why = this.game.cannotStart(this.game.actor, 'rage');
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

  private act(act: MadAct) {
    const { game } = this;
    if (this.step !== 'playing') return;
    const by = game.actor;
    const locked = other(game.turn);
    const wasLocked = game.view('w').rage[locked] === 'locked';
    const e = game.act(by, act);
    if (!e) return;
    const peeking = this.peeking && game.actor === by;
    this.letGo();
    // Coins stay in view only while the same player goes on.
    this.peeking = peeking;
    this.show(e);
    this.message = tell(e);
    if (wasLocked && game.view('w').rage[locked] !== 'locked')
      this.message = `${this.message} ${sideName(locked)} can rage now!`.trim();
    if (game.view(by).raging) this.message = 'Rage! One more move.';
    if (game.phase === 'over') {
      this.step = 'over';
      this.peeking = false;
    } else if (this.save.rotate) this.view.face(game.turn);
    this.refresh();
  }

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
    const view = game.view(game.actor);
    const playing = this.step === 'playing';
    this.view.setHighlights({
      selected: this.target >= 0 ? this.target : this.selected,
      targets: playing ? this.targets() : [],
      last: this.last,
      check: view.check ? chess.kingSquare(chess.side) : -1,
    });
    const badges: Badge[] = [];
    if (playing) {
      const enemies = this.tool === 'bribe' || this.tool === 'offer';
      view.board.forEach((p, sq) => {
        const coins = view.worth[sq];
        if (this.peeking && typeof coins === 'number') {
          badges.push({ sq, text: String(coins), tone: view.frustrated[sq] ? 'angry' : 'coins' });
          return;
        }
        const wanted = enemies ? -chess.side : this.tool === 'donate' ? chess.side : 0;
        if (wanted !== 0 && sideOf(p) === wanted && Math.abs(p) !== KING)
          badges.push({ sq, text: String(view.moved[sq]), tone: 'moves' });
      });
    }
    this.view.setBadges(badges, chess.board);
    this.emit();
  }

  /** Where the selected piece can go, or what the tool in hand can be used on. */
  private targets(): { sq: number; capture: boolean }[] {
    const { game } = this;
    const { board, side } = game.chess;
    if (this.target >= 0) return [];
    if (this.tool === 'break')
      return Array.from(board.keys())
        .filter((sq) => game.canBreak(sq))
        .map((sq) => ({ sq, capture: false }));
    if (this.tool) {
      const wanted = this.tool === 'donate' ? side : -side;
      return Array.from(board.keys())
        .filter((sq) => sideOf(board[sq]!) === wanted && Math.abs(board[sq]!) !== KING)
        .map((sq) => ({ sq, capture: true }));
    }
    if (this.selected < 0) return [];
    return game
      .moves(this.selected, this.armed)
      .filter((m) => m.promo === 0 || m.promo === QUEEN)
      .map((m) => ({ sq: m.to, capture: m.captured !== 0 }));
  }

  private emit() {
    const { game } = this;
    const actor = game.actor;
    const { worth, frustrated, storage, gain, ...view } = game.view(actor);
    if (!this.peeking) view.log = view.log.filter((e) => e.t !== 'donate');
    this.onHud({
      step: this.step,
      who: this.who,
      starting: this.starting,
      view,
      secrets: this.peeking ? { worth, frustrated, storage, gain } : null,
      selected: this.selected,
      tool: this.tool,
      target: this.target,
      armed: this.armed,
      promoting: this.pendingPromo !== null,
      blocked: {
        bribe: game.cannotStart(actor, 'bribe'),
        offer: game.cannotStart(actor, 'offer'),
        donate: game.cannotStart(actor, 'donate'),
        break: game.cannotStart(actor, 'break'),
        rage: game.cannotStart(actor, 'rage'),
      },
      message: this.message,
      rotate: this.save.rotate,
    });
  }
}
