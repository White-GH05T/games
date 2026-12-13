import type { Calendar, ClockView } from '@frontier/simulation';
import { create } from 'zustand';

export type GameStatus = 'idle' | 'loading' | 'running' | 'error';

export interface Notification {
  id: number;
  tone: 'info' | 'highlight' | 'warning';
  title: string;
  body?: string;
}

interface HudStore {
  status: GameStatus;
  loadingStage: string;
  error: string | null;
  clock: ClockView | null;
  calendar: Calendar | null;
  fps: number | null;
  rendererName: string | null;
  notifications: Notification[];
  setLoading(stage: string): void;
  setRunning(rendererName: string): void;
  setError(message: string): void;
  setTime(clock: ClockView, calendar: Calendar): void;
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
  fps: null,
  rendererName: null,
  notifications: [] as Notification[],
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
  setFps: (fps) => set({ fps }),
  notify: (n) =>
    set((s) => ({
      notifications: [...s.notifications, { ...n, id: nextId++ }].slice(-MAX_NOTIFICATIONS),
    })),
  dismiss: (id) => set((s) => ({ notifications: s.notifications.filter((n) => n.id !== id) })),
  reset: () => set(initial),
}));
