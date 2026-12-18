import '@babylonjs/core/Sprites/spriteSceneComponent';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Sprite } from '@babylonjs/core/Sprites/sprite';
import { SpriteManager } from '@babylonjs/core/Sprites/spriteManager';
import type { Scene } from '@babylonjs/core/scene';
import type { BuildingId, GameData } from '@frontier/game-data';
import {
  footprintSize,
  terrainHeightAt,
  type BuildingView,
  type SurvivorView,
  type World,
} from '@frontier/simulation';
import { drawIconAtlas, ICON_CELL, ICON_CELLS } from './iconAtlas';
import { buildingIcons, campIcons, survivorIcon, type IconId, type IconSpec } from './iconModel';
import type { DrawnSurvivor } from './SurvivorsView';

/** On-screen icon size in CSS pixels, whatever the zoom. */
const ICON_PX = 36;
/** Worker badges show only closer than this camera radius. */
const DETAIL_MAX_RADIUS = 46;
const CAPACITY = 2048;

/** How high over the ground a building's icons float. */
const ICON_HEIGHT: Partial<Record<BuildingId, number>> = {
  watchtower: 6.2,
  field: 1.4,
  palisade: 2.4,
  gate: 3.2,
  storehouse: 3.6,
  camp: 2.8,
};
const DEFAULT_HEIGHT = 3.1;

interface Anchor {
  x: number;
  y: number;
  z: number;
  icons: IconSpec[];
  phase: number;
}

/**
 * Status icons floating over buildings and survivors: what a building produces, how far
 * its construction is, what is wrong with it and how many of its jobs are filled, plus
 * sleeping or sick survivors and the camp's food and water shortages. Billboarded sprites
 * drawn after the scene so they are never hidden, kept the same size on screen at every
 * zoom.
 */
export class IconsView {
  private readonly manager: SpriteManager;
  private readonly sprites: Sprite[] = [];
  private buildings: Anchor[] = [];
  private camp: { x: number; y: number; z: number } | null = null;
  private campAlerts: IconSpec[] = [];
  private readonly survivorIcons = new Map<number, IconId>();
  private informational = true;
  private time = 0;
  private readonly right = new Vector3();

  constructor(
    private readonly scene: Scene,
    private readonly world: World,
    private readonly data: GameData,
  ) {
    const atlas = drawIconAtlas();
    this.manager = new SpriteManager(
      'status-icons',
      atlas.toDataURL('image/png'),
      CAPACITY,
      ICON_CELL,
      scene,
      0.01,
      Texture.TRILINEAR_SAMPLINGMODE,
    );
    this.manager.renderingGroupId = 1;
    this.manager.isPickable = false;
  }

  /** Whether production, progress and worker icons show; warnings always do. */
  setInformational(on: boolean): void {
    this.informational = on;
  }

  setBuildings(buildings: readonly BuildingView[]): void {
    this.buildings = [];
    this.camp = null;
    for (const b of buildings) {
      const { w, d } = footprintSize(this.data.buildings[b.type], b.rotation);
      const x = b.x + w / 2;
      const z = b.z + d / 2;
      const y = terrainHeightAt(this.world, x, z) + (ICON_HEIGHT[b.type] ?? DEFAULT_HEIGHT);
      if (b.type === 'camp') this.camp = { x, y, z };
      const icons = buildingIcons(b, this.data);
      // A finished wall needs no worker badge or production icon, only its problems.
      const shown =
        b.type === 'palisade' || b.type === 'gate'
          ? icons.filter((i) => i.role === 'alert' || b.construction)
          : icons;
      if (shown.length > 0) this.buildings.push({ x, y, z, icons: shown, phase: b.id * 1.7 });
    }
  }

  /** Days of food and water in store (null when nothing is eaten or drunk). */
  setSupplies(foodDays: number | null, waterDays: number | null): void {
    this.campAlerts = campIcons(foodDays, waterDays).filter((i) => i.role === 'alert');
  }

  setSurvivors(survivors: readonly SurvivorView[]): void {
    this.survivorIcons.clear();
    for (const s of survivors) {
      const icon = survivorIcon(s);
      if (icon) this.survivorIcons.set(s.id, icon);
    }
  }

  /** Places every icon for this frame. */
  update(
    dt: number,
    viewRadius: number,
    viewHalfHeight: number,
    survivors: readonly DrawnSurvivor[],
  ): void {
    this.time += dt;
    const camera = this.scene.activeCamera;
    if (!camera) return;
    const cssHeight = Math.max(1, this.scene.getEngine().getRenderingCanvas()?.clientHeight ?? 1);
    const size = Math.min(2.2, (2 * viewHalfHeight * ICON_PX) / cssHeight);
    camera.getDirectionToRef(Vector3.RightReadOnly, this.right);
    const showDetail = this.informational && viewRadius < DETAIL_MAX_RADIUS;
    let n = 0;
    const place = (
      x: number,
      y: number,
      z: number,
      icons: readonly IconSpec[],
      phase: number,
      scale: number,
    ) => {
      const shown = icons.filter((i) =>
        i.role === 'alert' ? true : i.role === 'info' ? this.informational : showDetail,
      );
      const s = size * scale;
      for (let i = 0; i < shown.length && n < CAPACITY; i++) {
        const icon = shown[i] as IconSpec;
        const cell = ICON_CELLS.get(icon.id);
        if (cell === undefined) continue;
        const sprite = this.sprite(n++);
        const offset = (i - (shown.length - 1) / 2) * s * 1.05;
        const bob = icon.role === 'detail' ? 0 : Math.sin(this.time * 2 + phase) * s * 0.08;
        const pulse = icon.role === 'alert' ? 1 + 0.1 * Math.sin(this.time * 5 + phase) : 1;
        sprite.position.set(
          x + this.right.x * offset,
          y + this.right.y * offset + bob + s * 0.5,
          z + this.right.z * offset,
        );
        sprite.width = sprite.height = s * pulse * (icon.role === 'detail' ? 0.85 : 1);
        sprite.cellIndex = cell;
        sprite.isVisible = true;
      }
    };
    for (const b of this.buildings) place(b.x, b.y, b.z, b.icons, b.phase, 1);
    if (this.camp && this.campAlerts.length > 0) {
      place(this.camp.x, this.camp.y + size * 1.1, this.camp.z, this.campAlerts, 0, 1.1);
    }
    if (this.survivorIcons.size > 0) {
      for (const s of survivors) {
        const icon = this.survivorIcons.get(s.id);
        if (!icon || !s.visible) continue;
        const role = icon === 'sick' ? 'alert' : 'info';
        place(s.x, s.y + 1.7, s.z, [{ id: icon, role }], s.id, 0.7);
      }
    }
    for (let i = n; i < this.sprites.length; i++) {
      const sprite = this.sprites[i] as Sprite;
      if (!sprite.isVisible) break;
      sprite.isVisible = false;
    }
  }

  private sprite(i: number): Sprite {
    let sprite = this.sprites[i];
    if (!sprite) {
      sprite = new Sprite(`icon-${i}`, this.manager);
      sprite.isPickable = false;
      this.sprites.push(sprite);
    }
    return sprite;
  }

  dispose(): void {
    this.manager.dispose();
  }
}
