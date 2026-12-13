import { Client, type Room } from '@colyseus/sdk';
import type { Server } from '@colyseus/core';
import { createServer } from 'node:net';
import { PROTOCOL_VERSION } from '@frontier/shared';
import type { SimDelta, SimSnapshot } from '@frontier/simulation';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createGameServer } from '../server.js';
import { SETTLEMENT_ROOM } from './SettlementRoom.js';

const freePort = () =>
  new Promise<number>((resolve, reject) => {
    const srv = createServer();
    srv.once('error', reject);
    srv.listen(0, () => {
      const { port } = srv.address() as { port: number };
      srv.close(() => resolve(port));
    });
  });

let server: Server;
let port: number;

beforeAll(async () => {
  port = await freePort();
  server = createGameServer({ env: 'test', port, corsOrigins: ['http://localhost:5173'] });
  await server.listen(port);
});

afterAll(async () => {
  await server.gracefullyShutdown(false);
});

/** Joins a settlement and collects messages. */
async function join(options: Record<string, unknown>) {
  const client = new Client(`ws://localhost:${port}`);
  const room: Room = await client.create(SETTLEMENT_ROOM, options);
  const deltas: SimDelta[] = [];
  const snapshot = new Promise<SimSnapshot>((resolve) => room.onMessage('snapshot', resolve));
  room.onMessage('delta', (d: SimDelta) => deltas.push(d));
  const invalid: string[] = [];
  room.onMessage('invalidCommand', (reason: string) => invalid.push(reason));
  return { room, snapshot: await snapshot, deltas, invalid };
}

const until = async (predicate: () => boolean, timeoutMs = 5000) => {
  const start = Date.now();
  while (!predicate()) {
    if (Date.now() - start > timeoutMs) throw new Error('Timed out waiting for condition');
    await new Promise((r) => setTimeout(r, 20));
  }
};

const valid = {
  seed: 'server-seed',
  difficulty: 'normal',
  worldSize: 'small',
  protocolVersion: PROTOCOL_VERSION,
};

describe('SettlementRoom', () => {
  it('serves health checks with CORS for allowed origins only', async () => {
    const ok = await fetch(`http://localhost:${port}/health`, {
      headers: { Origin: 'http://localhost:5173' },
    });
    expect(await ok.json()).toMatchObject({ status: 'ok', service: 'game-server' });
    expect(ok.headers.get('access-control-allow-origin')).toBe('http://localhost:5173');
    const other = await fetch(`http://localhost:${port}/health`, {
      headers: { Origin: 'https://evil.example' },
    });
    expect(other.headers.get('access-control-allow-origin')).not.toBe('https://evil.example');
  });

  it('runs the simulation server-side and streams deltas', async () => {
    const { room, snapshot, deltas } = await join(valid);
    expect(snapshot).toMatchObject({
      seed: 'server-seed',
      difficulty: 'normal',
      world: { size: 'small' },
      clock: { tick: 0 },
    });
    await until(() => (deltas.at(-1)?.tick ?? 0) >= 3);
    await room.leave();
  });

  it('applies valid commands and rejects malformed ones', async () => {
    const { room, deltas, invalid } = await join(valid);
    room.send('command', { seq: 1, command: { type: 'setSpeed', speed: 4 } });
    await until(() => deltas.some((d) => d.clock?.speed === 4));

    room.send('command', { seq: 2, command: { type: 'addResources', wood: 1_000_000 } });
    await until(() => invalid.length === 1);

    room.send('command', { seq: 3, command: { type: 'resume' } });
    await until(() =>
      deltas.some((d) => d.events.some((e) => e.type === 'commandRejected' && e.seq === 3)),
    );
    await room.leave();
  });

  it('refuses to create a room with invalid options or a protocol mismatch', async () => {
    const client = new Client(`ws://localhost:${port}`);
    await expect(client.create(SETTLEMENT_ROOM, { ...valid, seed: '' })).rejects.toThrow();
    await expect(
      client.create(SETTLEMENT_ROOM, { ...valid, difficulty: 'nightmare' }),
    ).rejects.toThrow();
    await expect(client.create(SETTLEMENT_ROOM, { ...valid, worldSize: 'huge' })).rejects.toThrow();
    await expect(
      client.create(SETTLEMENT_ROOM, { ...valid, protocolVersion: 999 }),
    ).rejects.toThrow(/protocol/);
  });
});
