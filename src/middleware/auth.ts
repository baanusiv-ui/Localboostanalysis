import type { Request, Response, NextFunction } from 'express';
import type { DecodedIdToken } from 'firebase-admin/auth';
import { adminAuth } from '../lib/firebase-admin.ts';
import {
  getDoc,
  patchDoc,
  queryCollection,
  setDoc,
} from '../db/firestore-rest.ts';
import { ensureUserWorkspace } from '../db/seed.ts';
import { getOrCreateSqlUser, isSqlConfigured } from '../db/users.ts';
import { verifyStandaloneDeviceAccess } from '../services/sync-engine.ts';

import type { PbosRole } from '../lib/pbos-rbac.ts';

export type WorkspaceMemberRole = PbosRole;

export interface AuthRequest extends Request {
  user?: DecodedIdToken;
  idToken?: string;
  organisationId?: number;
  memberRole?: WorkspaceMemberRole;
  outletId?: string;
  assignedOutletIds?: string[];
  deviceId?: string;
  deviceToken?: string;
}

const SINGLE_USER_OWNER_EMAIL = (
  process.env.SINGLE_USER_EMAIL || 'psivakumar1974@gmail.com'
)
  .trim()
  .toLowerCase();

const USER_PROFILE_SYNC_TTL_MS = 10 * 60 * 1000;
const WORKSPACE_AUTH_CACHE_TTL_MS = 5 * 60 * 1000;
const TENANT_VERIFY_CACHE_TTL_MS = 2 * 60 * 1000;

const userProfileSyncCache = new Map<
  string,
  { email: string; name: string; expiresAtMs: number }
>();
const inflightProfileSyncs = new Map<string, Promise<void>>();
const workspaceAuthCache = new Map<
  string,
  { organisationId: number; memberRole: WorkspaceMemberRole; expiresAtMs: number }
>();
const orgHeaderAccessCache = new Map<
  string,
  { organisationId: number; memberRole: WorkspaceMemberRole; expiresAtMs: number }
>();
const restaurantTenantCache = new Map<
  string,
  { doc: Record<string, any>; expiresAtMs: number }
>();

function isQuotaExceededError(err: any): boolean {
  const status = Number(err?.status || err?.code || 0);
  const msg = String(err?.message || '').toLowerCase();
  return status === 429 || msg.includes('429') || msg.includes('quota exceeded') || msg.includes('resource_exhausted');
}

export const requireAuth = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
) => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Unauthorized: Missing Bearer token' });
  }

  const token = authHeader.split('Bearer ')[1];
  let decoded: DecodedIdToken;
  try {
    decoded = await adminAuth.verifyIdToken(token);
    if (
      decoded.email_verified !== true ||
      !decoded.email ||
      decoded.email.trim().toLowerCase() !== SINGLE_USER_OWNER_EMAIL
    ) {
      return res.status(403).json({
        error: `Access restricted: This workspace is locked to single owner (${SINGLE_USER_OWNER_EMAIL}).`,
        code: 'SINGLE_USER_RESTRICTED',
      });
    }
    req.user = decoded;
    req.idToken = token;
  } catch (error) {
    console.error('Firebase ID token verification failed:', error);
    return res.status(401).json({ error: 'Unauthorized: Invalid or expired token' });
  }

  try {
    const email = decoded.email || `${decoded.uid}@localboost.app`;
    const displayName =
      (typeof decoded.name === 'string' && decoded.name) ||
      email.split('@')[0] ||
      'Restaurant Owner';
    const nowMs = Date.now();
    const now = new Date(nowMs).toISOString();

    const cachedProfileSync = userProfileSyncCache.get(decoded.uid);
    const needsProfileSync =
      !cachedProfileSync ||
      cachedProfileSync.expiresAtMs <= nowMs ||
      cachedProfileSync.email !== email ||
      cachedProfileSync.name !== displayName;

    if (needsProfileSync) {
      let syncPromise = inflightProfileSyncs.get(decoded.uid);
      if (!syncPromise) {
        syncPromise = (async () => {
          if (isSqlConfigured()) {
            try {
              await getOrCreateSqlUser({
                uid: decoded.uid,
                email,
                name: displayName,
                role: 'owner',
              });
            } catch (sqlError) {
              console.error('Non-fatal Cloud SQL user sync error during auth:', sqlError);
            }
          }

          try {
            const existingUser = await getDoc<Record<string, any>>(`users/${decoded.uid}`, token);
            if (!existingUser) {
              await setDoc(
                `users/${decoded.uid}`,
                {
                  uid: decoded.uid,
                  email,
                  name: displayName,
                  role: 'owner',
                  createdAt: now,
                  updatedAt: now,
                },
                token
              );
            } else if (existingUser.email !== email || existingUser.name !== displayName) {
              await patchDoc(
                `users/${decoded.uid}`,
                {
                  email,
                  name: displayName,
                  updatedAt: now,
                },
                token
              );
            }
            userProfileSyncCache.set(decoded.uid, {
              email,
              name: displayName,
              expiresAtMs: nowMs + USER_PROFILE_SYNC_TTL_MS,
            });
          } catch (profileSyncErr: any) {
            if (isQuotaExceededError(profileSyncErr)) {
              userProfileSyncCache.set(decoded.uid, {
                email,
                name: displayName,
                expiresAtMs: nowMs + 5 * 60 * 1000,
              });
              console.warn(
                'Firestore quota (429) during optional user profile sync — continuing with verified token.'
              );
            } else {
              throw profileSyncErr;
            }
          }
        })();
        inflightProfileSyncs.set(decoded.uid, syncPromise);
        syncPromise.finally(() => {
          inflightProfileSyncs.delete(decoded.uid);
        });
      }
      await syncPromise;
    }

    const requestedOrgHeader = req.headers['x-organisation-id'];
    if (requestedOrgHeader !== undefined && requestedOrgHeader !== '') {
      const requestedOrgId = Number(requestedOrgHeader);
      if (!Number.isInteger(requestedOrgId) || requestedOrgId <= 0) {
        return res.status(400).json({ error: 'Invalid X-Organisation-Id header.' });
      }

      const orgCacheKey = `${decoded.uid}:${requestedOrgId}`;
      const cachedOrgAccess = orgHeaderAccessCache.get(orgCacheKey);
      if (cachedOrgAccess && cachedOrgAccess.expiresAtMs > nowMs) {
        req.organisationId = cachedOrgAccess.organisationId;
        req.memberRole = cachedOrgAccess.memberRole;
        return next();
      }

      try {
        const org = await getDoc<{ id: number; ownerUid: string }>(
          `organisations/${requestedOrgId}`,
          token
        );
        if (!org || org.ownerUid !== decoded.uid) {
          return res.status(403).json({
            error: 'Forbidden: You do not have access to the requested organisation.',
          });
        }

        const members = await queryCollection<{ userUid: string; role: string }>(
          `organisations/${requestedOrgId}`,
          'members',
          [{ field: 'ownerUid', op: 'EQUAL', value: decoded.uid }],
          token
        );
        const selfMember = members.find((m) => m.userUid === decoded.uid);
        const resolvedRole = (selfMember?.role || 'owner') as WorkspaceMemberRole;

        orgHeaderAccessCache.set(orgCacheKey, {
          organisationId: org.id,
          memberRole: resolvedRole,
          expiresAtMs: nowMs + WORKSPACE_AUTH_CACHE_TTL_MS,
        });

        req.organisationId = org.id;
        req.memberRole = resolvedRole;
        return next();
      } catch (orgErr: any) {
        if (isQuotaExceededError(orgErr) && cachedOrgAccess) {
          req.organisationId = cachedOrgAccess.organisationId;
          req.memberRole = cachedOrgAccess.memberRole;
          return next();
        }
        throw orgErr;
      }
    }

    const cachedWorkspaceAuth = workspaceAuthCache.get(decoded.uid);
    if (cachedWorkspaceAuth && cachedWorkspaceAuth.expiresAtMs > nowMs) {
      req.organisationId = cachedWorkspaceAuth.organisationId;
      req.memberRole = cachedWorkspaceAuth.memberRole;
    } else {
      try {
        const workspace = await ensureUserWorkspace(decoded.uid, email, displayName, token);
        const resolvedRole = workspace.role as WorkspaceMemberRole;
        workspaceAuthCache.set(decoded.uid, {
          organisationId: workspace.organisationId,
          memberRole: resolvedRole,
          expiresAtMs: nowMs + WORKSPACE_AUTH_CACHE_TTL_MS,
        });
        req.organisationId = workspace.organisationId;
        req.memberRole = resolvedRole;
      } catch (wsErr: any) {
        if (isQuotaExceededError(wsErr) && cachedWorkspaceAuth) {
          req.organisationId = cachedWorkspaceAuth.organisationId;
          req.memberRole = cachedWorkspaceAuth.memberRole;
        } else {
          throw wsErr;
        }
      }
    }

    // When standalone Android or Windows clients supply X-Device-Id and X-Device-Token headers,
    // verify the stored device_token against the restaurant's registered device partition.
    const headerDeviceId = String(req.headers['x-device-id'] || '').trim();
    const headerDeviceToken = String(req.headers['x-device-token'] || '').trim();
    const isRegistrationRoute = req.originalUrl?.includes('/devices/register');

    if (headerDeviceId && headerDeviceToken && !isRegistrationRoute) {
      const restIdMatch = req.originalUrl?.match(/\/restaurants\/(\d+)/);
      const targetRestaurantId = restIdMatch ? Number(restIdMatch[1]) : Number(req.params?.restaurantId || 0);
      if (Number.isInteger(targetRestaurantId) && targetRestaurantId > 0) {
        const deviceCheck = verifyStandaloneDeviceAccess({
          restaurantId: targetRestaurantId,
          ownerUid: decoded.uid,
          deviceId: headerDeviceId,
          deviceToken: headerDeviceToken,
        });
        if (!deviceCheck.allowed) {
          return res.status(deviceCheck.status).json({
            error: deviceCheck.message || 'Standalone device authorization failed.',
            code: deviceCheck.errorCode || 'DEVICE_UNAUTHORIZED',
          });
        }
      }
      req.deviceId = headerDeviceId;
      req.deviceToken = headerDeviceToken;
    }

    next();
  } catch (error: any) {
    const dbCode = error?.status || error?.code || 'FIRESTORE_ERROR';
    const dbDetail = error?.message || 'Cloud Firestore sync failed';
    console.error(`Firestore sync error during request auth [${dbCode}]: ${dbDetail}`);
    if (isQuotaExceededError(error)) {
      res.setHeader('Retry-After', '60');
      return res.status(429).json({
        error:
          'Cloud Firestore free-tier daily quota has been exceeded. Quota resets automatically the next day (see Spark plan limits under Enterprise edition at https://firebase.google.com/pricing#cloud-firestore).',
        code: 'FIRESTORE_QUOTA_EXCEEDED',
      });
    }
    return res.status(503).json({
      error: 'Unable to reach Cloud Firestore database. Please verify your session and try again.',
    });
  }
};

export async function verifyRestaurantTenant(
  restaurantId: number,
  organisationId: number,
  idToken?: string
) {
  if (!idToken || !Number.isInteger(restaurantId) || restaurantId <= 0) return null;
  const cacheKey = `${restaurantId}:${organisationId}`;
  const nowMs = Date.now();
  const cached = restaurantTenantCache.get(cacheKey);
  if (cached && cached.expiresAtMs > nowMs) {
    return cached.doc;
  }
  try {
    const doc = await getDoc<Record<string, any>>(`restaurants/${restaurantId}`, idToken);
    if (!doc || doc.organisationId !== organisationId) {
      restaurantTenantCache.delete(cacheKey);
      return null;
    }
    restaurantTenantCache.set(cacheKey, {
      doc,
      expiresAtMs: nowMs + TENANT_VERIFY_CACHE_TTL_MS,
    });
    return doc;
  } catch (err: any) {
    if (isQuotaExceededError(err) && cached) {
      return cached.doc;
    }
    if (err?.status === 403 || err?.status === 404) return null;
    throw err;
  }
}

export function requireRole(allowedRoles: WorkspaceMemberRole[]) {
  return (req: AuthRequest, res: Response, next: NextFunction) => {
    const role: WorkspaceMemberRole = req.memberRole || 'viewer';
    if (!allowedRoles.includes(role)) {
      return res.status(403).json({
        error: `Forbidden: Role '${role}' is not permitted to perform this action. Required: ${allowedRoles.join(', ')}.`,
      });
    }
    next();
  };
}

export async function getMemberRole(
  organisationId: number,
  uid: string,
  idToken: string
) {
  const members = await queryCollection<{ userUid: string; role: string }>(
    `organisations/${organisationId}`,
    'members',
    [{ field: 'ownerUid', op: 'EQUAL', value: uid }],
    idToken
  );
  const member = members.find((m) => m.userUid === uid);
  if (member) return member.role;
  const org = await getDoc<{ ownerUid: string }>(`organisations/${organisationId}`, idToken);
  if (org && org.ownerUid === uid) return 'owner';
  return 'operator';
}
