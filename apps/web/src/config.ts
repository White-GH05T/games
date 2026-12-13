/** Runtime endpoints, configured through Vite env variables (see .env.example). */
export const config = {
  apiUrl: (import.meta.env.VITE_API_URL as string | undefined) ?? 'http://localhost:3001',
  gameServerUrl:
    (import.meta.env.VITE_GAME_SERVER_URL as string | undefined) ?? 'ws://localhost:2567',
} as const;
