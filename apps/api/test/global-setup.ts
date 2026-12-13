import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

/**
 * Applies all migrations to the test database before the API integration tests run.
 * Requires TEST_DATABASE_URL (see .env.example).
 */
export default function setup(): void {
  try {
    process.loadEnvFile(fileURLToPath(new URL('../../../.env', import.meta.url)));
  } catch {
    // CI provides real environment variables.
  }
  const url = process.env.TEST_DATABASE_URL;
  if (!url) throw new Error('TEST_DATABASE_URL must be set to run API integration tests.');
  execFileSync('pnpm', ['--filter', '@frontier/db', 'exec', 'prisma', 'migrate', 'deploy'], {
    env: { ...process.env, DATABASE_URL: url },
    stdio: 'pipe',
  });
}
