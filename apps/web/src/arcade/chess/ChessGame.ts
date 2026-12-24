import { Engine } from '@babylonjs/core/Engines/engine';
import { chooseMove, LEVEL_INFO, type Choice, type Level } from './ai';
import { loadSave, writeSave, type ChessSave, type Opponent, type SidePick } from './meta';
import { Chess, QUEEN, typeOf, type Color, type Move, type PieceType, type Status } from './rules';
import { ChessScene } from './scene';

export type ChessPhase = 'setup' | 'playing' | 'over';

export interface ChessHud {
  phase: ChessPhase;
  save: ChessSave;
  opponent: Opponent;
  level: Level;
  /** This player's colour against the computer or online (white in 2-player games). */
  human: Color;
  turn: Color;
  check: boolean;
  thinking: boolean;
  /** Waiting for the player to pick what a pawn becomes. */
  promoting: boolean;
  status: Status;
  /** Who won, or null for a draw or an unfinished game. */
  winner: Color | null;
  resigned: boolean;
  moves: string[];
  /** Pieces each side has taken from the other. */
  taken: Record<Color, PieceType[]>;
  canUndo: boolean;
  /** Crowns won by the game that just ended. */
  earned: number;
}

const ORDER: Record<PieceType, number> = { q: 0, r: 1, b: 2, n: 3, p: 4, k: 5 };

export class ChessGame {
  private readonly engine: Engine;
  private readonly view: ChessScene;
  private chess = new Chess();
  private phase: ChessPhase = 'setup';
  private save = loadSave();
  private human: Color = 'w';
  private opponent: Opponent;
  private level: Level;
  private selected = -1;
  private pendingPromo: { from: number; to: number } | null = null;
  private thinking = false;
  private request = 0;
  private sans: string[] = [];
  private resigned: Color | null = null;
  private earned = 0;
  private worker: Worker | null = null;
  /** Online: tells the other device about a move made here. */
  onMove: ((from: number, to: number, promo: number) => void) | null = null;
  private readonly resizeObserver: ResizeObserver;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly onHud: (hud: ChessHud) => void,
  ) {
    this.engine = new Engine(canvas, true, { stencil: false, preserveDrawingBuffer: false }, false);
    this.engine.setHardwareScalingLevel(1 / Math.min(window.devicePixelRatio || 1, 2));
    this.view = new ChessScene(this.engine, (sq) => this.tap(sq));
    this.opponent = this.save.opponent;
    this.level = this.save.level;
    this.view.setPosition(this.chess.board);
    this.view.fit(canvas.clientWidth / Math.max(1, canvas.clientHeight));
    try {
      this.worker = new Worker(new URL('./ai.worker.ts', import.meta.url), { type: 'module' });
      this.worker.onmessage = (e: MessageEvent<{ id: number; move: Choice | null }>) =>
        this.onComputerMove(e.data.id, e.data.move);
    } catch {
      this.worker = null;
    }
    this.resizeObserver = new ResizeObserver(() => {
      this.engine.resize();
      this.view.fit(canvas.clientWidth / Math.max(1, canvas.clientHeight));
    });
    this.resizeObserver.observe(canvas);
    this.engine.runRenderLoop(() => this.view.draw());
    // The browser may have dropped the picture, or the wheel or arrow keys may move the camera.
    this.engine.onContextRestoredObservable.add(this.view.wake);
    document.addEventListener('visibilitychange', this.view.wake);
    canvas.addEventListener('keydown', this.view.wake);
    canvas.addEventListener('wheel', this.view.wake, { passive: true });
    this.emit();
  }

  dispose() {
    this.request++;
    this.worker?.terminate();
    this.engine.stopRenderLoop();
    this.resizeObserver.disconnect();
    document.removeEventListener('visibilitychange', this.view.wake);
    this.canvas.removeEventListener('keydown', this.view.wake);
    this.canvas.removeEventListener('wheel', this.view.wake);
    this.view.dispose();
    this.engine.dispose();
  }

  // ── Setup ──────────────────────────────────────────────────────────────────

  configure(change: Partial<Pick<ChessSave, 'opponent' | 'level' | 'side' | 'rotate'>>) {
    Object.assign(this.save, change);
    writeSave(this.save);
    if (change.rotate !== undefined && this.phase === 'playing' && this.opponent === 'local')
      this.view.face(this.save.rotate ? this.chess.turn : 'w');
    this.emit();
  }

  /** The saved setup is for online play. */
  get usesOnline() {
    return this.save.opponent === 'online';
  }

  /** Starts a new game with the saved setup. */
  start() {
    const side: SidePick = this.save.side;
    const human =
      this.save.opponent === 'local'
        ? 'w'
        : side === 'random'
          ? Math.random() < 0.5
            ? 'w'
            : 'b'
          : side;
    this.begin(this.save.opponent, human);
  }

  /** Starts a game against another device, which reports its moves to `remoteMove`. */
  startOnline(human: Color) {
    this.begin('online', human);
  }

  private begin(opponent: Opponent, human: Color) {
    this.request++;
    this.chess = new Chess();
    this.opponent = opponent;
    this.level = this.save.level;
    this.human = human;
    this.phase = 'playing';
    this.selected = -1;
    this.pendingPromo = null;
    this.thinking = false;
    this.sans = [];
    this.resigned = null;
    this.earned = 0;
    this.view.setPosition(this.chess.board);
    this.view.face(this.human, true);
    this.refresh();
    this.maybeComputer();
  }

  /** Back to the setup screen. */
  setup() {
    this.request++;
    this.thinking = false;
    this.phase = 'setup';
    this.selected = -1;
    this.pendingPromo = null;
    this.refresh();
  }

  // ── Play ───────────────────────────────────────────────────────────────────

  private humanToMove() {
    return this.opponent === 'local' || this.chess.turn === this.human;
  }

  /** A square was tapped on the board. */
  tap(sq: number) {
    if (this.phase !== 'playing' || this.thinking || this.pendingPromo || !this.humanToMove())
      return;
    const piece = this.chess.board[sq]!;
    if (this.selected >= 0) {
      const m = this.chess.moves(this.selected).find((x) => x.to === sq);
      if (m) {
        if (m.promo) {
          this.pendingPromo = { from: m.from, to: m.to };
          this.emit();
          return;
        }
        this.play(m.from, m.to, 0);
        return;
      }
    }
    const own = piece !== 0 && (piece > 0 ? 'w' : 'b') === this.chess.turn;
    this.selected = own && sq !== this.selected ? sq : -1;
    this.refresh();
  }

  /** Finishes a promotion with the chosen piece (2 knight … 5 queen). */
  promote(type: number) {
    const p = this.pendingPromo;
    if (!p) return;
    this.pendingPromo = null;
    this.play(p.from, p.to, type);
  }

  cancelPromotion() {
    this.pendingPromo = null;
    this.emit();
  }

  /** A move made by someone at this device. */
  private play(from: number, to: number, promo: number) {
    if (this.commit(from, to, promo) && this.opponent === 'online') this.onMove?.(from, to, promo);
  }

  /**
   * A move from the other device. Ignored unless it is `side`'s turn and the move is legal.
   * `quiet` moves happened while this device was away; `sync` shows them all at once.
   */
  remoteMove(side: Color, from: number, to: number, promo: number, quiet = false): boolean {
    if (this.phase !== 'playing' || this.chess.turn !== side) return false;
    return this.commit(from, to, promo, quiet);
  }

  /** Shows the position reached by quiet moves. */
  sync() {
    if (this.phase === 'setup') return;
    this.view.setPosition(this.chess.board);
    this.refresh();
  }

  /** The other player is gone. A finished game stays on screen, so both can see the result. */
  endOnline() {
    if (this.opponent === 'online' && this.phase === 'playing') this.setup();
  }

  /** `side` gave up an online game. */
  remoteResign(side: Color) {
    if (this.phase !== 'playing') return;
    this.resigned = side;
    this.finish();
  }

  private commit(from: number, to: number, promo: number, quiet = false): boolean {
    const m = this.chess
      .moves(from)
      .find((x) => x.to === to && (x.promo === 0 || x.promo === (promo || QUEEN)));
    if (!m) return false;
    const san = this.chess.san(m);
    const side = this.chess.side;
    this.chess.make(m, true);
    this.sans.push(san);
    this.selected = -1;
    if (!quiet) this.view.animateMove(m, side, this.chess.board);
    this.afterMove();
    return true;
  }

  private afterMove() {
    if (this.chess.status() !== 'playing') {
      this.finish();
      return;
    }
    if (this.opponent === 'local' && this.save.rotate) this.view.face(this.chess.turn);
    this.refresh();
    this.maybeComputer();
  }

  private maybeComputer() {
    if (this.phase !== 'playing' || this.opponent !== 'cpu' || this.chess.turn === this.human)
      return;
    this.thinking = true;
    const id = ++this.request;
    const fen = this.chess.fen();
    const level = this.level;
    this.emit();
    // A short pause so the player sees their own move land first.
    setTimeout(() => {
      if (id !== this.request) return;
      if (this.worker) this.worker.postMessage({ id, fen, level });
      else this.onComputerMove(id, chooseMove(fen, level));
    }, 380);
  }

  private onComputerMove(id: number, choice: Choice | null) {
    if (id !== this.request || this.phase !== 'playing') return;
    this.thinking = false;
    if (!choice) {
      this.refresh();
      return;
    }
    this.commit(choice.from, choice.to, choice.promo);
  }

  /** Takes back the last move (and the computer's reply, so it is your turn again). */
  undo() {
    if (!this.canUndo()) return;
    this.request++;
    this.thinking = false;
    this.pendingPromo = null;
    const plies = this.opponent === 'cpu' ? (this.chess.turn === this.human ? 2 : 1) : 1;
    for (let i = 0; i < plies && this.chess.history.length > 0; i++) {
      this.chess.undo();
      this.sans.pop();
    }
    this.selected = -1;
    this.view.setPosition(this.chess.board);
    if (this.opponent === 'local' && this.save.rotate) this.view.face(this.chess.turn);
    this.refresh();
    this.maybeComputer();
  }

  /** Undo is for practice: 2-player games and Easy only, so prizes stay earned. */
  private canUndo() {
    if (this.phase !== 'playing' || this.chess.history.length === 0) return false;
    if (this.opponent === 'online') return false;
    if (this.opponent === 'local') return true;
    return this.level === 'easy' && this.chess.history.length >= (this.human === 'w' ? 1 : 2);
  }

  resign() {
    if (this.phase !== 'playing') return;
    this.request++;
    this.thinking = false;
    this.resigned = this.opponent === 'local' ? this.chess.turn : this.human;
    this.finish();
  }

  // ── Results ────────────────────────────────────────────────────────────────

  private winner(): Color | null {
    if (this.resigned) return this.resigned === 'w' ? 'b' : 'w';
    if (this.chess.status() === 'checkmate') return this.chess.turn === 'w' ? 'b' : 'w';
    return null;
  }

  private finish() {
    this.phase = 'over';
    this.selected = -1;
    this.pendingPromo = null;
    this.thinking = false;
    if (this.opponent === 'cpu') {
      const w = this.winner();
      const rec = this.save.record[this.level];
      const prize = LEVEL_INFO[this.level].prize;
      if (w === this.human) {
        rec.won++;
        this.earned = prize;
      } else if (w) {
        rec.lost++;
        this.earned = 0;
      } else {
        rec.drawn++;
        this.earned = Math.floor(prize / 3);
      }
      this.save.crowns += this.earned;
      writeSave(this.save);
    }
    this.refresh();
  }

  // ── View ───────────────────────────────────────────────────────────────────

  private refresh() {
    const targets =
      this.selected >= 0
        ? this.chess
            .moves(this.selected)
            .filter((m) => m.promo === 0 || m.promo === QUEEN)
            .map((m) => ({ sq: m.to, capture: m.captured !== 0 }))
        : [];
    const last = this.chess.history[this.chess.history.length - 1];
    this.view.setHighlights({
      selected: this.selected,
      targets,
      last: last ? [last.from, last.to] : null,
      check: this.chess.inCheck() ? this.chess.kingSquare(this.chess.side) : -1,
    });
    this.emit();
  }

  private taken(): Record<Color, PieceType[]> {
    const out: Record<Color, PieceType[]> = { w: [], b: [] };
    for (const m of this.chess.history as Move[]) {
      if (!m.captured) continue;
      out[m.piece > 0 ? 'w' : 'b'].push(typeOf(m.captured));
    }
    for (const c of ['w', 'b'] as const) out[c].sort((a, b) => ORDER[a] - ORDER[b]);
    return out;
  }

  private emit() {
    const status = this.chess.status();
    this.onHud({
      phase: this.phase,
      save: { ...this.save, record: structuredClone(this.save.record) },
      opponent: this.opponent,
      level: this.level,
      human: this.human,
      turn: this.chess.turn,
      check: this.chess.inCheck(),
      thinking: this.thinking,
      promoting: this.pendingPromo !== null,
      status,
      winner: this.phase === 'over' ? this.winner() : null,
      resigned: this.resigned !== null,
      moves: [...this.sans],
      taken: this.taken(),
      canUndo: this.canUndo(),
      earned: this.earned,
    });
  }
}
