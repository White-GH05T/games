/**
 * Runtime endpoints, configured through Vite env variables (see .env.example). Development
 * builds default to the local services; production builds without a configured URL run
 * single-player only and never probe the visitor's machine.
 */
const endpoint = (value: string | undefined, devDefault: string): string | null =>
  value?.trim() || (import.meta.env.DEV ? devDefault : null);

export const config = {
  apiUrl: endpoint(import.meta.env.VITE_API_URL as string | undefined, 'http://localhost:3001'),
  gameServerUrl: endpoint(
    import.meta.env.VITE_GAME_SERVER_URL as string | undefined,
    'ws://localhost:2567',
  ),
} as const;
