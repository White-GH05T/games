import { Engine } from '@babylonjs/core/Engines/engine';
import { TableMap } from './map';
import { loadSave, writeSave, type PinballMode, type PinballSave } from './meta';
import type { PinballTable, TableView } from './online';
import { PinballScene } from './scene';
import { BALLS, Pinball, type Level, type PinballEvent, type Progress } from './sim';

export type PinballPhase = 'setup' | 'playing' | 'over';

export interface PinballHud {
  phase: PinballPhase;
  save: PinballSave;
  mode: PinballMode;
  level: Level;
  /** Whose ball it is in a 2-player game. */
  turn: 0 | 1;
  /** This player (or Player 1) first, then the friend (or Player 2). */
  scores: [number, number];
  /** The ball each is playing, from 1; one more than there are once all are lost. */
  balls: [number, number];
  /** The ball is on the plunger. */
  waiting: boolean;
  message: string;
  /** Bumps whenever `message` changes, so the UI can replay its animation. */
  messageId: number;
  /** The message is worth celebrating. */
  big: boolean;
  /** The solo game that just ended beat this device's best score. */
  record: boolean;
}

const LAUNCH = 'Hold to pull the plunger, let go to launch.';
/** How long the bonus stays on show before the next ball. */
const BETWEEN = 1.8;
/** How often a friend is shown this table. */
const VIEW_MS = 150;
const HUD_MS = 70;

const points = (n: number) => n.toLocaleString('en-US');

export class PinballGame implements PinballTable {
  onBall: ((mine: Progress) => void) | null = null;
  onView: ((view: TableView) => void) | null = null;

  private readonly engine: Engine;
  private readonly view: PinballScene;
  private readonly save = loadSave();
  private readonly resizeObserver: ResizeObserver;
  private phase: PinballPhase = 'setup';
  private mode: PinballMode;
  private level: Level;
  /** One table each; the second is only used by 2 players on one device. */
  private tables: Pinball[];
  private turn: 0 | 1 = 0;
  private friend: TableView | null = null;
  private map: TableMap | null = null;
  private wait = 0;
  private message = '';
  private messageId = 0;
  private big = false;
  private record = false;
  private viewAt = 0;
  private viewSent = '';
  private hudAt = 0;
  private hudSent = '';

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly onHud: (hud: PinballHud) => void,
  ) {
    this.engine = new Engine(canvas, true, { stencil: false, preserveDrawingBuffer: false }, false);
    this.engine.setHardwareScalingLevel(1 / Math.min(window.devicePixelRatio || 1, 2));
    this.view = new PinballScene(this.engine);
    this.mode = this.save.mode;
    this.level = this.save.level;
    this.tables = [new Pinball(this.level)];
    this.fit();
    this.resizeObserver = new ResizeObserver(() => {
      this.engine.resize();
      this.fit();
    });
    this.resizeObserver.observe(canvas);
    this.engine.runRenderLoop(this.frame);
    this.engine.onContextRestoredObservable.add(this.view.wake);
    document.addEventListener('visibilitychange', this.view.wake);
    this.emit();
  }

  dispose() {
    this.engine.stopRenderLoop();
    this.resizeObserver.disconnect();
    document.removeEventListener('visibilitychange', this.view.wake);
    this.view.dispose();
    this.engine.dispose();
  }

  // ── Setup ──────────────────────────────────────────────────────────────────

  configure(change: Partial<Pick<PinballSave, 'mode' | 'level'>>) {
    Object.assign(this.save, change);
    writeSave(this.save);
    if (this.phase === 'setup') {
      this.mode = this.save.mode;
      this.level = this.save.level;
    }
    this.emit();
  }

  get usesOnline() {
    return this.save.mode === 'online';
  }

  /** Starts a new game with the saved setup. */
  start() {
    const { mode, level } = this.save;
    this.begin(mode, level, [
      new Pinball(level),
      ...(mode === 'local' ? [new Pinball(level)] : []),
    ]);
    this.say(mode === 'local' ? `Player 1 starts. ${LAUNCH}` : LAUNCH);
  }

  /** Back to choosing how to play. */
  setup() {
    this.phase = 'setup';
    this.mode = this.save.mode;
    this.level = this.save.level;
    this.tables = [new Pinball(this.level)];
    this.turn = 0;
    this.friend = null;
    this.say('');
  }

  private begin(mode: PinballMode, level: Level, tables: Pinball[]) {
    this.phase = 'playing';
    this.mode = mode;
    this.level = level;
    this.tables = tables;
    this.turn = 0;
    this.wait = 0;
    this.record = false;
    this.viewSent = '';
  }

  // ── Online ─────────────────────────────────────────────────────────────────

  /** Both players use the same level, so their scores can be compared. */
  startOnline(mine: Progress, theirs: Progress) {
    this.friend = { ...theirs, balls: [], flippers: [false, false] };
    this.begin('online', 'normal', [new Pinball('normal', Math.random, mine)]);
    this.say(mine.ball > BALLS ? '' : LAUNCH);
    this.finishIfDone();
  }

  friendBall(theirs: Progress) {
    if (this.mode !== 'online' || !this.friend) return;
    this.friend = { ...this.friend, ...theirs, balls: [] };
    this.finishIfDone();
    this.emit();
  }

  friendView(view: TableView) {
    if (this.mode !== 'online' || !this.friend || this.phase !== 'playing') return;
    // What was recorded when a ball was lost outranks a picture from just before.
    if (view.ball < this.friend.ball) return;
    this.friend = view;
  }

  endOnline() {
    if (this.mode === 'online' && this.phase === 'playing') this.setup();
  }

  /** Draws the friend's table on `canvas` from now on. */
  showMap(canvas: HTMLCanvasElement | null) {
    this.map = canvas ? new TableMap(canvas) : null;
  }

  // ── Controls ───────────────────────────────────────────────────────────────

  private get table(): Pinball {
    return this.tables[this.turn]!;
  }

  /** The ball is on the plunger, so a touch pulls it instead of working a flipper. */
  get waiting() {
    return this.phase === 'playing' && this.table.waiting;
  }

  press(side: 0 | 1, on: boolean) {
    if (on && this.phase !== 'playing') return;
    this.table.press(side, on);
  }

  plunge(on: boolean) {
    if (on && this.phase !== 'playing') return;
    this.table.plunge(on);
  }

  /** Lets go of everything, e.g. when the page loses the keyboard. */
  letGo() {
    for (const t of this.tables) {
      t.press(0, false);
      t.press(1, false);
      t.plunge(false);
    }
  }

  // ── Loop ───────────────────────────────────────────────────────────────────

  private readonly frame = () => {
    const dt = Math.min(0.05, this.engine.getDeltaTime() / 1000);
    if (this.phase === 'playing') this.advance(dt);
    this.view.show(this.table, dt);
    this.view.draw();
    this.map?.draw(this.friend, dt);
    const now = performance.now();
    this.share(now);
    if (now - this.hudAt >= HUD_MS) this.emit(now);
  };

  private advance(dt: number) {
    const table = this.table;
    table.step(dt);
    const { events } = table;
    table.events = [];
    for (const e of events) {
      this.view.flash(e);
      this.announce(e);
      if (e.t !== 'drained') continue;
      this.wait = BETWEEN;
      if (this.mode === 'online') this.onBall?.({ score: table.score, ball: table.ball });
    }
    if (this.wait <= 0) return;
    this.wait -= dt;
    if (this.wait > 0) return;
    if (this.mode === 'local') {
      const other = this.turn === 0 ? 1 : 0;
      if (this.tables[other]!.phase !== 'over') this.turn = other;
    }
    if (this.table.phase === 'over') {
      this.finishIfDone();
      return;
    }
    this.table.nextBall();
    if (this.mode === 'local') this.say(`Player ${this.turn + 1}, your ball. ${LAUNCH}`);
    else this.say(this.table.ball === BALLS ? `Last ball! ${LAUNCH}` : LAUNCH);
  }

  private finishIfDone() {
    if (this.phase !== 'playing' || this.wait > 0) return;
    if (this.tables.some((t) => t.phase !== 'over')) return;
    if (this.mode === 'online' && this.friend && this.friend.ball <= BALLS) return;
    this.phase = 'over';
    if (this.mode === 'solo') {
      const { best } = this.save;
      this.record = this.table.score > best[this.level];
      if (this.record) {
        best[this.level] = this.table.score;
        writeSave(this.save);
      }
    }
    this.emit();
  }

  private announce(e: PinballEvent) {
    const t = this.table;
    if (e.t === 'saved') this.say('Ball saved! Keep going.', true);
    else if (e.t === 'launch')
      this.say(
        t.ball === 1 && t.score === 0 ? 'Left side: left flipper. Right side: right flipper.' : '',
      );
    else if (e.t === 'drained')
      this.say(e.bonus > 0 ? `Ball lost. Bonus +${points(e.bonus)}` : 'Ball lost.');
    else if (e.t === 'award') {
      const p = `+${points(e.points)}`;
      switch (e.name) {
        case 'jackpot':
          return this.say(`JACKPOT! ${p}`, true);
        case 'multiball':
          return this.say('MULTIBALL! Arrows pay jackpots.', true);
        case 'storm':
          return this.say(t.eyeLit ? `STORM ${p}. Hit the eye for multiball!` : `STORM ${p}`, true);
        case 'sky':
          return this.say(`SKY ${p}. Bonus is now ${t.multiplier}x`, true);
        case 'charged':
          return this.say(`Bumpers pay ${t.charge}x! ${p}`, true);
        case 'orbit':
          return this.say(`Orbit ${p}`);
        case 'eye':
          return this.say(`Eye of the storm ${p}`);
      }
    }
  }

  private say(text: string, big = false) {
    this.message = text;
    this.big = big;
    this.messageId++;
    this.emit();
  }

  private share(now: number) {
    if (this.mode !== 'online' || this.phase !== 'playing' || now - this.viewAt < VIEW_MS) return;
    const t = this.table;
    if (t.phase === 'over') return;
    const view: TableView = {
      score: t.score,
      ball: t.ball,
      balls: t.balls.map((b) => ({ x: Math.round(b.x), y: Math.round(b.y) })),
      flippers: [t.flippers[0].on, t.flippers[1].on],
    };
    const text = JSON.stringify(view);
    if (text === this.viewSent) return;
    this.viewSent = text;
    this.viewAt = now;
    this.onView?.(view);
  }

  private fit() {
    this.view.fit(this.canvas.clientWidth / Math.max(1, this.canvas.clientHeight));
  }

  private emit(now = performance.now()) {
    this.hudAt = now;
    const [mine, other] = this.tables;
    const hud: PinballHud = {
      phase: this.phase,
      save: { ...this.save, best: { ...this.save.best } },
      mode: this.mode,
      level: this.level,
      turn: this.turn,
      scores: [mine!.score, this.friend?.score ?? other?.score ?? 0],
      balls: [mine!.ball, this.friend?.ball ?? other?.ball ?? 1],
      waiting: this.waiting,
      message: this.message,
      messageId: this.messageId,
      big: this.big,
      record: this.record,
    };
    const text = JSON.stringify(hud);
    if (text === this.hudSent) return;
    this.hudSent = text;
    this.onHud(hud);
  }
}
