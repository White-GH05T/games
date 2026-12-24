import { defaultClientConditions, defaultServerConditions } from 'vite';
import { defineConfig } from 'vitest/config';

/**
 * Workspace packages expose a `@frontier/source` export condition that points at their
 * TypeScript sources, so tests run against source without a build step.
 */
const SOURCE_CONDITION = '@frontier/source';

export default defineConfig({
  resolve: { conditions: [SOURCE_CONDITION, ...defaultClientConditions] },
  ssr: { resolve: { conditions: [SOURCE_CONDITION, ...defaultServerConditions] } },
  test: {
    projects: [
      {
        extends: true,
        test: { name: 'packages', include: ['packages/*/src/**/*.test.ts'], environment: 'node' },
      },
      {
        extends: true,
        test: { name: 'web', include: ['apps/web/src/**/*.test.ts'], environment: 'node' },
      },
      {
        extends: true,
        test: {
          name: 'api',
          include: ['apps/api/src/**/*.test.ts'],
          environment: 'node',
          globalSetup: ['apps/api/test/global-setup.ts'],
          // Integration tests share one database; run files sequentially.
          fileParallelism: false,
        },
      },
      {
        extends: true,
        test: {
          name: 'game-server',
          include: ['apps/game-server/src/**/*.test.ts'],
          environment: 'node',
        },
      },
      {
        extends: true,
        test: { name: 'rooms', include: ['apps/rooms/src/**/*.test.ts'], environment: 'node' },
      },
    ],
  },
});
