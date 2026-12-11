import 'dotenv/config';
import { createPool } from '../db/index.ts';
import { isSqlConfigured } from '../db/users.ts';
import { buildFastifyApp } from './app.ts';
import { InMemoryLocalBoostStore, PostgresLocalBoostStore } from './store/repository.ts';

// Bound the entire readiness operation, including waiting for a pool connection.
async function probePostgres(pool: ReturnType<typeof createPool>): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      pool.query('SELECT 1'),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('PostgreSQL readiness deadline exceeded')), 5000);
      }),
    ]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

async function startFastifyServer(): Promise<void> {
  const production = process.env.NODE_ENV === 'production';
  const sqlConfigured = isSqlConfigured();
  if (production && process.env.PBOS_FASTIFY_FALLBACK_ENABLED !== 'true') {
    throw new Error('Fastify fallback is disabled in production');
  }
  if (production && !sqlConfigured) {
    throw new Error('Fastify fallback requires persistent PostgreSQL storage in production');
  }
  const pool = sqlConfigured ? createPool() : undefined;
  if (pool) {
    try {
      await probePostgres(pool);
    } catch {
      await pool.end();
      throw new Error('Fastify fallback PostgreSQL startup probe failed');
    }
  }
  const store = pool
    ? new PostgresLocalBoostStore(pool)
    : new InMemoryLocalBoostStore();

  const app = await buildFastifyApp({
    store,
    readinessProbe: pool ? async () => { await probePostgres(pool); } : undefined,
    logger: process.env.NODE_ENV !== 'test',
  });

  const parsedPort = Number(process.env.FASTIFY_PORT || 3001);
  const port = Number.isInteger(parsedPort) && parsedPort > 0 && parsedPort < 65536 ? parsedPort : 3001;
  const host = process.env.FASTIFY_HOST || '0.0.0.0';

  await app.listen({ port, host });

  const shutdown = async () => {
    await app.close();
    if (pool) await pool.end();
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
