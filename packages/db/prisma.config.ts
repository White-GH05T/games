import { defineConfig } from 'prisma/config';

// Prisma 7 does not read .env files itself; load the repository's root .env if present.
try {
  process.loadEnvFile(new URL('../../.env', import.meta.url).pathname);
} catch {
  // No .env file: rely on the real environment (CI, production).
}

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: { path: 'prisma/migrations' },
  // Optional so that `prisma generate` works without a database (e.g. on a fresh clone or
  // in CI build steps); migrate commands fail with a clear error if it is missing.
  ...(process.env.DATABASE_URL ? { datasource: { url: process.env.DATABASE_URL } } : {}),
});
