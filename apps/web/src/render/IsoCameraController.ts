import { ArcRotateCamera } from '@babylonjs/core/Cameras/arcRotateCamera';
import { Camera } from '@babylonjs/core/Cameras/camera';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { Scene } from '@babylonjs/core/scene';
import {
  CAMERA_FOV,
  clampToBounds,
  DEFAULT_RADIUS,
  DRAG_ROTATE_PER_PX,
  edgeScrollInput,
  INITIAL_ALPHA,
  ISO_BETA,
  MAX_RADIUS,
  ORTHO_DISTANCE,
  orthoHalfHeight,
  panOffset,
  panSpeedFor,
  ROTATION_STEP,
  zoomRadius,
  damp,
  type Bounds,
} from './cameraMath';

export type CameraProjection = 'orthographic' | 'perspective';

export interface CameraInputSettings {
  panSpeed: number;
  zoomSpeed: number;
  edgeScrolling: boolean;
  /** Orthographic (true isometric look, the default) or perspective. */
  cameraProjection?: CameraProjection;
}

export interface IsoCameraOptions {
  bounds: Bounds;
  /** Initial focus point on the ground plane. */
  focus: { x: number; z: number };
  /** Ground height under a point, so the camera orbits the visible surface. */
  heightAt: (x: number, z: number) => number;
  settings: () => CameraInputSettings;
}

const PAN_KEYS: Record<string, readonly [number, number]> = {
  KeyW: [0, 1],
  ArrowUp: [0, 1],
  KeyS: [0, -1],
  ArrowDown: [0, -1],
  KeyA: [-1, 0],
  ArrowLeft: [-1, 0],
  KeyD: [1, 0],
  ArrowRight: [1, 0],
};

const isTypingTarget = (target: EventTarget | null): boolean =>
  target instanceof HTMLElement &&
  (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName));

/**
 * Isometric strategy camera: orthographic by default (perspective optional), locked
 * 42° pitch, 90° rotation steps (Q / E) or free rotation (middle-drag), smooth zoom,
 * keyboard / edge / right-drag panning, clamped to the map. Replaces Babylon's default
 * camera inputs.
 *
 * Zoom is kept as a "radius": the distance a perspective camera would sit from its focus.
 * In orthographic mode the camera stays far away and the radius sizes the view instead,
 * so both projections frame the same ground at the same zoom.
 */
export class IsoCameraController {
  readonly camera: ArcRotateCamera;
  private targetAlpha = INITIAL_ALPHA;
  private targetRadius = DEFAULT_RADIUS;
  private zoom = DEFAULT_RADIUS;
  private focus: { x: number; z: number };
  private readonly pressed = new Set<string>();
  private pointer: { x: number; y: number } | null = null;
  private drag: { x: number; y: number } | null = null;
  private spin: { x: number } | null = null;
  private readonly cleanup: (() => void)[] = [];

  private readonly bounds: Bounds;
  private readonly settings: () => CameraInputSettings;
  private readonly heightAt: (x: number, z: number) => number;

  constructor(
    scene: Scene,
    private readonly canvas: HTMLCanvasElement,
    options: IsoCameraOptions,
  ) {
    this.bounds = options.bounds;
    this.settings = options.settings;
    this.heightAt = options.heightAt;
    this.focus = clampToBounds(options.focus, this.bounds);
    this.camera = new ArcRotateCamera(
      'iso-camera',
      INITIAL_ALPHA,
      ISO_BETA,
      DEFAULT_RADIUS,
      new Vector3(this.focus.x, this.heightAt(this.focus.x, this.focus.z), this.focus.z),
      scene,
    );
    this.camera.inputs.clear();
    this.camera.fov = CAMERA_FOV;
    this.camera.minZ = 1;
    this.camera.maxZ = Math.max(MAX_RADIUS, ORTHO_DISTANCE) * 4;
    this.bindInputs();
    this.applyProjection();
  }

  /** Current zoom as a perspective-equivalent distance from the focus (world units). */
  get viewRadius(): number {
    return this.zoom;
  }

  get projection(): CameraProjection {
    return this.settings().cameraProjection ?? 'orthographic';
  }

  /** Moves the camera focus to a ground position (smoothly). */
  focusOn(x: number, z: number): void {
    this.focus = clampToBounds({ x, z }, this.bounds);
  }

  /** Rotates the view by one 90° step (1 = clockwise). */
  rotate(direction: 1 | -1): void {
    this.targetAlpha += direction * ROTATION_STEP;
  }

  /** Advances smoothing and applies held inputs. Call once per rendered frame. */
  update(dtSeconds: number): void {
    const dt = Math.min(dtSeconds, 0.1);
    const settings = this.settings();
    let inputX = 0;
    let inputY = 0;
    for (const code of this.pressed) {
      const dir = PAN_KEYS[code];
      if (dir) {
        inputX += dir[0];
        inputY += dir[1];
      }
    }
    if (settings.edgeScrolling && this.pointer && !this.drag) {
      const edge = edgeScrollInput(
        this.pointer.x,
        this.pointer.y,
        this.canvas.clientWidth,
        this.canvas.clientHeight,
      );
      inputX += edge.x;
      inputY += edge.y;
    }
    if (inputX !== 0 || inputY !== 0) {
      const length = Math.hypot(inputX, inputY);
      const speed = panSpeedFor(this.zoom, settings.panSpeed) * dt;
      const offset = panOffset(
        this.camera.alpha,
        (inputX / length) * speed,
        (inputY / length) * speed,
      );
      this.moveFocus(offset.x, offset.z);
    }

    this.camera.alpha = damp(this.camera.alpha, this.targetAlpha, 12, dt);
    this.zoom = damp(this.zoom, this.targetRadius, 14, dt);
    this.applyProjection();
    const target = this.camera.target;
    target.x = damp(target.x, this.focus.x, 16, dt);
    target.z = damp(target.z, this.focus.z, 16, dt);
    target.y = damp(target.y, this.heightAt(target.x, target.z), 8, dt);
    this.camera.target = target;
  }

  dispose(): void {
    for (const fn of this.cleanup) fn();
    this.cleanup.length = 0;
    this.camera.dispose();
  }

  /** Places the camera for the projection in use and the current zoom. */
  private applyProjection(): void {
    const camera = this.camera;
    if (this.projection === 'orthographic') {
      camera.mode = Camera.ORTHOGRAPHIC_CAMERA;
      camera.radius = ORTHO_DISTANCE;
      const half = orthoHalfHeight(this.zoom, camera.fov);
      const aspect = this.canvas.clientWidth / Math.max(1, this.canvas.clientHeight) || 1;
      camera.orthoTop = half;
      camera.orthoBottom = -half;
      camera.orthoLeft = -half * aspect;
      camera.orthoRight = half * aspect;
    } else {
      camera.mode = Camera.PERSPECTIVE_CAMERA;
      camera.radius = this.zoom;
    }
  }

  private moveFocus(dx: number, dz: number): void {
    this.focus = clampToBounds({ x: this.focus.x + dx, z: this.focus.z + dz }, this.bounds);
  }

  private listen<K extends keyof WindowEventMap>(
    target: Window,
    type: K,
    handler: (e: WindowEventMap[K]) => void,
    options?: AddEventListenerOptions,
  ): void;
  private listen<K extends keyof HTMLElementEventMap>(
    target: HTMLElement,
    type: K,
    handler: (e: HTMLElementEventMap[K]) => void,
    options?: AddEventListenerOptions,
  ): void;
  private listen(
    target: Window | HTMLElement,
    type: string,
    handler: (e: Event) => void,
    options?: AddEventListenerOptions,
  ): void {
    target.addEventListener(type, handler, options);
    this.cleanup.push(() => target.removeEventListener(type, handler, options));
  }

  private bindInputs(): void {
    this.listen(window, 'keydown', (e) => {
      if (isTypingTarget(e.target) || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.code === 'KeyQ') this.rotate(-1);
      else if (e.code === 'KeyE') this.rotate(1);
      else if (e.code in PAN_KEYS) {
        this.pressed.add(e.code);
        e.preventDefault();
      }
    });
    this.listen(window, 'keyup', (e) => this.pressed.delete(e.code));
    this.listen(window, 'blur', () => {
      this.pressed.clear();
      this.drag = null;
      this.spin = null;
    });

    this.listen(
      this.canvas,
      'wheel',
      (e) => {
        e.preventDefault();
        const deltaY = e.deltaMode === 1 ? e.deltaY * 33 : e.deltaY;
        this.targetRadius = zoomRadius(this.targetRadius, deltaY, this.settings().zoomSpeed);
      },
      { passive: false },
    );
    this.listen(this.canvas, 'contextmenu', (e) => e.preventDefault());
    this.listen(this.canvas, 'pointerdown', (e) => {
      // Right button pans, middle button rotates; left button is reserved for selection
      // and building.
      if (e.button === 2) {
        this.drag = { x: e.clientX, y: e.clientY };
        this.canvas.setPointerCapture(e.pointerId);
      } else if (e.button === 1) {
        e.preventDefault();
        this.spin = { x: e.clientX };
        this.canvas.setPointerCapture(e.pointerId);
      }
    });
    this.listen(this.canvas, 'pointermove', (e) => {
      const rect = this.canvas.getBoundingClientRect();
      this.pointer = { x: e.clientX - rect.left, y: e.clientY - rect.top };
      if (this.spin) {
        this.targetAlpha -= (e.clientX - this.spin.x) * DRAG_ROTATE_PER_PX;
        this.spin = { x: e.clientX };
        return;
      }
      if (!this.drag) return;
      const dx = e.clientX - this.drag.x;
      const dy = e.clientY - this.drag.y;
      this.drag = { x: e.clientX, y: e.clientY };
      // World units per pixel at the focus distance; vertical motion is foreshortened.
      const worldPerPixel =
        (2 * orthoHalfHeight(this.zoom, this.camera.fov)) / Math.max(1, this.canvas.clientHeight);
      const offset = panOffset(
        this.camera.alpha,
        -dx * worldPerPixel,
        (dy * worldPerPixel) / Math.cos(ISO_BETA),
      );
      this.moveFocus(offset.x, offset.z);
    });
    const endDrag = (e: PointerEvent) => {
      if ((this.drag || this.spin) && this.canvas.hasPointerCapture(e.pointerId)) {
        this.canvas.releasePointerCapture(e.pointerId);
      }
      this.drag = null;
      this.spin = null;
    };
    // Middle-click would otherwise start the browser's autoscroll.
    this.listen(this.canvas, 'mousedown', (e) => {
      if (e.button === 1) e.preventDefault();
    });
    this.listen(this.canvas, 'pointerup', endDrag);
    this.listen(this.canvas, 'pointercancel', endDrag);
    this.listen(this.canvas, 'pointerleave', () => {
      this.pointer = null;
    });
  }
}
