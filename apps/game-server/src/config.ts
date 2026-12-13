import { z } from 'zod';

const EnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  GAME_SERVER_PORT: z.coerce.number().int().min(0).max(65535).default(2567),
  CORS_ORIGINS: z
    .string()
    .default('http://localhost:5173')
    .transform((v) =>
      v
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
    )
    .pipe(z.array(z.url())),
});

export interface GameServerConfig {
  readonly env: 'development' | 'test' | 'production';
  readonly port: number;
  readonly corsOrigins: readonly string[];
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): GameServerConfig {
  const parsed = EnvSchema.safeParse(env);
  if (!parsed.success) {
    const problems = parsed.error.issues
      .map((i) => `  - ${i.path.join('.')}: ${i.message}`)
      .join('\n');
    throw new Error(`Invalid game server configuration:\n${problems}`);
  }
  return {
    env: parsed.data.NODE_ENV,
    port: parsed.data.GAME_SERVER_PORT,
    corsOrigins: parsed.data.CORS_ORIGINS,
  };
}
