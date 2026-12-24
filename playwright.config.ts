import { defineConfig, devices } from '@playwright/test';

/**
 * End-to-end tests run against the production build of the web app (`vite preview`) and
 * the built game server, plus the room server in Cloudflare's local runtime. Run `pnpm build:e2e` first (a production build wired to local services).
 */
const executablePath = process.env.PLAYWRIGHT_CHROMIUM_PATH;

export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  timeout: 60_000,
  // CI machines draw without a graphics card, so a game's first picture can take over 5 seconds.
  expect: { timeout: 20_000 },
  use: {
    baseURL: 'http://localhost:4173',
    trace: 'off',
    // The home page asks new visitors once about playing online; these tests are not about that.
    storageState: {
      cookies: [],
      origins: [
        {
          origin: 'http://localhost:4173',
          localStorage: [{ name: 'online.asked', value: '1' }],
        },
      ],
    },
    ...devices['Desktop Chrome'],
    launchOptions: {
      ...(executablePath ? { executablePath } : {}),
      // Software WebGL so the 3D scene renders on GPU-less CI machines.
      args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
    },
  },
  webServer: [
    {
      command: 'pnpm --filter @frontier/web preview',
      url: 'http://localhost:4173',
      reuseExistingServer: !process.env.CI,
      timeout: 60_000,
    },
    {
      command: 'pnpm --filter @frontier/game-server start',
      url: 'http://localhost:2567/health',
      reuseExistingServer: !process.env.CI,
      timeout: 60_000,
      env: { GAME_SERVER_PORT: '2567', CORS_ORIGINS: 'http://localhost:4173' },
    },
    {
      command: 'pnpm --filter @frontier/rooms dev',
      url: 'http://localhost:8787/health',
      reuseExistingServer: !process.env.CI,
      timeout: 60_000,
      env: { WRANGLER_SEND_METRICS: 'false' },
    },
  ],
});
