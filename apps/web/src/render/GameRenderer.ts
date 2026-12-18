import '@babylonjs/core/Lights/Shadows/shadowGeneratorSceneComponent';
import { Ray } from '@babylonjs/core/Culling/ray.core';
import type { AbstractEngine } from '@babylonjs/core/Engines/abstractEngine';
import { DirectionalLight } from '@babylonjs/core/Lights/directionalLight';
import { HemisphericLight } from '@babylonjs/core/Lights/hemisphericLight';
import { ShadowGenerator } from '@babylonjs/core/Lights/Shadows/shadowGenerator';
import { Color3, Color4 } from '@babylonjs/core/Maths/math.color';
import { Matrix, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Scene } from '@babylonjs/core/scene';
import { ImageProcessingConfiguration } from '@babylonjs/core/Materials/imageProcessingConfiguration';
import type { GameData, SeasonId, WeatherKindDef } from '@frontier/game-data';
import {
  footprintSize,
  type BuildingView,
  type SurvivorView,
  type World,
} from '@frontier/simulation';
import type { GraphicsQuality, RendererPreference } from '../state/settingsStore';
import { createEngine, type CreatedEngine } from './createEngine';
import type { Daylight } from './daylight';
import { IsoCameraController, type CameraInputSettings } from './IsoCameraController';
import { pickTile, surfaceHeightAt, type Vec3 } from './world/terrainPick';
import { BuildingsView, type GhostSpec } from './world/BuildingsView';
import { SuitabilityOverlay } from './world/SuitabilityOverlay';
import { TerritoryView } from './world/TerritoryView';
import type { SuitableTile } from '../game/placementModel';
import { FootprintMarker, type TileRect } from './world/FootprintMarker';
import { FIGURE_HEIGHT, SurvivorsView } from './world/SurvivorsView';
import { RAIDER_LOOK, WolvesView } from './world/WolvesView';
import { WeatherView } from './world/WeatherView';
import { WorldView } from './world/WorldView';
import { IconsView } from './world/IconsView';
import { CAMERA_FOV, orthoHalfHeight } from './cameraMath';
import { WILD_GROUND, WildernessView } from './world/WildernessView';
import type { GroundSite } from './world/settlementGround';

const QUALITY: Record<
  GraphicsQuality,
  { maxDpr: number; shadowMapSize: number | null; decor: number }
> = {
  low: { maxDpr: 1, shadowMapSize: null, decor: 0.35 },
  medium: { maxDpr: 1.5, shadowMapSize: 1024, decor: 0.8 },
  high: { maxDpr: 2, shadowMapSize: 2048, decor: 1 },
};

/** Zoom (perspective-equivalent distance) beyond which small scenery is not drawn. */
const DECOR_MAX_RADIUS = 80;
/** How much light still reaches the ground in shadow (0 black, 1 no shadow). */
const SHADOW_DARKNESS = 0.32;

/** Pointer travel (px) below which a press-release counts as a click, not a drag. */
const CLICK_SLOP_PX = 5;
/** Screen distance (px) within which a click picks a survivor. */
/** Least half-width of a survivor's clickable body in CSS pixels, however far out the camera is. */
const SURVIVOR_PICK_PX = 6;

export interface RendererOptions {
  renderer: RendererPreference;
  quality: GraphicsQuality;
  cameraSettings: () => CameraInputSettings;
  /** Whether informational icons float over buildings (default on). */
  worldIcons?: boolean;
  /** Called when the tile under the pointer changes (null when off the map). */
  onHover?: (tile: number | null) => void;
  /**
   * Called when the player clicks (without dragging). `tile` is null off the map;
   * `survivor` the survivor clicked, if any; `secondary` is a right click; `shift`
   * whether Shift was held.
   */
  onClick?: (click: ClickInfo) => void;
}

export interface ClickInfo {
  tile: number | null;
  survivor: number | null;
  secondary: boolean;
  shift: boolean;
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
  readonly survivorsView: SurvivorsView;
  readonly wolvesView: WolvesView;
  readonly raidersView: WolvesView;
  private readonly weatherView: WeatherView;
  private readonly wilderness: WildernessView;
  private readonly icons: IconsView;
  private dayFactor = 1;
  /** Hover and selection outline. */
  private readonly marker: FootprintMarker;
  /** Footprint of a building being placed. */
  private readonly placementMarker: FootprintMarker;
  private readonly suitability: SuitabilityOverlay;
  private readonly territory: TerritoryView;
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
    this.wilderness = new WildernessView(scene, world);
    this.worldView = new WorldView(scene, world, data, QUALITY[options.quality].decor);
    this.buildingsView = new BuildingsView(scene, world, data);
    this.survivorsView = new SurvivorsView(scene, world, data);
    this.wolvesView = new WolvesView(scene, world);
    this.raidersView = new WolvesView(scene, world, RAIDER_LOOK);
    this.weatherView = new WeatherView(scene);
    this.icons = new IconsView(scene, world, data);
    this.icons.setInformational(options.worldIcons ?? true);
    this.marker = new FootprintMarker(scene, world, 'marker');
    this.placementMarker = new FootprintMarker(scene, world, 'placement-marker');
    this.suitability = new SuitabilityOverlay(scene, world);
    this.territory = new TerritoryView(scene, world);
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
    scene.clearColor = new Color4(...WILD_GROUND, 1);
    // Colour grading applied in every material's shader (no extra post-process pass): a
    // touch more contrast and a soft vignette that draws the eye to the middle.
    const grading = scene.imageProcessingConfiguration;
    grading.isEnabled = true;
    grading.contrast = 1.12;
    grading.exposure = 1.05;
    grading.vignetteEnabled = true;
    grading.vignetteWeight = 1.6;
    grading.vignetteStretch = 0.6;
    grading.vignetteColor.set(0.02, 0.03, 0.03, 0);
    grading.vignetteBlendMode = ImageProcessingConfiguration.VIGNETTEMODE_MULTIPLY;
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
      this.weatherView.update(dt, this.camera.camera.target, this.dayFactor);
      this.followShadows();
      this.worldView.update(dt);
      this.worldView.setDetailVisible(this.camera.viewRadius < DECOR_MAX_RADIUS);
      this.icons.update(
        dt,
        this.camera.viewRadius,
        orthoHalfHeight(this.camera.viewRadius, CAMERA_FOV),
        this.survivorsView.positions(),
      );
      this.updateHover();
      this.scene.render();
    });
  }

  /** Lights the scene for the time of day, dimmed and greyed by the weather. */
  applyDaylight(light: Daylight): void {
    const { clouds, fog, flash } = this.weatherView.sky;
    this.dayFactor = light.dayFactor;
    this.worldView.setNight(1 - light.dayFactor);
    const d = light.lightDirection;
    this.sun.direction.set(d.x, d.y, d.z);
    this.sun.intensity = light.lightIntensity * (1 - 0.65 * clouds);
    this.sun.diffuse.set(...light.lightColor);
    this.ambient.intensity = light.ambientIntensity * (1 - 0.35 * clouds) + flash * 1.4;
    const [r, g, b] = light.skyColor;
    // Overcast skies are greyer and darker.
    const lum = ((r + g + b) / 3) * 0.7;
    const grey = (c: number) => c + (lum - c) * clouds * 0.85;
    this.ambient.diffuse.set(grey(r), grey(g), grey(b));
    this.ambient.groundColor.set(...light.groundColor);
    const sky = new Color4(grey(r) * 0.55, grey(g) * 0.55, grey(b) * 0.6, 1);
    // The world is ringed by misty forest; the background beyond it follows the light.
    const lit = 0.35 + 0.65 * light.dayFactor;
    this.scene.clearColor = new Color4(
      WILD_GROUND[0] * lit + sky.r * 0.15,
      WILD_GROUND[1] * lit + sky.g * 0.15,
      WILD_GROUND[2] * lit + sky.b * 0.15,
      1,
    );
    if (fog > 0.01) {
      this.scene.fogMode = Scene.FOGMODE_EXP2;
      this.scene.fogDensity = 0.022 * fog;
      this.scene.fogColor.set(sky.r * 1.3, sky.g * 1.3, sky.b * 1.3);
    } else {
      this.scene.fogMode = Scene.FOGMODE_NONE;
    }
  }

  /** Shows the weather (purely visual). */
  setWeather(kind: WeatherKindDef | null): void {
    this.weatherView.setWeather(kind);
  }

  setSeason(season: SeasonId): void {
    this.worldView.setSeason(season);
  }

  /**
   * Where the settlement's buildings stand: wears dirt paths between them and clears
   * scenery from under them (purely visual).
   */
  setSettlement(buildings: readonly BuildingView[]): void {
    const sites: GroundSite[] = buildings.map((b) => {
      const { w, d } = footprintSize(this.data.buildings[b.type], b.rotation);
      const kind: GroundSite['kind'] =
        b.type === 'camp'
          ? 'camp'
          : b.type === 'field'
            ? 'field'
            : b.type === 'palisade' || b.type === 'gate'
              ? 'wall'
              : 'building';
      return { x: b.x, z: b.z, w, d, kind };
    });
    this.worldView.setGround(sites);
    this.icons.setBuildings(buildings);
  }

  /** Survivors whose state shows as an icon over their head (asleep outdoors, unwell). */
  setSurvivorIcons(survivors: readonly SurvivorView[]): void {
    this.icons.setSurvivors(survivors);
  }

  /** Days of food and water the settlement has left, for the camp's shortage warnings. */
  setSupplies(foodDays: number | null, waterDays: number | null): void {
    this.icons.setSupplies(foodDays, waterDays);
  }

  /** Whether production, progress and worker icons float over the world (warnings always do). */
  setWorldIcons(on: boolean): void {
    this.icons.setInformational(on);
  }

  /** Outlines a hovered or selected area (null hides the outline). */
  setMarker(rect: TileRect | null, tone: 'hover' | 'select' = 'hover', building = false): void {
    this.marker.show(rect, tone, building);
  }

  /** Shows where a building would go, and whether it may (null hides the preview). */
  setPlacementPreview(preview: GhostSpec | null): void {
    this.buildingsView.setGhost(preview);
    this.territory.setEmphasis(preview !== null);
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

  /** Tints the tiles where the building being placed fits (null hides them). */
  setSuitability(tiles: readonly SuitableTile[] | null): void {
    this.suitability.show(tiles);
  }

  /** Draws the border of the settlement's territory (`key` identifies it, see `territoryOf`). */
  setTerritory(mask: Uint8Array, key: string): void {
    this.territory.setTerritory(mask, key);
  }

  /** The tile the camera looks at. */
  viewCentre(): { x: number; z: number } {
    const target = this.camera.camera.target;
    return { x: Math.floor(target.x), z: Math.floor(target.z) };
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
      const t = dy < -1e-3 ? (planeY - ray.origin.y) / dy : this.camera.viewRadius * 4;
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
      // Soft-edged percentage-closer filtering; shadows never go fully black.
      shadows.usePercentageCloserFiltering = true;
      shadows.filteringQuality =
        quality === 'high' ? ShadowGenerator.QUALITY_HIGH : ShadowGenerator.QUALITY_MEDIUM;
      shadows.darkness = SHADOW_DARKNESS;
      shadows.bias = 0.003;
      shadows.normalBias = 0.02;
      shadows.frustumEdgeFalloff = 0.3;
      for (const mesh of this.worldView.casters) shadows.addShadowCaster(mesh, false);
      this.shadows = shadows;
    }
    this.buildingsView.setShadowGenerator(this.shadows);
    this.survivorsView.setShadowGenerator(this.shadows);
    this.wolvesView.setShadowGenerator(this.shadows);
    this.raidersView.setShadowGenerator(this.shadows);
    this.sun.shadowEnabled = shadowMapSize !== null;
    this.weatherView.setQuality(quality);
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
    this.suitability.dispose();
    this.territory.dispose();
    this.buildingsView.dispose();
    this.survivorsView.dispose();
    this.wolvesView.dispose();
    this.raidersView.dispose();
    this.weatherView.dispose();
    this.icons.dispose();
    this.wilderness.dispose();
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
    this.sun.shadowFrustumSize = Math.max(40, this.camera.viewRadius * 1.8);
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

  /** The survivor drawn nearest a screen point (CSS pixels), within a small radius. */
  survivorAt(cssX: number, cssY: number): number | null {
    const width = this.engine.getRenderWidth();
    const height = this.engine.getRenderHeight();
    const scaleX = width / Math.max(1, this.canvas.clientWidth);
    const scaleY = height / Math.max(1, this.canvas.clientHeight);
    const transform = this.scene.getTransformMatrix();
    const viewport = this.camera.camera.viewport.toGlobal(width, height);
    const feet = new Vector3();
    const head = new Vector3();
    let best: number | null = null;
    let bestDistance = Infinity;
    for (const s of this.survivorsView.positions()) {
      if (!s.visible) continue;
      // The clickable area follows the figure from its feet to the top of its head, a
      // little wider than the body, so clicks beside a crowd still reach the ground.
      feet.set(s.x, s.y, s.z);
      head.set(s.x, s.y + FIGURE_HEIGHT, s.z);
      const a = Vector3.Project(feet, Matrix.IdentityReadOnly, transform, viewport);
      const b = Vector3.Project(head, Matrix.IdentityReadOnly, transform, viewport);
      if (a.z < 0 || a.z > 1) continue;
      const ax = a.x / scaleX;
      const ay = a.y / scaleY;
      const bx = b.x / scaleX;
      const by = b.y / scaleY;
      const length = Math.hypot(bx - ax, by - ay);
      const tolerance = Math.max(SURVIVOR_PICK_PX, length * 0.25);
      const distance = distanceToSegment(cssX, cssY, ax, ay, bx, by);
      if (distance <= tolerance && distance < bestDistance) {
        bestDistance = distance;
        best = s.id;
      }
    }
    return best;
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
        survivor: press.button === 0 ? this.survivorAt(p.x, p.y) : null,
        secondary: press.button === 2,
        shift: e.shiftKey,
      });
    });
  }
}

/** Distance from (px, py) to the segment from (ax, ay) to (bx, by). */
function distanceToSegment(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
): number {
  const dx = bx - ax;
  const dy = by - ay;
  const lengthSq = dx * dx + dy * dy;
  const t =
    lengthSq === 0 ? 0 : Math.min(1, Math.max(0, ((px - ax) * dx + (py - ay) * dy) / lengthSq));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}
