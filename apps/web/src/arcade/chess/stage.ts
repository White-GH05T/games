import { Engine } from '@babylonjs/core/Engines/engine';
import { ChessScene } from './scene';

/** The 3D board on a canvas: draws it when needed and keeps it fitted to the page. */
export class ChessStage {
  readonly view: ChessScene;
  private readonly engine: Engine;
  private readonly resizeObserver: ResizeObserver;
  private size = { width: -1, height: -1 };

  constructor(
    private readonly canvas: HTMLCanvasElement,
    /** `again` marks the second half of a double tap on one square. */
    onTap: (sq: number, again: boolean) => void,
  ) {
    this.engine = new Engine(canvas, true, { stencil: false, preserveDrawingBuffer: false }, false);
    this.engine.setHardwareScalingLevel(1 / Math.min(window.devicePixelRatio || 1, 2));
    this.view = new ChessScene(this.engine, onTap, this.fit);
    this.fit();
    this.resizeObserver = new ResizeObserver(this.fit);
    this.resizeObserver.observe(canvas);
    this.engine.runRenderLoop(() => this.view.draw());
    // The browser may have dropped the picture, or the wheel or arrow keys may move the camera.
    this.engine.onContextRestoredObservable.add(this.view.wake);
    document.addEventListener('visibilitychange', this.view.wake);
    canvas.addEventListener('keydown', this.view.wake);
    canvas.addEventListener('wheel', this.view.wake, { passive: true });
  }

  /** Fits the board to the canvas if that has a new size on the page. */
  private readonly fit = () => {
    const { clientWidth: width, clientHeight: height } = this.canvas;
    if (width === this.size.width && height === this.size.height) return;
    this.size = { width, height };
    this.engine.resize();
    this.view.fit(width / Math.max(1, height));
  };

  dispose() {
    this.engine.stopRenderLoop();
    this.resizeObserver.disconnect();
    document.removeEventListener('visibilitychange', this.view.wake);
    this.canvas.removeEventListener('keydown', this.view.wake);
    this.canvas.removeEventListener('wheel', this.view.wake);
    this.view.dispose();
    this.engine.dispose();
  }
}
