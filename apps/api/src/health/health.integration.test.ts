import type { INestApplication } from '@nestjs/common';
import { afterEach, describe, expect, it } from 'vitest';
import { createApp } from '../app.js';
import { loadConfig, type AppConfig } from '../config/config.js';

const testConfig = (overrides: Partial<AppConfig> = {}): AppConfig => ({
  ...loadConfig({
    NODE_ENV: 'test',
    DATABASE_URL: process.env.TEST_DATABASE_URL,
    CORS_ORIGINS: 'http://localhost:5173',
  }),
  ...overrides,
});

let app: INestApplication | null = null;

async function start(config: AppConfig): Promise<string> {
  app = await createApp(config);
  await app.listen(0);
  const address = app.getHttpServer().address() as { port: number };
  return `http://127.0.0.1:${address.port}`;
}

afterEach(async () => {
  await app?.close();
  app = null;
});

describe('GET /api/health', () => {
  it('reports ok when the database is reachable', async () => {
    const base = await start(testConfig());
    const res = await fetch(`${base}/api/health`, { headers: { Origin: 'http://localhost:5173' } });
    expect(res.status).toBe(200);
    expect(res.headers.get('access-control-allow-origin')).toBe('http://localhost:5173');
    expect(await res.json()).toMatchObject({ status: 'ok', service: 'api', database: 'up' });
  });

  it('reports degraded with 503 when the database is unreachable', async () => {
    const base = await start(
      testConfig({ databaseUrl: 'postgresql://nobody:wrong@127.0.0.1:1/none' }),
    );
    const res = await fetch(`${base}/api/health`);
    expect(res.status).toBe(503);
    expect(await res.json()).toMatchObject({ status: 'degraded', database: 'down' });
  });

  it('does not allow unlisted origins', async () => {
    const base = await start(testConfig());
    const res = await fetch(`${base}/api/health`, { headers: { Origin: 'https://evil.example' } });
    expect(res.headers.get('access-control-allow-origin')).toBeNull();
  });
});
