import type { DifficultyId } from '@frontier/game-data';
import type { Calendar, ClockView, EconomyView, WeatherView } from '@frontier/simulation';
import { create } from 'zustand';

export type GameStatus = 'idle' | 'loading' | 'running' | 'error';

export interface Notification {
  id: number;
  tone: 'info' | 'highlight' | 'warning' | 'danger';
  title: string;
  body?: string;
  /** A place on the map (tile coordinates) the toast offers to show. */
  focus?: { x: number; z: number };
}

interface HudStore {
  status: GameStatus;
  loadingStage: string;
  error: string | null;
  clock: ClockView | null;
  calendar: Calendar | null;
  /** The settlement's stockpile and ledger, as last sent by the simulation. */
  economy: EconomyView | null;
  difficulty: DifficultyId | null;
  /** The current weather, as last sent by the simulation. */
  weather: WeatherView | null;
  ledgerOpen: boolean;
  fps: number | null;
  rendererName: string | null;
  notifications: Notification[];
  /** Whether this game can be saved (single-player: the simulation runs in this browser). */
  canSave: boolean;
  /** Real time of the last successful save, in ms since the epoch. */
  lastSaved: number | null;
  setSaving(canSave: boolean, lastSaved?: number | null): void;
  setLoading(stage: string): void;
  setRunning(rendererName: string): void;
  setError(message: string): void;
  setTime(clock: ClockView, calendar: Calendar): void;
  setEconomy(economy: EconomyView, difficulty: DifficultyId): void;
  setWeather(weather: WeatherView): void;
  toggleLedger(open?: boolean): void;
  setFps(fps: number | null): void;
  notify(notification: Omit<Notification, 'id'>): void;
  dismiss(id: number): void;
  reset(): void;
}

const MAX_NOTIFICATIONS = 4;
let nextId = 1;

const initial = {
  status: 'idle' as GameStatus,
  loadingStage: '',
  error: null,
  clock: null,
  calendar: null,
  economy: null,
  difficulty: null,
  weather: null,
  ledgerOpen: false,
  fps: null,
  rendererName: null,
  notifications: [] as Notification[],
  canSave: false,
  lastSaved: null as number | null,
};

/**
 * Low-frequency HUD state. The game client writes here at a throttled rate; per-frame data
 * never flows through React.
 */
export const useHud = create<HudStore>()((set) => ({
  ...initial,
  setLoading: (loadingStage) => set({ status: 'loading', loadingStage, error: null }),
  setRunning: (rendererName) => set({ status: 'running', loadingStage: '', rendererName }),
  setError: (error) => set({ status: 'error', error }),
  setTime: (clock, calendar) => set({ clock, calendar }),
  setEconomy: (economy, difficulty) => set({ economy, difficulty }),
  setWeather: (weather) => set({ weather }),
  toggleLedger: (open) => set((s) => ({ ledgerOpen: open ?? !s.ledgerOpen })),
  setFps: (fps) => set({ fps }),
  setSaving: (canSave, lastSaved) =>
    set((s) => ({ canSave, lastSaved: lastSaved === undefined ? s.lastSaved : lastSaved })),
  notify: (n) =>
    set((s) => ({
      notifications: [...s.notifications, { ...n, id: nextId++ }].slice(-MAX_NOTIFICATIONS),
    })),
  dismiss: (id) => set((s) => ({ notifications: s.notifications.filter((n) => n.id !== id) })),
  reset: () => set(initial),
}));
