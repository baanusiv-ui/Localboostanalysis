import Fastify, { type FastifyInstance } from 'fastify';
import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';
import { registerAuthAndTenantDecorators } from './plugins/auth-plugin.ts';
import {
  registerJwtPlugin,
  resolveJwtConfig,
  type JwtRuntimeConfig,
} from './security/jwt.ts';
import { InMemoryLocalBoostStore } from './store/repository.ts';
import { registerAuthRoutes } from './routes/auth.routes.ts';
import { registerIamRoutes } from './routes/iam.routes.ts';
import { registerOrganisationRoutes } from './routes/organisations.routes.ts';
import type { LocalBoostCoreStore } from './types.ts';

export interface BuildFastifyAppOptions {
  store?: LocalBoostCoreStore;
  jwtConfig?: Partial<JwtRuntimeConfig>;
  allowedOrigins?: string[];
  logger?: boolean;
  enableRateLimit?: boolean;
  readinessProbe?: () => Promise<void>;
}

function parseAllowedOrigins(explicit?: string[]): string[] {
  if (explicit && explicit.length > 0) return explicit;
  const fromEnv = (process.env.CORS_ALLOWED_ORIGINS || '')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);
  if (fromEnv.length > 0) return fromEnv;
  const defaults: string[] = [];
  if (process.env.APP_URL) defaults.push(process.env.APP_URL.trim());
  if (process.env.PRODUCTION_APP_URL) defaults.push(process.env.PRODUCTION_APP_URL.trim());
  defaults.push('http://localhost:3000', 'http://127.0.0.1:3000');
  return Array.from(new Set(defaults));
}

export async function buildFastifyApp(
  options: BuildFastifyAppOptions = {}
): Promise<FastifyInstance> {
  const fastify = Fastify({
    logger: options.logger ?? false,
    trustProxy: true,
    bodyLimit: 1024 * 1024, // 1 MiB
    ajv: {
      customOptions: {
        removeAdditional: false,
        coerceTypes: false,
        allErrors: false,
      },
    },
  });

  const allowedOrigins = parseAllowedOrigins(options.allowedOrigins);
  const store = options.store ?? new InMemoryLocalBoostStore();
  const jwtConfig = resolveJwtConfig(options.jwtConfig);

  await fastify.register(helmet, {
    contentSecurityPolicy: false,
  });

  await fastify.register(cors, {
    origin: (origin, cb) => {
      if (!origin) {
        cb(null, true);
        return;
      }
      if (allowedOrigins.includes(origin)) {
        cb(null, true);
        return;
      }
      cb(new Error('Origin not allowed by CORS policy.'), false);
    },
    credentials: true,
    methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Authorization', 'Content-Type', 'X-Organisation-Id'],
  });

  if (options.enableRateLimit !== false) {
    await fastify.register(rateLimit, {
      global: true,
      max: 120,
      timeWindow: '1 minute',
    });
  }

  fastify.addHook('onSend', async (request, reply, payload) => {
    if (request.url.startsWith('/api/')) {
      reply.header('Cache-Control', 'no-store');
    }
    return payload;
  });

  await registerJwtPlugin(fastify, jwtConfig);
  registerAuthAndTenantDecorators(fastify, store);

  fastify.get('/api/v1/health', async (_request, reply) => {
    try {
      if (options.readinessProbe) await options.readinessProbe();
      else if (process.env.NODE_ENV === 'production') throw new Error('Missing readiness probe');
      return { status: 'ok', service: 'localboost-fastify-api', version: 'v1', timestamp: new Date().toISOString() };
    } catch {
      return reply.code(503).send({ status: 'unavailable', service: 'localboost-fastify-api' });
    }
  });

  registerAuthRoutes(fastify, jwtConfig);
  registerOrganisationRoutes(fastify);
  registerIamRoutes(fastify);

  fastify.setErrorHandler((error: any, _request, reply) => {
    if (error?.validation) {
      return reply.code(400).send({
        error: 'Validation failed.',
        details: error.message,
      });
    }
    const statusCode =
      typeof error?.statusCode === 'number' && error.statusCode >= 400 && error.statusCode < 600
        ? error.statusCode
        : 500;
    const message =
      statusCode >= 500
        ? 'Internal server error.'
        : String(error?.message || 'Request failed.');
    return reply.code(statusCode).send({ error: message });
  });

  fastify.setNotFoundHandler((_request, reply) => {
    return reply.code(404).send({ error: 'API endpoint not found.' });
  });

  return fastify;
}
