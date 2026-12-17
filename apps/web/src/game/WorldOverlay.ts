import { gameData } from '@frontier/game-data';
import type { BuildingView, RaidStage, SurvivorView } from '@frontier/simulation';
import { footprintSize } from '@frontier/simulation';
import type { DrawnSurvivor } from '../render/world/SurvivorsView';
import type { DrawnBand } from '../render/world/WolvesView';
import { BUILDING_ICONS } from '../ui/hud/buildingIcons';
import { panelAnchor } from '../ui/hud/panelAnchor';
import { buildingLabel, threatLabel, edgePoint } from './overlayModel';

type Project = (x: number, y: number, z: number) => { x: number; y: number; front: boolean };

/** What the overlay needs from the renderer each frame. */
export interface OverlayFrame {
  readonly project: Project;
  readonly width: number;
  readonly height: number;
  readonly heightAt: (x: number, z: number) => number;
  readonly survivors: readonly DrawnSurvivor[];
  readonly raiders: readonly DrawnBand[];
  readonly wolves: readonly DrawnBand[];
}

/** Room kept clear at the screen's edges for the HUD bars (CSS pixels). */
const EDGE = { top: 92, bottom: 84, side: 28 } as const;
/** Below this many pixels per tile, plain building icons are hidden to avoid clutter. */
const ICON_MIN_PX_PER_TILE = 11;

interface BuildingLabelEl {
  el: HTMLDivElement;
  text: HTMLSpanElement;
}

/**
 * Labels drawn over the 3D view in HTML, following the camera: an icon above every
 * building (with its name and workers on hover or selection), beacons naming the selected
 * building's workers, and red markers on raiders and wolves (pinned to the screen's edge,
 * with an arrow, while they are out of view). It also keeps the selected building's panel
 * floating above that building. Purely presentational: it reads views, never game state.
 */
export class WorldOverlay {
  private readonly root: HTMLDivElement;
  private readonly labels = new Map<number, BuildingLabelEl>();
  private buildings: BuildingView[] = [];
  private readonly pins = new Map<number, HTMLDivElement>();
  private readonly threats = new Map<string, HTMLButtonElement>();
  private names = new Map<number, string>();
  private raidStages = new Map<number, RaidStage>();
  private hunting = new Map<number, boolean>();
  private hovered: number | null = null;
  private selected: number | null = null;
  private highlighted: ReadonlySet<number> = new Set();

  /** Building whose icon the pointer is over. */
  private iconHovered: number | null = null;

  constructor(
    parent: HTMLElement,
    private readonly onFocus: (x: number, z: number) => void,
    private readonly onSelectBuilding: (id: number) => void,
  ) {
    this.root = document.createElement('div');
    this.root.className = 'world-overlay';
    this.root.dataset.testid = 'world-overlay';
    parent.appendChild(this.root);
  }

  setBuildings(buildings: readonly BuildingView[]): void {
    this.buildings = [...buildings];
    const live = new Set(buildings.map((b) => b.id));
    for (const [id, label] of this.labels) {
      if (!live.has(id)) {
        if (this.iconHovered === id) this.iconHovered = null;
        label.el.remove();
        this.labels.delete(id);
      }
    }
    for (const b of buildings) {
      let label = this.labels.get(b.id);
      if (!label) {
        const el = document.createElement('div');
        el.className = 'wl-building';
        el.dataset.testid = 'building-label';
        const icon = document.createElement('span');
        icon.className = 'wl-icon';
        icon.textContent = BUILDING_ICONS[b.type];
        const id = b.id;
        icon.addEventListener('pointerenter', () => (this.iconHovered = id));
        icon.addEventListener('pointerleave', () => {
          if (this.iconHovered === id) this.iconHovered = null;
        });
        icon.addEventListener('click', () => this.onSelectBuilding(id));
        const text = document.createElement('span');
        text.className = 'wl-text';
        el.append(icon, text);
        this.root.appendChild(el);
        label = { el, text };
        this.labels.set(b.id, label);
      }
      this.describe(b, label);
    }
  }

  setSurvivors(survivors: Iterable<SurvivorView>): void {
    this.names = new Map([...survivors].map((s) => [s.id, s.name]));
  }

  setRaids(raids: readonly { id: number; stage: RaidStage }[]): void {
    this.raidStages = new Map(raids.map((r) => [r.id, r.stage]));
  }

  setPacks(packs: readonly { id: number; hunting: boolean }[]): void {
    this.hunting = new Map(packs.map((p) => [p.id, p.hunting]));
  }

  setHovered(id: number | null): void {
    this.hovered = id;
  }

  setSelected(id: number | null): void {
    this.selected = id;
  }

  /** Survivors to name with a beacon (the selected building's workers). */
  setHighlighted(ids: ReadonlySet<number>): void {
    this.highlighted = ids;
    for (const [id, pin] of this.pins) {
      if (!ids.has(id)) {
        pin.remove();
        this.pins.delete(id);
      }
    }
  }

  update(frame: OverlayFrame): void {
    const { project, width, height } = frame;
    // Pixels per tile at the view's centre, to decide whether plain icons fit.
    const centre = this.buildings[0];
    let pxPerTile = 100;
    if (centre) {
      const y = frame.heightAt(centre.x, centre.z);
      const a = project(centre.x, y, centre.z);
      const b = project(centre.x + 1, y, centre.z);
      pxPerTile = Math.hypot(b.x - a.x, b.y - a.y);
    }
    const iconsFit = pxPerTile >= ICON_MIN_PX_PER_TILE;

    for (const b of this.buildings) {
      const label = this.labels.get(b.id);
      if (!label) continue;
      const def = gameData.buildings[b.type];
      const { w, d } = footprintSize(def, b.rotation);
      const cx = b.x + w / 2;
      const cz = b.z + d / 2;
      const top = frame.heightAt(cx, cz) + labelHeight(w, d, b.level > 0);
      const p = project(cx, top, cz);
      const state =
        b.id === this.selected
          ? 'select'
          : b.id === this.hovered || b.id === this.iconHovered
            ? 'hover'
            : 'idle';
      const flagged = label.el.dataset.tone !== undefined && label.el.dataset.tone !== '';
      const shown =
        p.front &&
        p.x > -40 &&
        p.x < width + 40 &&
        p.y > -40 &&
        p.y < height + 40 &&
        // Walls and gates come in long runs: they only show a label when pointed at.
        (state !== 'idle' || (iconsFit && !def.barrier) || (flagged && !def.barrier));
      label.el.dataset.state = state;
      label.el.style.display = shown ? '' : 'none';
      if (shown) label.el.style.transform = `translate3d(${p.x}px, ${p.y}px, 0)`;

      if (b.id === this.selected && panelAnchor.el) {
        placePanel(panelAnchor.el, p, width, height);
      }
    }
    if (this.selected === null || !this.labels.has(this.selected)) {
      if (panelAnchor.el) panelAnchor.el.style.visibility = '';
    }

    // Beacons naming the selected building's workers.
    for (const s of frame.survivors) {
      if (!this.highlighted.has(s.id)) continue;
      let pin = this.pins.get(s.id);
      if (!pin) {
        pin = document.createElement('div');
        pin.className = 'wl-pin';
        pin.dataset.testid = 'worker-pin';
        pin.textContent = this.names.get(s.id) ?? 'Worker';
        this.root.appendChild(pin);
        this.pins.set(s.id, pin);
      }
      const p = project(s.x, s.y + 2.5, s.z);
      const shown = s.visible && p.front;
      pin.style.display = shown ? '' : 'none';
      if (shown) pin.style.transform = `translate3d(${p.x}px, ${p.y}px, 0)`;
    }

    // Threats: a red marker over each band, pinned to the edge while out of view.
    const live = new Set<string>();
    const mark = (kind: 'raid' | 'wolves', band: DrawnBand) => {
      const key = `${kind}:${band.id}`;
      live.add(key);
      let el = this.threats.get(key);
      if (!el) {
        el = document.createElement('button');
        el.type = 'button';
        el.className = 'wl-threat';
        el.dataset.testid = 'threat-marker';
        el.addEventListener('click', () => {
          const at = el?.dataset;
          if (at?.x && at.z) this.onFocus(Number(at.x), Number(at.z));
        });
        this.root.appendChild(el);
        this.threats.set(key, el);
      }
      const label = threatLabel(
        kind,
        band.size,
        kind === 'raid' ? (this.raidStages.get(band.id) ?? null) : null,
        kind === 'wolves' ? (this.hunting.get(band.id) ?? true) : false,
      );
      if (el.dataset.text !== label.text) {
        el.dataset.text = label.text;
        el.textContent = '';
        const arrow = document.createElement('span');
        arrow.className = 'wl-arrow';
        arrow.textContent = '▲';
        const text = document.createElement('span');
        text.textContent = label.text;
        el.append(arrow, text);
        el.title = `${label.text}. Click to look.`;
      }
      el.dataset.tone = label.tone;
      el.dataset.x = String(band.x);
      el.dataset.z = String(band.z);
      const p = project(band.x, band.y + 2.2, band.z);
      const edge = edgePoint(p, width, height, EDGE);
      el.dataset.offscreen = edge.offscreen ? 'true' : 'false';
      el.style.transform = `translate3d(${edge.x}px, ${edge.y}px, 0)`;
      const arrow = el.firstElementChild as HTMLElement | null;
      if (arrow) arrow.style.transform = `rotate(${edge.angle}rad)`;
    };
    for (const band of frame.raiders) mark('raid', band);
    for (const band of frame.wolves) mark('wolves', band);
    for (const [key, el] of this.threats) {
      if (!live.has(key)) {
        el.remove();
        this.threats.delete(key);
      }
    }
  }

  dispose(): void {
    this.root.remove();
  }

  private describe(b: BuildingView, label: BuildingLabelEl): void {
    const info = buildingLabel(gameData, b);
    label.text.textContent = info.text;
    label.el.dataset.tone = info.tone ?? '';
  }
}

/** How far above the ground a building's label floats: taller for bigger buildings. */
const labelHeight = (w: number, d: number, built: boolean): number =>
  built ? 1.3 + Math.min(w, d) * 0.45 : 0.9;

/**
 * Floats the building panel above its building; when there is no room above, beside it
 * (right, else left), so the building itself stays in view.
 */
function placePanel(
  el: HTMLElement,
  p: { x: number; y: number; front: boolean },
  width: number,
  height: number,
): void {
  const w = el.offsetWidth;
  const h = el.offsetHeight;
  const margin = 10;
  // Keep clear of the resource bar, however many rows it wraps to.
  const bar = document.querySelector('[data-testid="resource-bar"]');
  const minTop = bar ? bar.getBoundingClientRect().bottom + 8 : EDGE.top;
  const maxTop = height - h - EDGE.bottom;
  const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(lo, v), Math.max(lo, hi));
  let left = p.x - w / 2;
  let top = p.y - h - 22;
  if (top < minTop) {
    // Beside the building: left first, as the hover label runs to the right of its icon.
    left = p.x - 40 - w >= margin ? p.x - 40 - w : p.x + 240;
    top = p.y - h / 3;
  }
  el.style.left = `${Math.round(clamp(left, margin, width - w - margin))}px`;
  el.style.top = `${Math.round(clamp(top, minTop, maxTop))}px`;
  el.style.visibility = 'visible';
}
