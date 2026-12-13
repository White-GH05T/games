import '@babylonjs/core/Lights/Shadows/shadowGeneratorSceneComponent';
import { Ray } from '@babylonjs/core/Culling/ray.core';
import type { AbstractEngine } from '@babylonjs/core/Engines/abstractEngine';
import { DirectionalLight } from '@babylonjs/core/Lights/directionalLight';
import { HemisphericLight } from '@babylonjs/core/Lights/hemisphericLight';
import { ShadowGenerator } from '@babylonjs/core/Lights/Shadows/shadowGenerator';
import { Color3, Color4 } from '@babylonjs/core/Maths/math.color';
import { Matrix, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Scene } from '@babylonjs/core/scene';
import type { GameData, SeasonId } from '@frontier/game-data';
import { footprintSize, type World } from '@frontier/simulation';
import type { GraphicsQuality, RendererPreference } from '../state/settingsStore';
import { createEngine, type CreatedEngine } from './createEngine';
import type { Daylight } from './daylight';
import { IsoCameraController, type CameraInputSettings } from './IsoCameraController';
import { pickTile, surfaceHeightAt, type Vec3 } from './world/terrainPick';
import { BuildingsView, type GhostSpec } from './world/BuildingsView';
import { FootprintMarker, type TileRect } from './world/FootprintMarker';
import { WorldView } from './world/WorldView';

const QUALITY: Record<GraphicsQuality, { maxDpr: number; shadowMapSize: number | null }> = {
  low: { maxDpr: 1, shadowMapSize: null },
  medium: { maxDpr: 1.5, shadowMapSize: 1024 },
  high: { maxDpr: 2, shadowMapSize: 2048 },
};

/** Pointer travel (px) below which a press-release counts as a click, not a drag. */
const CLICK_SLOP_PX = 5;

export interface RendererOptions {
  renderer: RendererPreference;
  quality: GraphicsQuality;
  cameraSettings: () => CameraInputSettings;
  /** Called when the tile under the pointer changes (null when off the map). */
  onHover?: (tile: number | null) => void;
  /**
   * Called when the player clicks (without dragging). `tile` is null off the map;
   * `secondary` is a right click; `shift` whether Shift was held.
   */
  onClick?: (click: { tile: number | null; secondary: boolean; shift: boolean }) => void;
}

/** Ground-plane polygon covered by the view, in tile coordinates (for the minimap). */
export type ViewFootprint = readonly { x: number; z: number }[];

/**
 * Owns the Babylon engine, scene, camera, lighting and the world view. Reads game state
 * through the callbacks it is given; never decides game outcomes.
 */
export class GameRenderer {
  readonly camera: IsoCameraController;
  readonly worldView: WorldView;
  readonly buildingsView: BuildingsView;
  /** Hover and selection outline. */
  private readonly marker: FootprintMarker;
  /** Footprint of a building being placed. */
  private readonly placementMarker: FootprintMarker;
  private readonly sun: DirectionalLight;
  private readonly ambient: HemisphericLight;
  private shadows: ShadowGenerator | null = null;
  private readonly onResize = () => this.engine.resize();
  private readonly cleanup: (() => void)[] = [];
  private pointer: { x: number; y: number } | null = null;
  private press: { x: number; y: number; button: number } | null = null;
  private hovered: number | null = null;
  private disposed = false;

  private constructor(
    private readonly created: CreatedEngine,
    readonly scene: Scene,
    private readonly canvas: HTMLCanvasElement,
    private readonly world: World,
    private readonly data: GameData,
    private readonly options: RendererOptions,
  ) {
    const size = world.size;
    this.camera = new IsoCameraController(scene, canvas, {
      bounds: { minX: 0, maxX: size, minZ: 0, maxZ: size },
      focus: { x: world.start.x + 0.5, z: world.start.z + 0.5 },
      heightAt: (x, z) => surfaceHeightAt(world, x, z),
      settings: options.cameraSettings,
    });

    this.ambient = new HemisphericLight('ambient', new Vector3(0, 1, 0), scene);
    this.sun = new DirectionalLight('sun', new Vector3(-0.5, -1, 0.3), scene);
    this.sun.shadowMinZ = 1;
    this.sun.shadowMaxZ = 400;
    this.worldView = new WorldView(scene, world, data);
    this.buildingsView = new BuildingsView(scene, world, data);
    this.marker = new FootprintMarker(scene, world, 'marker');
    this.placementMarker = new FootprintMarker(scene, world, 'placement-marker');
    this.setQuality(options.quality);
    window.addEventListener('resize', this.onResize);
    this.bindPointer();
  }

  static async create(
    canvas: HTMLCanvasElement,
    world: World,
    data: GameData,
    options: RendererOptions,
  ): Promise<GameRenderer> {
    const created = await createEngine(canvas, options.renderer, options.quality !== 'low');
    const scene = new Scene(created.engine);
    scene.skipPointerMovePicking = true;
    scene.clearColor = new Color4(0.06, 0.08, 0.1, 1);
    return new GameRenderer(created, scene, canvas, world, data, options);
  }

  get engine(): AbstractEngine {
    return this.created.engine;
  }

  get backendName(): CreatedEngine['name'] {
    return this.created.name;
  }

  /** Starts the render loop; `beforeFrame` runs once per frame with the frame time in seconds. */
  start(beforeFrame: (dtSeconds: number) => void): void {
    this.engine.runRenderLoop(() => {
      const dt = this.engine.getDeltaTime() / 1000;
      beforeFrame(dt);
      this.camera.update(dt);
      this.followShadows();
      this.worldView.update(dt);
      this.updateHover();
      this.scene.render();
    });
  }

  applyDaylight(light: Daylight): void {
    const d = light.lightDirection;
    this.sun.direction.set(d.x, d.y, d.z);
    this.sun.intensity = light.lightIntensity;
    this.sun.diffuse.set(...light.lightColor);
    this.ambient.intensity = light.ambientIntensity;
    this.ambient.diffuse.set(...light.skyColor);
    this.ambient.groundColor.set(...light.groundColor);
    const [r, g, b] = light.skyColor;
    this.scene.clearColor = new Color4(r * 0.55, g * 0.55, b * 0.6, 1);
  }

  setSeason(season: SeasonId): void {
    this.worldView.setSeason(season);
  }

  /** Outlines a hovered or selected area (null hides the outline). */
  setMarker(rect: TileRect | null, tone: 'hover' | 'select' = 'hover', building = false): void {
    this.marker.show(rect, tone, building);
  }

  /** Shows where a building would go, and whether it may (null hides the preview). */
  setPlacementPreview(preview: GhostSpec | null): void {
    this.buildingsView.setGhost(preview);
    if (!preview) {
      this.placementMarker.show(null);
      return;
    }
    const { w, d } = footprintSize(this.data.buildings[preview.type], preview.rotation);
    this.placementMarker.show(
      { x: preview.x, z: preview.z, w, d },
      preview.valid ? 'valid' : 'invalid',
    );
  }

  /** Ground area visible on screen, as tile coordinates, clockwise from bottom-left. */
  viewFootprint(): ViewFootprint {
    const w = this.canvas.clientWidth;
    const h = this.canvas.clientHeight;
    const planeY = this.camera.camera.target.y;
    const points: { x: number; z: number }[] = [];
    for (const [sx, sy] of [
      [0, h],
      [0, 0],
      [w, 0],
      [w, h],
    ] as const) {
      const ray = this.rayAt(sx, sy);
      const dy = ray.direction.y;
      // Rays above the horizon would not meet the plane; clamp their reach.
      const t = dy < -1e-3 ? (planeY - ray.origin.y) / dy : this.camera.camera.radius * 4;
      points.push({ x: ray.origin.x + ray.direction.x * t, z: ray.origin.z + ray.direction.z * t });
    }
    return points;
  }

  /** Applies a graphics quality level live (render resolution and shadows). */
  setQuality(quality: GraphicsQuality): void {
    const { maxDpr, shadowMapSize } = QUALITY[quality];
    const dpr = Math.min(window.devicePixelRatio || 1, maxDpr);
    this.engine.setHardwareScalingLevel(1 / dpr);

    this.shadows?.dispose();
    this.shadows = null;
    if (shadowMapSize) {
      const shadows = new ShadowGenerator(shadowMapSize, this.sun);
      shadows.usePercentageCloserFiltering = true;
      shadows.bias = 0.004;
      shadows.normalBias = 0.02;
      for (const mesh of this.worldView.casters) shadows.addShadowCaster(mesh, false);
      this.shadows = shadows;
    }
    this.buildingsView.setShadowGenerator(this.shadows);
    this.sun.shadowEnabled = shadowMapSize !== null;
    this.sun.specular = Color3.Black();
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    window.removeEventListener('resize', this.onResize);
    for (const fn of this.cleanup) fn();
    this.engine.stopRenderLoop();
    this.camera.dispose();
    this.shadows?.dispose();
    this.marker.dispose();
    this.placementMarker.dispose();
    this.buildingsView.dispose();
    this.worldView.dispose();
    this.scene.dispose();
    this.engine.dispose();
  }

  /** Keeps the shadow map's fixed-size frustum centred on what the camera is looking at. */
  private followShadows(): void {
    if (!this.shadows) return;
    const target = this.camera.camera.target;
    const dir = this.sun.direction;
    const len = dir.length() || 1;
    const distance = 150;
    this.sun.position.set(
      target.x - (dir.x / len) * distance,
      target.y - (dir.y / len) * distance,
      target.z - (dir.z / len) * distance,
    );
    this.sun.shadowFrustumSize = Math.max(40, this.camera.camera.radius * 1.6);
  }

  private rayAt(cssX: number, cssY: number): { origin: Vec3; direction: Vec3 } {
    const scaleX = this.engine.getRenderWidth() / Math.max(1, this.canvas.clientWidth);
    const scaleY = this.engine.getRenderHeight() / Math.max(1, this.canvas.clientHeight);
    const ray = Ray.CreateNew(
      cssX * scaleX,
      cssY * scaleY,
      this.engine.getRenderWidth(),
      this.engine.getRenderHeight(),
      Matrix.IdentityReadOnly,
      this.camera.camera.getViewMatrix(),
      this.camera.camera.getProjectionMatrix(),
    );
    return { origin: ray.origin, direction: ray.direction };
  }

  private tileAt(cssX: number, cssY: number): number | null {
    const ray = this.rayAt(cssX, cssY);
    return pickTile(this.world, ray.origin, ray.direction);
  }

  private updateHover(): void {
    const tile = this.pointer ? this.tileAt(this.pointer.x, this.pointer.y) : null;
    if (tile === this.hovered) return;
    this.hovered = tile;
    this.options.onHover?.(tile);
  }

  private bindPointer(): void {
    const on = <K extends keyof HTMLElementEventMap>(
      type: K,
      handler: (e: HTMLElementEventMap[K]) => void,
    ) => {
      this.canvas.addEventListener(type, handler);
      this.cleanup.push(() => this.canvas.removeEventListener(type, handler));
    };
    const local = (e: PointerEvent) => {
      const rect = this.canvas.getBoundingClientRect();
      return { x: e.clientX - rect.left, y: e.clientY - rect.top };
    };
    on('pointermove', (e) => {
      this.pointer = local(e);
    });
    on('pointerleave', () => {
      this.pointer = null;
    });
    on('pointerdown', (e) => {
      if (e.button === 0 || e.button === 2) this.press = { ...local(e), button: e.button };
    });
    on('pointerup', (e) => {
      const press = this.press;
      if (!press || e.button !== press.button) return;
      const p = local(e);
      const moved = Math.hypot(p.x - press.x, p.y - press.y);
      this.press = null;
      // A drag (right button pans the camera) is not a click.
      if (moved > CLICK_SLOP_PX) return;
      this.options.onClick?.({
        tile: this.tileAt(p.x, p.y),
        secondary: press.button === 2,
        shift: e.shiftKey,
      });
    });
  }
}
