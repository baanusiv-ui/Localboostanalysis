import type { NextFunction, Request, Response } from 'express';
import { env } from '../config/env.js';
import { verifyFirebaseIdToken } from '../integrations/firebaseAdmin.js';
import { logSecurityAudit } from '../services/auditLogger.js';

export interface AuthenticatedOwner {
  uid: string;
  email?: string;
  orgId: string;
  outletId: string;
}

declare module 'express-serve-static-core' {
  interface Request {
    owner?: AuthenticatedOwner;
  }
}

export async function requireOwnerAuth(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  const ownerUid = env.OWNER_UID.trim();
  if (!ownerUid) {
    logSecurityAudit({
      event: 'AUTH_UNCONFIGURED_FAIL_CLOSED',
      correlationId: req.correlationId,
      path: req.originalUrl,
      method: req.method,
      ip: req.ip,
      reason: 'OWNER_UID is not configured; failing closed.',
    });
    res.status(503).json({
      error: {
        code: 'AUTH_UNCONFIGURED',
        message: 'Owner authentication is not configured.',
        correlationId: req.correlationId,
      },
    });
    return;
  }

  const authHeader = req.header('authorization') ?? '';
  const match = /^Bearer\s+(.+)$/i.exec(authHeader.trim());
  if (!match || !match[1]) {
    logSecurityAudit({
      event: 'AUTH_MISSING_TOKEN',
      correlationId: req.correlationId,
      path: req.originalUrl,
      method: req.method,
      ip: req.ip,
      reason: 'Missing or malformed Authorization Bearer header.',
    });
    res.status(401).json({
      error: {
        code: 'UNAUTHORIZED',
        message: 'Authentication required.',
        correlationId: req.correlationId,
      },
    });
    return;
  }

  const token = match[1];
  try {
    const decoded = await verifyFirebaseIdToken(token);

    if (decoded.uid !== ownerUid) {
      logSecurityAudit({
        event: 'AUTH_FORBIDDEN_NON_OWNER',
        correlationId: req.correlationId,
        path: req.originalUrl,
        method: req.method,
        uid: decoded.uid,
        ip: req.ip,
        reason: 'Authenticated user is not the authorized owner.',
      });
      res.status(403).json({
        error: {
          code: 'FORBIDDEN',
          message: 'Owner access required.',
          correlationId: req.correlationId,
        },
      });
      return;
    }

    const expectedEmail = env.OWNER_EMAIL.trim().toLowerCase();
    if (expectedEmail && (decoded.email ?? '').toLowerCase() !== expectedEmail) {
      logSecurityAudit({
        event: 'AUTH_FORBIDDEN_NON_OWNER',
        correlationId: req.correlationId,
        path: req.originalUrl,
        method: req.method,
        uid: decoded.uid,
        ip: req.ip,
        reason: 'Token email does not match OWNER_EMAIL.',
      });
      res.status(403).json({
        error: {
          code: 'FORBIDDEN',
          message: 'Owner access required.',
          correlationId: req.correlationId,
        },
      });
      return;
    }

    req.owner = {
      uid: decoded.uid,
      email: decoded.email,
      orgId: env.DEFAULT_ORG_ID,
      outletId: env.DEFAULT_OUTLET_ID,
    };

    logSecurityAudit({
      event: 'AUTH_SUCCESS',
      correlationId: req.correlationId,
      path: req.originalUrl,
      method: req.method,
      uid: decoded.uid,
      ip: req.ip,
    });

    next();
  } catch (err) {
    const code = (err as { code?: string })?.code ?? '';
    if (code === 'auth/id-token-revoked') {
      logSecurityAudit({
        event: 'AUTH_REVOKED_TOKEN',
        correlationId: req.correlationId,
        path: req.originalUrl,
        method: req.method,
        ip: req.ip,
        reason: 'Firebase ID token has been revoked.',
      });
    } else if (code === 'auth/id-token-expired') {
      logSecurityAudit({
        event: 'AUTH_EXPIRED_TOKEN',
        correlationId: req.correlationId,
        path: req.originalUrl,
        method: req.method,
        ip: req.ip,
        reason: 'Firebase ID token has expired.',
      });
    } else {
      logSecurityAudit({
        event: 'AUTH_INVALID_TOKEN',
        correlationId: req.correlationId,
        path: req.originalUrl,
        method: req.method,
        ip: req.ip,
        reason: err instanceof Error ? err.message : 'Invalid Firebase ID token.',
      });
    }

    res.status(401).json({
      error: {
        code: 'UNAUTHORIZED',
        message: 'Invalid, expired, or revoked credentials.',
        correlationId: req.correlationId,
      },
    });
  }
}
