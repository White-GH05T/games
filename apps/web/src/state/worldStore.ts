import type { AgeId, BuildingId } from '@frontier/game-data';
import type {
  BuildingView,
  ExpeditionView,
  SiteView,
  PlacementResult,
  Rotation,
  SurvivorView,
  World,
  AssaultView,
} from '@frontier/simulation';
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
  /** Survivors as last reported, by id (refreshed a few times a second at most). */
  survivors: readonly SurvivorView[];
  /** Tile index under the pointer. */
  hovered: number | null;
  /** Tile index the player clicked (when no building was clicked). */
  selected: number | null;
  /** Building the player clicked. */
  selectedBuilding: number | null;
  /** Survivor the player clicked. */
  selectedSurvivor: number | null;
  placement: PlacementDraft | null;
  /** Survivor about to be sent scouting: the next click on the map picks the spot. */
  scouting: number | null;
  /** Explored tiles (1 per explored tile), shared with the game client; see `fogRevision`. */
  explored: Uint8Array | null;
  /** Bumped when more of the map has been explored. */
  fogRevision: number;
  buildMenuOpen: boolean;
  populationOpen: boolean;
  /** Parties away on expeditions, as last sent by the simulation. */
  expeditions: readonly ExpeditionView[];
  expeditionsOpen: boolean;
  /** Sites searched or being searched, as last sent by the simulation. */
  sites: readonly SiteView[];
  /** Parties out to clear lairs, and the lairs cleared for good. */
  assaults: readonly AssaultView[];
  cleared: readonly number[];
  /** Ground polygon visible on screen, in tile coordinates (for the minimap). */
  view: readonly ViewPoint[] | null;
  setWorld(world: World | null, age?: AgeId): void;
  setBuildings(buildings: readonly BuildingView[]): void;
  setNodes(nodes: Readonly<Record<number, number>>): void;
  setSurvivors(survivors: readonly SurvivorView[]): void;
  setHovered(tile: number | null): void;
  /** Selects a tile, a building or a survivor; selecting one clears the others. */
  setSelection(selection: Selection | null): void;
  setPlacement(placement: PlacementDraft | null): void;
  setScouting(survivor: number | null): void;
  setExplored(explored: Uint8Array, revision: number): void;
  toggleBuildMenu(open?: boolean): void;
  togglePopulation(open?: boolean): void;
  setExpeditions(expeditions: readonly ExpeditionView[]): void;
  toggleExpeditions(open?: boolean): void;
  setSites(sites: readonly SiteView[]): void;
  setAssaults(assaults: readonly AssaultView[], cleared: readonly number[]): void;
  setView(view: readonly ViewPoint[]): void;
}

export type Selection = { tile: number } | { building: number } | { survivor: number };

const empty = {
  hovered: null,
  selected: null,
  selectedBuilding: null,
  selectedSurvivor: null,
  placement: null,
  scouting: null as number | null,
  explored: null as Uint8Array | null,
  fogRevision: 0,
  buildMenuOpen: false,
  populationOpen: false,
  expeditions: [] as readonly ExpeditionView[],
  expeditionsOpen: false,
  sites: [] as readonly SiteView[],
  assaults: [] as readonly AssaultView[],
  cleared: [] as readonly number[],
  view: null,
  buildings: [] as readonly BuildingView[],
  nodes: {} as Readonly<Record<number, number>>,
  survivors: [] as readonly SurvivorView[],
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
  setSurvivors: (survivors) =>
    set((s) => ({
      survivors,
      selectedSurvivor:
        s.selectedSurvivor !== null && survivors.some((v) => v.id === s.selectedSurvivor)
          ? s.selectedSurvivor
          : null,
    })),
  setHovered: (hovered) => set({ hovered }),
  setSelection: (selection) =>
    set({
      selected: selection && 'tile' in selection ? selection.tile : null,
      selectedBuilding: selection && 'building' in selection ? selection.building : null,
      selectedSurvivor: selection && 'survivor' in selection ? selection.survivor : null,
    }),
  setPlacement: (placement) => set({ placement }),
  setScouting: (scouting) => set({ scouting }),
  setExplored: (explored, fogRevision) => set({ explored, fogRevision }),
  toggleBuildMenu: (open) => set((s) => ({ buildMenuOpen: open ?? !s.buildMenuOpen })),
  togglePopulation: (open) => set((s) => ({ populationOpen: open ?? !s.populationOpen })),
  setExpeditions: (expeditions) => set({ expeditions }),
  setSites: (sites) => set({ sites }),
  setAssaults: (assaults, cleared) => set({ assaults, cleared }),
  toggleExpeditions: (open) => set((s) => ({ expeditionsOpen: open ?? !s.expeditionsOpen })),
  setView: (view) => set({ view }),
}));
