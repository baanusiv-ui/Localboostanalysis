import { randomBytes } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import fastifyJwt from '@fastify/jwt';
import type { AccessTokenPayload, RefreshTokenPayload } from '../types.ts';

export interface JwtRuntimeConfig {
  accessSecret: string;
  refreshSecret: string;
  accessTokenTtl: string;
  refreshTokenTtl: string;
  refreshTokenTtlMs: number;
  issuer: string;
  audience: string;
}

let ephemeralAccessSecret: string | null = null;
let ephemeralRefreshSecret: string | null = null;

function resolveSecret(envKey: string, fallbackKind: 'access' | 'refresh', explicit?: string): string {
  const value = (explicit || process.env[envKey] || '').trim();
  if (value.length >= 32) {
    return value;
  }
  if (process.env.NODE_ENV === 'production') {
    throw new Error(
      `Security configuration error: ${envKey} must be configured with at least 32 characters in production.`
    );
  }
  if (fallbackKind === 'access') {
    if (!ephemeralAccessSecret) {
      ephemeralAccessSecret = randomBytes(32).toString('hex');
    }
    return ephemeralAccessSecret;
  }
  if (!ephemeralRefreshSecret) {
    ephemeralRefreshSecret = randomBytes(32).toString('hex');
  }
  return ephemeralRefreshSecret;
}

export function resolveJwtConfig(overrides?: Partial<JwtRuntimeConfig>): JwtRuntimeConfig {
  const accessSecret = resolveSecret('JWT_ACCESS_SECRET', 'access', overrides?.accessSecret);
  const refreshSecret = resolveSecret('JWT_REFRESH_SECRET', 'refresh', overrides?.refreshSecret);
  const refreshDays = 7;

  return {
    accessSecret,
    refreshSecret,
    accessTokenTtl: overrides?.accessTokenTtl || '15m',
    refreshTokenTtl: overrides?.refreshTokenTtl || `${refreshDays}d`,
    refreshTokenTtlMs: overrides?.refreshTokenTtlMs || refreshDays * 24 * 60 * 60 * 1000,
    issuer: overrides?.issuer || 'localboost-api',
    audience: overrides?.audience || 'localboost-v1',
  };
}

export async function registerJwtPlugin(
  fastify: FastifyInstance,
  config: JwtRuntimeConfig
): Promise<void> {
  await fastify.register(fastifyJwt, {
    secret: config.accessSecret,
    sign: {
      algorithm: 'HS256',
      iss: config.issuer,
      aud: config.audience,
    },
    verify: {
      algorithms: ['HS256'],
      allowedIss: config.issuer,
      allowedAud: config.audience,
    },
  });

  await fastify.register(fastifyJwt, {
    namespace: 'refresh',
    secret: config.refreshSecret,
    sign: {
      algorithm: 'HS256',
      iss: config.issuer,
      aud: `${config.audience}:refresh`,
    },
    verify: {
      algorithms: ['HS256'],
      allowedIss: config.issuer,
      allowedAud: `${config.audience}:refresh`,
    },
  });
}

export interface SignedTokenPair {
  accessToken: string;
  refreshToken: string;
  tokenType: 'Bearer';
  expiresIn: string;
  refreshExpiresAt: string;
}

export function signSessionTokenPair(
  fastify: FastifyInstance,
  config: JwtRuntimeConfig,
  params: {
    uid: string;
    userId: number;
    email: string;
    sessionId: string;
    familyId: string;
  }
): SignedTokenPair {
  const accessPayload: AccessTokenPayload = {
    sub: params.uid,
    userId: params.userId,
    email: params.email,
    sid: params.sessionId,
    type: 'access',
  };

  const refreshPayload: RefreshTokenPayload = {
    sub: params.uid,
    userId: params.userId,
    sid: params.sessionId,
    fam: params.familyId,
    type: 'refresh',
  };

  const accessToken = fastify.jwt.sign(accessPayload, {
    expiresIn: config.accessTokenTtl,
  });

  const refreshJwt = (fastify.jwt as unknown as {
    refresh: { sign: (payload: RefreshTokenPayload, opts: { expiresIn: string }) => string };
  }).refresh;

  const refreshToken = refreshJwt.sign(refreshPayload, {
    expiresIn: config.refreshTokenTtl,
  });

  const refreshExpiresAt = new Date(Date.now() + config.refreshTokenTtlMs).toISOString();

  return {
    accessToken,
    refreshToken,
    tokenType: 'Bearer',
    expiresIn: config.accessTokenTtl,
    refreshExpiresAt,
  };
}

export function verifyRefreshToken(
  fastify: FastifyInstance,
  token: string
): RefreshTokenPayload {
  const refreshJwt = (fastify.jwt as unknown as {
    refresh: { verify: <T>(raw: string) => T };
  }).refresh;
  const decoded = refreshJwt.verify<RefreshTokenPayload>(token);
  if (
    !decoded ||
    decoded.type !== 'refresh' ||
    typeof decoded.sub !== 'string' ||
    typeof decoded.userId !== 'number' ||
    typeof decoded.sid !== 'string' ||
    typeof decoded.fam !== 'string'
  ) {
    throw new Error('Invalid refresh token payload.');
  }
  return decoded;
}
