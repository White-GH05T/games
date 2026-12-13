import { useEffect, useState } from 'react';
import { config } from '../config';

export type ServiceState = 'checking' | 'online' | 'offline';

export interface ServiceStatus {
  api: ServiceState;
  gameServer: ServiceState;
}

/** Converts the game server's WebSocket URL into its HTTP base URL. */
export const gameServerHttpUrl = (wsUrl: string): string =>
  wsUrl.replace(/^ws(s?):\/\//, 'http$1://');

async function probe(url: string | null, signal: AbortSignal): Promise<ServiceState> {
  if (url === null) return 'offline';
  try {
    const response = await fetch(url, { signal, cache: 'no-store' });
    if (!response.ok) return 'offline';
    const body = (await response.json()) as { status?: string };
    return body.status === 'ok' ? 'online' : 'offline';
  } catch {
    return 'offline';
  }
}

const POLL_MS = 15_000;
const TIMEOUT_MS = 4_000;

/** Polls the API and game server health endpoints while mounted. */
export function useServiceStatus(): ServiceStatus {
  const [status, setStatus] = useState<ServiceStatus>({ api: 'checking', gameServer: 'checking' });

  useEffect(() => {
    let cancelled = false;
    const check = async () => {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), TIMEOUT_MS);
      const [api, gameServer] = await Promise.all([
        probe(config.apiUrl === null ? null : `${config.apiUrl}/api/health`, controller.signal),
        probe(
          config.gameServerUrl === null
            ? null
            : `${gameServerHttpUrl(config.gameServerUrl)}/health`,
          controller.signal,
        ),
      ]);
      clearTimeout(timeout);
      if (!cancelled) setStatus({ api, gameServer });
    };
    void check();
    const interval = setInterval(() => void check(), POLL_MS);
    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, []);

  return status;
}
