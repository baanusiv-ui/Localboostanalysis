import 'dotenv/config';
import { createPool } from '../db/index.ts';
import { isSqlConfigured } from '../db/users.ts';
import { buildFastifyApp } from './app.ts';
import { InMemoryLocalBoostStore, PostgresLocalBoostStore } from './store/repository.ts';

async function startFastifyServer(): Promise<void> {
  const production = process.env.NODE_ENV === 'production';
  const sqlConfigured = isSqlConfigured();
  if (production && process.env.PBOS_FASTIFY_FALLBACK_ENABLED !== 'true') {
    throw new Error('Fastify fallback is disabled in production');
  }
  if (production && !sqlConfigured) {
    throw new Error('Fastify fallback requires persistent PostgreSQL storage in production');
  }
  const store = sqlConfigured
    ? new PostgresLocalBoostStore(createPool())
    : new InMemoryLocalBoostStore();

  const app = await buildFastifyApp({
    store,
    logger: process.env.NODE_ENV !== 'test',
  });

  const parsedPort = Number(process.env.FASTIFY_PORT || 3001);
  const port = Number.isInteger(parsedPort) && parsedPort > 0 && parsedPort < 65536 ? parsedPort : 3001;
  const host = process.env.FASTIFY_HOST || '0.0.0.0';

  await app.listen({ port, host });

  const shutdown = async () => {
    await app.close();
    process.exit(0);
  };
  process.on('SIGTERM', () => {
    void shutdown();
  });
  process.on('SIGINT', () => {
    void shutdown();
  });
}

void startFastifyServer();
