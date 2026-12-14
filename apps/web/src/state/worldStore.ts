import type { AgeId, BuildingId } from '@frontier/game-data';
import type { BuildingView, PlacementResult, Rotation, World } from '@frontier/simulation';
import { create } from 'zustand';

export interface ViewPoint {
  x: number;
  z: number;
}

/** A building the player is about to place, following the pointer. */
export interface PlacementDraft {
  type: BuildingId;
  rotation: Rotation;
  /** Top-left tile of the footprint under the pointer, when the pointer is on the map. */
  at: { x: number; z: number } | null;
  /** The shared placement check for `at` (null when off the map). */
  check: PlacementResult | null;
}

interface WorldStore {
  /** The generated world of the running game; immutable once set. */
  world: World | null;
  age: AgeId;
  /** Buildings as last sent by the simulation. */
  buildings: readonly BuildingView[];
  /** Milli-units left in harvested nodes (untouched nodes are full). */
  nodes: Readonly<Record<number, number>>;
  /** Tile index under the pointer. */
  hovered: number | null;
  /** Tile index the player clicked (when no building was clicked). */
  selected: number | null;
  /** Building the player clicked. */
  selectedBuilding: number | null;
  placement: PlacementDraft | null;
  buildMenuOpen: boolean;
  /** Ground polygon visible on screen, in tile coordinates (for the minimap). */
  view: readonly ViewPoint[] | null;
  setWorld(world: World | null, age?: AgeId): void;
  setBuildings(buildings: readonly BuildingView[]): void;
  setNodes(nodes: Readonly<Record<number, number>>): void;
  setHovered(tile: number | null): void;
  /** Selects a tile or a building; selecting one clears the other. */
  setSelection(selection: { tile: number } | { building: number } | null): void;
  setPlacement(placement: PlacementDraft | null): void;
  toggleBuildMenu(open?: boolean): void;
  setView(view: readonly ViewPoint[]): void;
}

const empty = {
  hovered: null,
  selected: null,
  selectedBuilding: null,
  placement: null,
  buildMenuOpen: false,
  view: null,
  buildings: [] as readonly BuildingView[],
  nodes: {} as Readonly<Record<number, number>>,
};

/**
 * Presentation state about the world: buildings and nodes as last reported by the
 * simulation, what is hovered or selected, and what the camera sees. Written by the game
 * client at a throttled rate.
 */
export const useWorld = create<WorldStore>()((set) => ({
  world: null,
  age: 'primitive',
  ...empty,
  setWorld: (world, age = 'primitive') => set({ world, age, ...empty }),
  setBuildings: (buildings) =>
    set((s) => ({
      buildings,
      selectedBuilding:
        s.selectedBuilding !== null && buildings.some((b) => b.id === s.selectedBuilding)
          ? s.selectedBuilding
          : null,
    })),
  setNodes: (nodes) => set({ nodes }),
  setHovered: (hovered) => set({ hovered }),
  setSelection: (selection) =>
    set({
      selected: selection && 'tile' in selection ? selection.tile : null,
      selectedBuilding: selection && 'building' in selection ? selection.building : null,
    }),
  setPlacement: (placement) => set({ placement }),
  toggleBuildMenu: (open) => set((s) => ({ buildMenuOpen: open ?? !s.buildMenuOpen })),
  setView: (view) => set({ view }),
}));
