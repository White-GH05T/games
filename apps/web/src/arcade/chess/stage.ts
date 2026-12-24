import { Engine } from '@babylonjs/core/Engines/engine';
import { ChessScene } from './scene';

/** The 3D board on a canvas: draws it when needed and keeps it fitted to the page. */
export class ChessStage {
  readonly view: ChessScene;
  private readonly engine: Engine;
  private readonly resizeObserver: ResizeObserver;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    /** `again` marks the second half of a double tap on one square. */
    onTap: (sq: number, again: boolean) => void,
  ) {
    this.engine = new Engine(canvas, true, { stencil: false, preserveDrawingBuffer: false }, false);
    this.engine.setHardwareScalingLevel(1 / Math.min(window.devicePixelRatio || 1, 2));
    this.view = new ChessScene(this.engine, onTap);
    this.fit();
    this.resizeObserver = new ResizeObserver(() => {
      this.engine.resize();
      this.fit();
    });
    this.resizeObserver.observe(canvas);
    this.engine.runRenderLoop(() => this.view.draw());
    // The browser may have dropped the picture, or the wheel or arrow keys may move the camera.
    this.engine.onContextRestoredObservable.add(this.view.wake);
    document.addEventListener('visibilitychange', this.view.wake);
    canvas.addEventListener('keydown', this.view.wake);
    canvas.addEventListener('wheel', this.view.wake, { passive: true });
  }

  private fit() {
    this.view.fit(this.canvas.clientWidth / Math.max(1, this.canvas.clientHeight));
  }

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
