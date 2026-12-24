/**
 * Runtime endpoints, configured through Vite env variables (see .env.example).
 *
 * - API: deployed as the `api` service of the same Vercel project and routed at `/api`, so
 *   production builds call their own origin (every preview calls its own API). Development
 *   defaults to the local API.
 * - Game server: not part of the Vercel project. Production builds without a configured
 *   URL run single-player only and never probe the visitor's machine.
 * - Rooms: the server for online arcade games (apps/rooms, on Cloudflare). Without a URL the
 *   online options are hidden.
 */
const endpoint = (
  value: string | undefined,
  devDefault: string,
  prodDefault: string | null,
): string | null => value?.trim() || (import.meta.env.DEV ? devDefault : prodDefault);

export const config = {
  /** Base URL the API's `/api/...` routes hang off; `''` means this page's origin. */
  apiUrl: endpoint(import.meta.env.VITE_API_URL as string | undefined, 'http://localhost:3001', ''),
  gameServerUrl: endpoint(
    import.meta.env.VITE_GAME_SERVER_URL as string | undefined,
    'ws://localhost:2567',
    null,
  ),
  roomsUrl: endpoint(
    import.meta.env.VITE_ROOMS_URL as string | undefined,
    'ws://localhost:8787',
    'wss://aruran-games-rooms.aruran-games.workers.dev',
  ),
} as const;
