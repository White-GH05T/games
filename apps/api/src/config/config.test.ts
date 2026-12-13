import { describe, expect, it } from 'vitest';
import { loadConfig } from './config.js';

describe('loadConfig', () => {
  it('applies defaults and parses origins', () => {
    const config = loadConfig({
      DATABASE_URL: 'postgresql://u:p@localhost:5432/db',
      CORS_ORIGINS: 'http://a.test, http://b.test',
    });
    expect(config).toEqual({
      env: 'development',
      port: 3001,
      databaseUrl: 'postgresql://u:p@localhost:5432/db',
      corsOrigins: ['http://a.test', 'http://b.test'],
    });
  });

  it('lists every problem at once', () => {
    expect(() =>
      loadConfig({ API_PORT: '99999', DATABASE_URL: 'mysql://x', CORS_ORIGINS: 'nope' }),
    ).toThrow(/API_PORT[\s\S]*DATABASE_URL[\s\S]*CORS_ORIGINS/);
  });
});
