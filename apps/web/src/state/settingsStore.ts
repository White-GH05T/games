import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

export type GraphicsQuality = 'low' | 'medium' | 'high';
export type RendererPreference = 'auto' | 'webgpu' | 'webgl';
export type CameraProjection = 'orthographic' | 'perspective';

export interface Settings {
  graphicsQuality: GraphicsQuality;
  renderer: RendererPreference;
  /** Multiplier on keyboard/edge panning speed. */
  panSpeed: number;
  /** Multiplier on mouse-wheel zoom speed. */
  zoomSpeed: number;
  edgeScrolling: boolean;
  /** Orthographic gives the classic isometric strategy look; perspective adds depth. */
  cameraProjection: CameraProjection;
  /** Status icons floating over buildings and survivors. */
  worldIcons: boolean;
  showFps: boolean;
  /** Pause single-player games while the in-game menu is open. */
  pauseOnMenu: boolean;
}

export const DEFAULT_SETTINGS: Settings = {
  graphicsQuality: 'medium',
  renderer: 'auto',
  panSpeed: 1,
  zoomSpeed: 1,
  edgeScrolling: false,
  cameraProjection: 'orthographic',
  worldIcons: true,
  showFps: false,
  pauseOnMenu: true,
};

interface SettingsStore extends Settings {
  update(patch: Partial<Settings>): void;
  reset(): void;
}

/** Storage that tolerates private windows and blocked storage instead of crashing. */
const safeStorage = createJSONStorage(() => {
  try {
    const probe = '__frontier_probe__';
    localStorage.setItem(probe, probe);
    localStorage.removeItem(probe);
    return localStorage;
  } catch {
    const memory = new Map<string, string>();
    return {
      getItem: (k: string) => memory.get(k) ?? null,
      setItem: (k: string, v: string) => void memory.set(k, v),
      removeItem: (k: string) => void memory.delete(k),
    };
  }
});

export const useSettings = create<SettingsStore>()(
  persist(
    (set) => ({
      ...DEFAULT_SETTINGS,
      update: (patch) => set(patch),
      reset: () => set(DEFAULT_SETTINGS),
    }),
    {
      name: 'frontier.settings',
      version: 1,
      storage: safeStorage,
      partialize: ({ update: _u, reset: _r, ...settings }) => settings,
    },
  ),
);
