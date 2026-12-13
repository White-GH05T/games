import { defineRoom, defineServer, matchMaker, type Server } from '@colyseus/core';
import { WebSocketTransport } from '@colyseus/ws-transport';
import type { GameServerConfig } from './config.js';
import { SETTLEMENT_ROOM, SettlementRoom } from './rooms/SettlementRoom.js';

/** Builds the multiplayer server (not yet listening). Shared by the entry point and tests. */
export function createGameServer(config: GameServerConfig): Server {
  const allowed = new Set(config.corsOrigins);
  const fallbackOrigin = config.corsOrigins[0] ?? 'null';
  // Colyseus reflects any Origin by default. Only allow configured web clients to use the
  // matchmaking and HTTP endpoints from a browser.
  matchMaker.controller.getCorsHeaders = (headers: Headers) => {
    const origin = headers.get('origin');
    return {
      'Access-Control-Allow-Origin': origin && allowed.has(origin) ? origin : fallbackOrigin,
    };
  };

  return defineServer({
    transport: new WebSocketTransport(),
    gracefullyShutdown: config.env !== 'test',
    rooms: {
      [SETTLEMENT_ROOM]: defineRoom(SettlementRoom),
    },
    express: (app) => {
      app.disable('x-powered-by');
      app.get('/health', (_req, res) => {
        res.setHeader('Cache-Control', 'no-store');
        res.json({
          status: 'ok',
          service: 'game-server',
          uptimeSeconds: Math.round(process.uptime()),
        });
      });
    },
  });
}
