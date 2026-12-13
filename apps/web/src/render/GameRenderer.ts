import '@babylonjs/core/Lights/Shadows/shadowGeneratorSceneComponent';
import type { AbstractEngine } from '@babylonjs/core/Engines/abstractEngine';
import { DirectionalLight } from '@babylonjs/core/Lights/directionalLight';
import { HemisphericLight } from '@babylonjs/core/Lights/hemisphericLight';
import { ShadowGenerator } from '@babylonjs/core/Lights/Shadows/shadowGenerator';
import { Color3, Color4 } from '@babylonjs/core/Maths/math.color';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import { Scene } from '@babylonjs/core/scene';
import type { GraphicsQuality, RendererPreference } from '../state/settingsStore';
import { createEngine, type CreatedEngine } from './createEngine';
import type { Daylight } from './daylight';
import { createDebugGround } from './debugGround';
import { IsoCameraController, type CameraInputSettings } from './IsoCameraController';

/** Phase 1 map extent in tiles (1 world unit = 1 tile). Phase 2 takes this from world gen. */
export const DEBUG_MAP_SIZE = 128;

const QUALITY: Record<GraphicsQuality, { maxDpr: number; shadowMapSize: number | null }> = {
  low: { maxDpr: 1, shadowMapSize: null },
  medium: { maxDpr: 1.5, shadowMapSize: 1024 },
  high: { maxDpr: 2, shadowMapSize: 2048 },
};

export interface RendererOptions {
  renderer: RendererPreference;
  quality: GraphicsQuality;
  cameraSettings: () => CameraInputSettings;
}

/**
 * Owns the Babylon engine, scene, camera and lighting. Reads game state through the
 * callbacks it is given; never decides game outcomes.
 */
export class GameRenderer {
  readonly camera: IsoCameraController;
  private readonly sun: DirectionalLight;
  private readonly ambient: HemisphericLight;
  private shadows: ShadowGenerator | null = null;
  private readonly casters: Mesh[];
  private readonly onResize = () => this.engine.resize();
  private disposed = false;

  private constructor(
    private readonly created: CreatedEngine,
    readonly scene: Scene,
    canvas: HTMLCanvasElement,
    options: RendererOptions,
  ) {
    const size = DEBUG_MAP_SIZE;
    this.camera = new IsoCameraController(
      scene,
      canvas,
      { minX: 0, maxX: size, minZ: 0, maxZ: size },
      options.cameraSettings,
    );

    this.ambient = new HemisphericLight('ambient', new Vector3(0, 1, 0), scene);
    this.sun = new DirectionalLight('sun', new Vector3(-0.5, -1, 0.3), scene);
    this.sun.position = new Vector3(size / 2, 80, size / 2);
    this.casters = createDebugGround(scene, size);
    this.setQuality(options.quality);
    window.addEventListener('resize', this.onResize);
  }

  static async create(canvas: HTMLCanvasElement, options: RendererOptions): Promise<GameRenderer> {
    const created = await createEngine(canvas, options.renderer, options.quality !== 'low');
    const scene = new Scene(created.engine);
    scene.skipPointerMovePicking = true;
    return new GameRenderer(created, scene, canvas, options);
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
      shadows.bias = 0.002;
      for (const mesh of this.casters) shadows.addShadowCaster(mesh);
      this.shadows = shadows;
    }
    this.sun.shadowEnabled = shadowMapSize !== null;
    this.sun.specular = Color3.Black();
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    window.removeEventListener('resize', this.onResize);
    this.engine.stopRenderLoop();
    this.camera.dispose();
    this.shadows?.dispose();
    this.scene.dispose();
    this.engine.dispose();
  }
}
