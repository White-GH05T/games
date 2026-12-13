import type { World } from '@frontier/simulation';
import { create } from 'zustand';

export interface ViewPoint {
  x: number;
  z: number;
}

interface WorldStore {
  /** The generated world of the running game; immutable once set. */
  world: World | null;
  /** Tile index under the pointer. */
  hovered: number | null;
  /** Tile index the player clicked. */
  selected: number | null;
  /** Ground polygon visible on screen, in tile coordinates (for the minimap). */
  view: readonly ViewPoint[] | null;
  setWorld(world: World | null): void;
  setHovered(tile: number | null): void;
  setSelected(tile: number | null): void;
  setView(view: readonly ViewPoint[]): void;
}

/**
 * Presentation state about the world: which tile is hovered or selected, and what the
 * camera sees. Written by the game client at a throttled rate.
 */
export const useWorld = create<WorldStore>()((set) => ({
  world: null,
  hovered: null,
  selected: null,
  view: null,
  setWorld: (world) => set({ world, hovered: null, selected: null, view: null }),
  setHovered: (hovered) => set({ hovered }),
  setSelected: (selected) => set({ selected }),
  setView: (view) => set({ view }),
}));
