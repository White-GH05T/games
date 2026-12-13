import 'reflect-metadata';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import helmet from 'helmet';
import { AppModule } from './app.module.js';
import { loadConfig, type AppConfig } from './config/config.js';

/** Builds a fully configured (but not yet listening) application. Shared by main and tests. */
export async function createApp(config: AppConfig): Promise<NestExpressApplication> {
  const app = await NestFactory.create<NestExpressApplication>(AppModule.forConfig(config), {
    logger: config.env === 'test' ? ['error', 'warn'] : ['log', 'error', 'warn'],
  });
  app.disable('x-powered-by');
  app.use(helmet());
  app.enableCors({ origin: [...config.corsOrigins], credentials: true });
  app.setGlobalPrefix('api');
  app.enableShutdownHooks();
  return app;
}

type RequestListener = (req: IncomingMessage, res: ServerResponse) => void;
let listener: Promise<RequestListener> | undefined;

async function createListener(): Promise<RequestListener> {
  const app = await createApp(loadConfig());
  await app.init();
  return app.getHttpAdapter().getInstance() as RequestListener;
}

/**
 * Request handler for the `api` service on Vercel (root `vercel.json`). Vercel's NestJS
 * builder uses this file as the function entry point and calls the default export per
 * request; the application is built once per function instance and reused. `main.ts` is the
 * entry point for running the API as a long-lived server.
 *
 * Vercel keeps the public path, so requests arrive as `/api/...`, matching the global prefix.
 */
export default async function handler(req: IncomingMessage, res: ServerResponse): Promise<void> {
  listener ??= createListener().catch((error: unknown) => {
    // Let the next request retry instead of caching a failed start (e.g. a missing env var).
    listener = undefined;
    throw error;
  });
  (await listener)(req, res);
}
