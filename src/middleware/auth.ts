import type { Request, Response, NextFunction } from 'express';
import type { DecodedIdToken } from 'firebase-admin/auth';
import { adminAuth, getMasterFirestore } from '../lib/firebase-admin.ts';
import {
  getDoc,
  patchDoc,
  queryCollection,
  setDoc,
} from '../db/firestore-rest.ts';
import { ensureUserWorkspace } from '../db/seed.ts';
import { getOrCreateSqlUser, isSqlConfigured } from '../db/users.ts';
import { verifyStandaloneDeviceAccess } from '../services/sync-engine.ts';
import {
  DEFAULT_PBOS_OUTLET_ID,
  normalizePbosRole,
  type PbosRole,
} from '../lib/pbos-rbac.ts';

export type WorkspaceMemberRole = PbosRole;

export interface AuthRequest extends Request {
  user?: DecodedIdToken;
  idToken?: string;
  organisationId?: number;
  memberRole?: WorkspaceMemberRole;
  outletId?: string;
  assignedOutletIds?: string[];
  authorizedOutletIds?: string[];
  deviceId?: string;
  deviceToken?: string;
}

export interface VerifiedMemberContext {
  organisationId: number;
  role: WorkspaceMemberRole;
  assignedOutletIds: string[];
  authorizedOutletIds: string[];
  status: 'active' | 'invited' | 'suspended';
  memberId?: number;
  ownerUid?: string;
}

type AuthMemberLookupHook = (params: {
  uid: string;
  email: string;
  requestedOrganisationId?: number;
}) => Promise<VerifiedMemberContext | null>;

let customMemberLookupHookForTests: AuthMemberLookupHook | null = null;

export function setAuthMemberResolverForTests(hook: AuthMemberLookupHook | null): void {
  customMemberLookupHookForTests = hook;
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
  {
    organisationId: number;
    memberRole: WorkspaceMemberRole;
    assignedOutletIds: string[];
    authorizedOutletIds: string[];
    expiresAtMs: number;
  }
>();
const orgHeaderAccessCache = new Map<
  string,
  {
    organisationId: number;
    memberRole: WorkspaceMemberRole;
    assignedOutletIds: string[];
    authorizedOutletIds: string[];
    expiresAtMs: number;
  }
>();
const restaurantTenantCache = new Map<
  string,
  { doc: Record<string, any>; expiresAtMs: number }
>();

function isQuotaExceededError(err: any): boolean {
  const status = Number(err?.status || err?.code || 0);
  const msg = String(err?.message || '').toLowerCase();
  return (
    status === 429 ||
    msg.includes('429') ||
    msg.includes('quota exceeded') ||
    msg.includes('resource_exhausted')
  );
}

function normalizeOutletList(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return Array.from(
    new Set(
      raw
        .map((v) => String(v || '').trim().toLowerCase())
        .filter((v) => /^[a-z0-9_-]{2,64}$/.test(v))
    )
  );
}

function extractAssignedOutletsFromMemberDoc(member: Record<string, any> | undefined | null): string[] {
  if (!member) return [];
  const fromArray = normalizeOutletList(member.assignedOutletIds || member.outletIds);
  if (fromArray.length > 0) return fromArray;
  const single = String(member.outletId || '').trim().toLowerCase();
  if (/^[a-z0-9_-]{2,64}$/.test(single)) return [single];
  return [];
}

export async function resolveVerifiedMemberFromBackend(params: {
  uid: string;
  email: string;
  requestedOrganisationId?: number;
  idToken: string;
}): Promise<VerifiedMemberContext | null> {
  if (customMemberLookupHookForTests) {
    return customMemberLookupHookForTests({
      uid: params.uid,
      email: params.email,
      requestedOrganisationId: params.requestedOrganisationId,
    });
  }

  // Primary lookup via trusted Admin Firestore across organisations/*/members
  try {
    const db = getMasterFirestore();
    const byUidSnap = await db
      .collectionGroup('members')
      .where('userUid', '==', params.uid)
      .limit(10)
      .get();

    const byEmailSnap =
      byUidSnap.empty && params.email
        ? await db
            .collectionGroup('members')
            .where('email', '==', params.email.toLowerCase())
            .limit(10)
            .get()
        : null;

    const candidateDocs = [
      ...byUidSnap.docs,
      ...(byEmailSnap ? byEmailSnap.docs : []),
    ];

    const matched = candidateDocs
      .map((d) => ({ docRef: d.ref, data: d.data() as Record<string, any> }))
      .find(({ data }) => {
        if (params.requestedOrganisationId && Number(data.organisationId) !== params.requestedOrganisationId) {
          return false;
        }
        return data.status === 'active' || data.status === 'invited';
      });

    if (matched) {
      const m = matched.data;
      if (m.status === 'suspended') {
        return {
          organisationId: Number(m.organisationId),
          role: normalizePbosRole(m.role),
          assignedOutletIds: [],
          authorizedOutletIds: [],
          status: 'suspended',
          memberId: Number(m.id),
          ownerUid: String(m.ownerUid || ''),
        };
      }

      // First-login invitation activation preserving the exact backend-assigned role & outlets
      if (m.status === 'invited' && String(m.email || '').toLowerCase() === params.email.toLowerCase()) {
        await matched.docRef.update({
          userUid: params.uid,
          status: 'active',
          activatedAt: new Date().toISOString(),
        });
      }

      const orgId = Number(m.organisationId);
      const assigned = extractAssignedOutletsFromMemberDoc(m);
      return {
        organisationId: orgId,
        role: normalizePbosRole(m.role),
        assignedOutletIds: assigned,
        authorizedOutletIds: assigned.length > 0 ? assigned : [DEFAULT_PBOS_OUTLET_ID],
        status: 'active',
        memberId: Number(m.id),
        ownerUid: String(m.ownerUid || ''),
      };
    }
  } catch (adminLookupErr: any) {
    // If runtime sandbox lacks Admin IAM, try authenticated REST lookup when requestedOrganisationId is provided
    if (params.requestedOrganisationId) {
      try {
        const members = await queryCollection<Record<string, any>>(
          `organisations/${params.requestedOrganisationId}`,
          'members',
          [{ field: 'userUid', op: 'EQUAL', value: params.uid }],
          params.idToken
        );
        const match = members.find(
          (m) =>
            m.userUid === params.uid ||
            (params.email && String(m.email || '').trim().toLowerCase() === params.email.toLowerCase())
        );
        if (match) {
          const assigned = extractAssignedOutletsFromMemberDoc(match);
          return {
            organisationId: params.requestedOrganisationId,
            role: normalizePbosRole(match.role),
            assignedOutletIds: assigned,
            authorizedOutletIds: assigned.length > 0 ? assigned : [DEFAULT_PBOS_OUTLET_ID],
            status: (match.status as 'active' | 'invited' | 'suspended') || 'active',
            memberId: Number(match.id),
            ownerUid: String(match.ownerUid || ''),
          };
        }
      } catch {
        // Fall through to fail closed null
      }
    } else if (process.env.NODE_ENV !== 'test') {
      console.warn(
        '[auth] Trusted member collectionGroup lookup unavailable:',
        adminLookupErr?.message || adminLookupErr
      );
    }
  }

  return null;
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
    if (decoded.email_verified !== true || !decoded.email) {
      return res.status(403).json({
        error: 'Access denied: A verified Google account email is required.',
        code: 'EMAIL_VERIFICATION_REQUIRED',
      });
    }
    req.user = decoded;
    req.idToken = token;
  } catch (error) {
    console.error('Firebase ID token verification failed:', error);
    return res.status(401).json({ error: 'Unauthorized: Invalid or expired token' });
  }

  const normalizedEmail = decoded.email.trim().toLowerCase();
  const isRootOwner = normalizedEmail === SINGLE_USER_OWNER_EMAIL;

  try {
    const email = normalizedEmail;
    const displayName =
      (typeof decoded.name === 'string' && decoded.name) ||
      email.split('@')[0] ||
      'Team Member';
    const nowMs = Date.now();
    const now = new Date(nowMs).toISOString();

    const requestedOrgHeader = req.headers['x-organisation-id'];
    let requestedOrgId: number | undefined;
    if (requestedOrgHeader !== undefined && requestedOrgHeader !== '') {
      requestedOrgId = Number(requestedOrgHeader);
      if (!Number.isInteger(requestedOrgId) || requestedOrgId <= 0) {
        return res.status(400).json({ error: 'Invalid X-Organisation-Id header.' });
      }
    }

    // Resolve organisation & role strictly from trusted backend membership records
    if (!isRootOwner) {
      const cacheKey = `${decoded.uid}:${requestedOrgId || 'default'}`;
      const cachedMember = workspaceAuthCache.get(cacheKey);
      if (cachedMember && cachedMember.expiresAtMs > nowMs) {
        req.organisationId = cachedMember.organisationId;
        req.memberRole = cachedMember.memberRole;
        req.assignedOutletIds = cachedMember.assignedOutletIds;
        req.authorizedOutletIds = cachedMember.authorizedOutletIds;
      } else {
        const memberCtx = await resolveVerifiedMemberFromBackend({
          uid: decoded.uid,
          email,
          requestedOrganisationId: requestedOrgId,
          idToken: token,
        });

        if (!memberCtx || memberCtx.status === 'suspended') {
          return res.status(403).json({
            error: memberCtx?.status === 'suspended'
              ? 'Access denied: Your workspace membership has been suspended.'
              : `Access denied: ${email} is not an active or invited member of this Paanagam Business OS organisation.`,
            code: 'WORKSPACE_MEMBERSHIP_REQUIRED',
          });
        }

        // Security invariant: NEVER assign root 'owner' role to non-root-owner accounts via lookup fallback
        const safeRole: WorkspaceMemberRole =
          memberCtx.role === 'owner' ? 'administrator' : memberCtx.role;

        workspaceAuthCache.set(cacheKey, {
          organisationId: memberCtx.organisationId,
          memberRole: safeRole,
          assignedOutletIds: memberCtx.assignedOutletIds,
          authorizedOutletIds: memberCtx.authorizedOutletIds,
          expiresAtMs: nowMs + WORKSPACE_AUTH_CACHE_TTL_MS,
        });

        req.organisationId = memberCtx.organisationId;
        req.memberRole = safeRole;
        req.assignedOutletIds = memberCtx.assignedOutletIds;
        req.authorizedOutletIds = memberCtx.authorizedOutletIds;
      }
    } else {
      // Root owner: profile sync + workspace resolution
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

      if (requestedOrgId) {
        const orgCacheKey = `${decoded.uid}:${requestedOrgId}`;
        const cachedOrgAccess = orgHeaderAccessCache.get(orgCacheKey);
        if (cachedOrgAccess && cachedOrgAccess.expiresAtMs > nowMs) {
          req.organisationId = cachedOrgAccess.organisationId;
          req.memberRole = cachedOrgAccess.memberRole;
          req.assignedOutletIds = cachedOrgAccess.assignedOutletIds;
          req.authorizedOutletIds = cachedOrgAccess.authorizedOutletIds;
        } else {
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

            const members = await queryCollection<{
              userUid: string;
              role: string;
              outletId?: string;
              assignedOutletIds?: string[];
            }>(
              `organisations/${requestedOrgId}`,
              'members',
              [{ field: 'ownerUid', op: 'EQUAL', value: decoded.uid }],
              token
            );
            const selfMember = members.find((m) => m.userUid === decoded.uid);
            // Fail closed: require an explicit membership record or verified org ownerUid match
            const resolvedRole: WorkspaceMemberRole = selfMember?.role
              ? normalizePbosRole(selfMember.role)
              : org.ownerUid === decoded.uid
                ? 'owner'
                : 'customer';
            if (resolvedRole === 'customer') {
              return res.status(403).json({
                error: 'Forbidden: No active workspace role assigned for this organisation.',
              });
            }
            const assigned = extractAssignedOutletsFromMemberDoc(selfMember);
            const effectiveOutlets = assigned.length > 0 ? assigned : [DEFAULT_PBOS_OUTLET_ID];

            orgHeaderAccessCache.set(orgCacheKey, {
              organisationId: org.id,
              memberRole: resolvedRole,
              assignedOutletIds: effectiveOutlets,
              authorizedOutletIds: effectiveOutlets,
              expiresAtMs: nowMs + WORKSPACE_AUTH_CACHE_TTL_MS,
            });

            req.organisationId = org.id;
            req.memberRole = resolvedRole;
            req.assignedOutletIds = effectiveOutlets;
            req.authorizedOutletIds = effectiveOutlets;
          } catch (orgErr: any) {
            if (isQuotaExceededError(orgErr) && cachedOrgAccess) {
              req.organisationId = cachedOrgAccess.organisationId;
              req.memberRole = cachedOrgAccess.memberRole;
              req.assignedOutletIds = cachedOrgAccess.assignedOutletIds;
              req.authorizedOutletIds = cachedOrgAccess.authorizedOutletIds;
            } else {
              throw orgErr;
            }
          }
        }
      } else {
        const cachedWorkspaceAuth = workspaceAuthCache.get(decoded.uid);
        if (cachedWorkspaceAuth && cachedWorkspaceAuth.expiresAtMs > nowMs) {
          req.organisationId = cachedWorkspaceAuth.organisationId;
          req.memberRole = cachedWorkspaceAuth.memberRole;
          req.assignedOutletIds = cachedWorkspaceAuth.assignedOutletIds;
          req.authorizedOutletIds = cachedWorkspaceAuth.authorizedOutletIds;
        } else {
          try {
            const workspace = await ensureUserWorkspace(decoded.uid, email, displayName, token);
            const resolvedRole = normalizePbosRole(workspace.role);
            const orgOutlets = [DEFAULT_PBOS_OUTLET_ID];
            workspaceAuthCache.set(decoded.uid, {
              organisationId: workspace.organisationId,
              memberRole: resolvedRole,
              assignedOutletIds: orgOutlets,
              authorizedOutletIds: orgOutlets,
              expiresAtMs: nowMs + WORKSPACE_AUTH_CACHE_TTL_MS,
            });
            req.organisationId = workspace.organisationId;
            req.memberRole = resolvedRole;
            req.assignedOutletIds = orgOutlets;
            req.authorizedOutletIds = orgOutlets;
          } catch (wsErr: any) {
            if (isQuotaExceededError(wsErr) && cachedWorkspaceAuth) {
              req.organisationId = cachedWorkspaceAuth.organisationId;
              req.memberRole = cachedWorkspaceAuth.memberRole;
              req.assignedOutletIds = cachedWorkspaceAuth.assignedOutletIds;
              req.authorizedOutletIds = cachedWorkspaceAuth.authorizedOutletIds;
            } else {
              throw wsErr;
            }
          }
        }
      }
    }

    // Standalone device partition validation
    const headerDeviceId = String(req.headers['x-device-id'] || '').trim();
    const headerDeviceToken = String(req.headers['x-device-token'] || '').trim();
    const isRegistrationRoute = req.originalUrl?.includes('/devices/register');

    if (headerDeviceId && headerDeviceToken && !isRegistrationRoute) {
      const restIdMatch = req.originalUrl?.match(/\/restaurants\/(\d+)/);
      const targetRestaurantId = restIdMatch
        ? Number(restIdMatch[1])
        : Number(req.params?.restaurantId || 0);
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
    if (!req.memberRole) {
      return res.status(403).json({
        error: 'Forbidden: Verified workspace role is missing.',
      });
    }
    const role: WorkspaceMemberRole = req.memberRole;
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
): Promise<WorkspaceMemberRole | null> {
  const members = await queryCollection<{ userUid: string; role: string; status?: string }>(
    `organisations/${organisationId}`,
    'members',
    [{ field: 'userUid', op: 'EQUAL', value: uid }],
    idToken
  );
  const member = members.find((m) => m.userUid === uid && m.status !== 'suspended');
  if (member?.role) return normalizePbosRole(member.role);
  const org = await getDoc<{ ownerUid: string }>(`organisations/${organisationId}`, idToken);
  if (org && org.ownerUid === uid) return 'owner';
  return null;
}
