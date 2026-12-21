import type { DifficultyId, WorldSizeId } from '@frontier/game-data';
import { create } from 'zustand';

export type Screen = 'menu' | 'newGame' | 'loadGame' | 'settings' | 'game' | 'carrom' | 'holeIt';
export type HostKind = 'local' | 'server';

export interface GameLaunchConfig {
  seed: string;
  difficulty: DifficultyId;
  worldSize: WorldSizeId;
  host: HostKind;
  /** Save slot this game writes to (single-player only). */
  saveId: string;
  /** Resume the save in `saveId` instead of starting a new world. */
  resume?: boolean;
}

interface AppStore {
  screen: Screen;
  /** Set when the player starts a game; the game screen reads it to boot. */
  launch: GameLaunchConfig | null;
  goTo(screen: Exclude<Screen, 'game'>): void;
  startGame(config: GameLaunchConfig): void;
  exitToMenu(): void;
}

export const useApp = create<AppStore>()((set) => ({
  screen: 'menu',
  launch: null,
  goTo: (screen) => set({ screen }),
  startGame: (launch) => set({ screen: 'game', launch }),
  exitToMenu: () => set({ screen: 'menu', launch: null }),
}));
