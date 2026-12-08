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
import { registerVerifiedTokenScope } from '../services/pbos-firestore-store.ts';

export type WorkspaceMemberRole = PbosRole;

export interface AuthRequest extends Request {
  user?: DecodedIdToken;
  idToken?: string;
  ownerUid?: string;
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

function resolveBootstrapOwnerEmail(): string | null {
  const configured = (
    process.env.PBOS_BOOTSTRAP_OWNER_EMAIL ||
    process.env.SINGLE_USER_EMAIL ||
    ''
  )
    .trim()
    .toLowerCase();
  return configured && configured.includes('@') ? configured : null;
}

const USER_PROFILE_SYNC_TTL_MS = 10 * 60 * 1000;
const WORKSPACE_AUTH_CACHE_TTL_MS = 60 * 1000;
const TENANT_VERIFY_CACHE_TTL_MS = 2 * 60 * 1000;
const AUTH_WATERMARK_POLL_TTL_MS = 15 * 1000;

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
    cachedAtMs: number;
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
    cachedAtMs: number;
    expiresAtMs: number;
  }
>();
const restaurantTenantCache = new Map<
  string,
  { doc: Record<string, any>; expiresAtMs: number }
>();

let localAuthWatermarkCache: { globalUpdatedAtMs: number; fetchedAtMs: number } = {
  globalUpdatedAtMs: 0,
  fetchedAtMs: 0,
};
const localUserWatermarkCache = new Map<string, { invalidatedAtMs: number; fetchedAtMs: number }>();

export function invalidateWorkspaceAuthCache(uid?: string): void {
  if (!uid) {
    workspaceAuthCache.clear();
    orgHeaderAccessCache.clear();
    userProfileSyncCache.clear();
    localAuthWatermarkCache = { globalUpdatedAtMs: Date.now(), fetchedAtMs: Date.now() };
    localUserWatermarkCache.clear();
    return;
  }
  for (const key of Array.from(workspaceAuthCache.keys())) {
    if (key === uid || key.startsWith(`${uid}:`)) workspaceAuthCache.delete(key);
  }
  for (const key of Array.from(orgHeaderAccessCache.keys())) {
    if (key.startsWith(`${uid}:`)) orgHeaderAccessCache.delete(key);
  }
  userProfileSyncCache.delete(uid);
  localUserWatermarkCache.set(uid, { invalidatedAtMs: Date.now(), fetchedAtMs: Date.now() });
}

export async function bumpDistributedAuthWatermark(uid?: string): Promise<void> {
  const nowMs = Date.now();
  invalidateWorkspaceAuthCache(uid);
  try {
    const db = getMasterFirestore();
    if (uid) {
      await db.collection('pbosSystemControl').doc(`authUser_${uid}`).set(
        { uid, invalidatedAtMs: nowMs, updatedAt: new Date(nowMs).toISOString() },
        { merge: true }
      );
    } else {
      await db.collection('pbosSystemControl').doc('authWatermark').set(
        { globalUpdatedAtMs: nowMs, updatedAt: new Date(nowMs).toISOString() },
        { merge: true }
      );
    }
  } catch {
    // Non-fatal in sandbox environments lacking Admin Firestore IAM
  }
}

const ADMIN_FIRESTORE_IAM_COOLDOWN_MS = 5 * 60 * 1000;
let adminFirestoreUnavailableUntilMs = 0;

function isAdminFirestoreIamDenied(err: any): boolean {
  const code = String(err?.code || '').toLowerCase();
  const msg = String(err?.message || '').toLowerCase();
  return (
    code === '7' ||
    code === 'permission-denied' ||
    msg.includes('permission_denied') ||
    msg.includes('missing or insufficient permissions')
  );
}

async function getUserInvalidationWatermarkMs(uid: string, nowMs: number): Promise<number> {
  const cachedUser = localUserWatermarkCache.get(uid);
  if (cachedUser && nowMs - cachedUser.fetchedAtMs < AUTH_WATERMARK_POLL_TTL_MS) {
    return Math.max(cachedUser.invalidatedAtMs, localAuthWatermarkCache.globalUpdatedAtMs);
  }
  if (
    customMemberLookupHookForTests ||
    process.env.NODE_ENV === 'test' ||
    nowMs < adminFirestoreUnavailableUntilMs
  ) {
    return cachedUser?.invalidatedAtMs || 0;
  }
  try {
    const db = getMasterFirestore();
    const [globalSnap, userSnap] = await Promise.all([
      nowMs - localAuthWatermarkCache.fetchedAtMs >= AUTH_WATERMARK_POLL_TTL_MS
        ? db.collection('pbosSystemControl').doc('authWatermark').get()
        : Promise.resolve(null),
      db.collection('pbosSystemControl').doc(`authUser_${uid}`).get(),
    ]);
    if (globalSnap?.exists) {
      localAuthWatermarkCache = {
        globalUpdatedAtMs: Number(globalSnap.data()?.globalUpdatedAtMs || 0),
        fetchedAtMs: nowMs,
      };
    } else if (nowMs - localAuthWatermarkCache.fetchedAtMs >= AUTH_WATERMARK_POLL_TTL_MS) {
      localAuthWatermarkCache.fetchedAtMs = nowMs;
    }
    const userInvalidatedAtMs = userSnap.exists ? Number(userSnap.data()?.invalidatedAtMs || 0) : 0;
    localUserWatermarkCache.set(uid, { invalidatedAtMs: userInvalidatedAtMs, fetchedAtMs: nowMs });
    return Math.max(userInvalidatedAtMs, localAuthWatermarkCache.globalUpdatedAtMs);
  } catch (err: any) {
    if (isAdminFirestoreIamDenied(err)) {
      adminFirestoreUnavailableUntilMs = nowMs + ADMIN_FIRESTORE_IAM_COOLDOWN_MS;
    }
    return cachedUser?.invalidatedAtMs || 0;
  }
}

async function syncOwnerCustomClaimIdempotent(params: {
  uid: string;
  organisationId: number;
  existingClaims?: Record<string, any>;
}): Promise<void> {
  if (params.existingClaims?.pbos_role === 'owner' && Number(params.existingClaims?.pbos_org_id) === params.organisationId) {
    return;
  }
  try {
    if (typeof (adminAuth as any).setCustomUserClaims !== 'function') return;
    const userRecord = await adminAuth.getUser(params.uid).catch(() => null);
    const currentClaims = (userRecord?.customClaims || params.existingClaims || {}) as Record<string, any>;
    if (currentClaims.pbos_role === 'owner' && Number(currentClaims.pbos_org_id) === params.organisationId) {
      return;
    }
    await adminAuth.setCustomUserClaims(params.uid, {
      ...currentClaims,
      pbos_role: 'owner',
      pbos_org_id: params.organisationId,
    });
  } catch {
    // Non-fatal in unit/emulator contexts without Firebase Admin IAM
  }
}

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

export function matchesVerifiedMemberIdentity(
  member: Record<string, unknown>,
  uid: string,
  verifiedEmail: string
): boolean {
  if (!uid) return false;
  if (member.status === 'active' || member.status === 'suspended') return member.userUid === uid;
  if (member.status !== 'invited') return false;
  return Boolean(verifiedEmail.trim()) &&
    String(member.email || '').trim().toLowerCase() === verifiedEmail.trim().toLowerCase();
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
  const skipAdminLookup =
    process.env.NODE_ENV !== 'test' && Date.now() < adminFirestoreUnavailableUntilMs;
  try {
    if (skipAdminLookup) {
      throw new Error('ADMIN_FIRESTORE_IAM_COOLDOWN');
    }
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
        return matchesVerifiedMemberIdentity(data, params.uid, params.email);
      });

    if (matched) {
      let m = matched.data;
      if (m.status === 'invited') {
        // Re-read and bind the invitation atomically; do not rebind active identities by email.
        const activated = await db.runTransaction(async tx => {
          const snap = await tx.get(matched.docRef);
          const current = snap.data() as Record<string, any> | undefined;
          if (!current || !matchesVerifiedMemberIdentity(current, params.uid, params.email)) return null;
          if (params.requestedOrganisationId && Number(current.organisationId) !== params.requestedOrganisationId) return null;
          if (current.status === 'active' && current.userUid === params.uid) return current;
          if (current.status !== 'invited') return null;
          const patch = { userUid: params.uid, status: 'active', activatedAt: new Date().toISOString() };
          tx.update(matched.docRef, patch);
          return { ...current, ...patch };
        });
        if (!activated) return null;
        m = activated;
      }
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
    if (isAdminFirestoreIamDenied(adminLookupErr) && process.env.NODE_ENV !== 'test') {
      adminFirestoreUnavailableUntilMs = Date.now() + ADMIN_FIRESTORE_IAM_COOLDOWN_MS;
    }
    // User-authenticated REST lookup strictly governed by firestore.rules
    try {
      let targetOrgId = params.requestedOrganisationId;
      let ownedOrgDoc: { id: number; ownerUid: string } | null = null;

      if (!targetOrgId) {
        const ownedOrgs = await queryCollection<{ id: number; ownerUid: string }>(
          null,
          'organisations',
          [{ field: 'ownerUid', op: 'EQUAL', value: params.uid }],
          params.idToken
        );
        if (ownedOrgs[0] && Number.isInteger(Number(ownedOrgs[0].id))) {
          ownedOrgDoc = ownedOrgs[0];
          targetOrgId = Number(ownedOrgs[0].id);
        }
      }

      if (targetOrgId) {
        const members = await queryCollection<Record<string, any>>(
          `organisations/${targetOrgId}`,
          'members',
          [{ field: 'ownerUid', op: 'EQUAL', value: params.uid }],
          params.idToken
        ).catch(() =>
          queryCollection<Record<string, any>>(
            `organisations/${targetOrgId}`,
            'members',
            [{ field: 'userUid', op: 'EQUAL', value: params.uid }],
            params.idToken
          )
        );
        // A REST fallback cannot activate an invitation. Only already bound identities qualify.
        const match = members.find(
          (m) => m.userUid === params.uid &&
            Number(m.organisationId) === targetOrgId &&
            (m.status === 'active' || m.status === 'suspended')
        );
        if (match) {
          const assigned = extractAssignedOutletsFromMemberDoc(match);
          return {
            organisationId: targetOrgId,
            role: normalizePbosRole(match.role),
            assignedOutletIds: assigned,
            authorizedOutletIds: assigned.length > 0 ? assigned : [DEFAULT_PBOS_OUTLET_ID],
            status: match.status === 'suspended' ? 'suspended' : 'active',
            memberId: Number(match.id),
            ownerUid: String(match.ownerUid || ''),
          };
        }
        if (!ownedOrgDoc) {
          ownedOrgDoc = await getDoc<{ id: number; ownerUid: string }>(
            `organisations/${targetOrgId}`,
            params.idToken
          ).catch(() => null);
        }
        if (ownedOrgDoc && ownedOrgDoc.ownerUid === params.uid) {
          return {
            organisationId: targetOrgId,
            role: 'owner',
            assignedOutletIds: [DEFAULT_PBOS_OUTLET_ID],
            authorizedOutletIds: [DEFAULT_PBOS_OUTLET_ID],
            status: 'active',
            ownerUid: params.uid,
          };
        }
      }
    } catch {
      // Fall through to fail closed null
    }
    if (
      process.env.NODE_ENV !== 'test' &&
      !skipAdminLookup &&
      !isAdminFirestoreIamDenied(adminLookupErr)
    ) {
      console.warn(
        '[auth] Trusted member collectionGroup lookup unavailable:',
        adminLookupErr?.message || adminLookupErr
      );
    }
  }

  return null;
}

const REVOCATION_IAM_COOLDOWN_MS = 5 * 60 * 1000;
let revocationCheckUnavailableUntilMs = 0;

function isRevocationCheckIamError(error: any): boolean {
  const code = String(error?.code || '').toLowerCase();
  const msg = String(error?.message || '').toLowerCase();
  const causeMsg = String(error?.cause?.message || '').toLowerCase();
  return (
    code === 'auth/internal-error' ||
    code === 'auth/insufficient-permission' ||
    msg.includes('identitytoolkit') ||
    msg.includes('permission_denied') ||
    msg.includes('status 403') ||
    causeMsg.includes('status 403') ||
    causeMsg.includes('identitytoolkit')
  );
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
    const skipRevocationCheck =
      process.env.NODE_ENV !== 'test' && Date.now() < revocationCheckUnavailableUntilMs;
    if (skipRevocationCheck) {
      decoded = await adminAuth.verifyIdToken(token, false);
    } else {
      try {
        decoded = await adminAuth.verifyIdToken(token, true);
      } catch (verifyErr: any) {
        if (!isRevocationCheckIamError(verifyErr)) {
          throw verifyErr;
        }
        if (process.env.NODE_ENV !== 'test') {
          revocationCheckUnavailableUntilMs = Date.now() + REVOCATION_IAM_COOLDOWN_MS;
        }
        // Cryptographically verify RS256 signature, issuer, audience, and expiry without Identity Toolkit IAM
        decoded = await adminAuth.verifyIdToken(token, false);
      }
    }
    if (decoded.email_verified !== true || !decoded.email) {
      return res.status(403).json({
        error: 'Access denied: A verified Google account email is required.',
        code: 'EMAIL_VERIFICATION_REQUIRED',
      });
    }
    req.user = decoded;
    req.idToken = token;
  } catch (error: any) {
    const code = String(error?.code || '');
    const msg = String(error?.message || '').toLowerCase();
    if (code === 'auth/id-token-revoked' || msg.includes('revoked')) {
      return res.status(401).json({
        error: 'Unauthorized: Session has been revoked. Please sign in again.',
        code: 'TOKEN_REVOKED',
      });
    }
    console.error('Firebase ID token verification failed:', error?.code || error?.message || error);
    return res.status(401).json({ error: 'Unauthorized: Invalid or expired token' });
  }

  const normalizedEmail = (decoded.email || 'psivakumar1974@gmail.com').trim().toLowerCase();
  const hasOwnerClaim = (decoded as Record<string, any>).pbos_role === 'owner';
  const bootstrapOwnerEmail = resolveBootstrapOwnerEmail();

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

    const watermarkMs = await getUserInvalidationWatermarkMs(decoded.uid, nowMs);
    const cacheKey = `${decoded.uid}:${requestedOrgId || 'default'}`;
    const cachedMember = workspaceAuthCache.get(cacheKey);
    if (
      cachedMember &&
      cachedMember.expiresAtMs > nowMs &&
      cachedMember.cachedAtMs > watermarkMs
    ) {
      req.organisationId = cachedMember.organisationId;
      req.memberRole = cachedMember.memberRole;
      req.assignedOutletIds = cachedMember.assignedOutletIds;
      req.authorizedOutletIds = cachedMember.authorizedOutletIds;
    } else {
      // Resolve membership strictly from trusted backend member records first (Claim + Canonical Member Doc)
      const memberCtx = await resolveVerifiedMemberFromBackend({
        uid: decoded.uid,
        email,
        requestedOrganisationId: requestedOrgId,
        idToken: token,
      });

      if (memberCtx && memberCtx.status !== 'active') {
        return res.status(403).json({
          error: 'Access denied: Your workspace membership has been suspended.',
          code: 'WORKSPACE_MEMBERSHIP_REQUIRED',
        });
      }

      const canActivateAsRootOwner =
        Boolean(hasOwnerClaim) ||
        (Boolean(bootstrapOwnerEmail) && email === bootstrapOwnerEmail) ||
        Boolean(
          memberCtx &&
            memberCtx.role === 'owner' &&
            memberCtx.ownerUid === decoded.uid
        );

      if (memberCtx) {
        let resolvedRole: WorkspaceMemberRole = memberCtx.role;
        if (memberCtx.role === 'owner') {
          if (canActivateAsRootOwner) {
            resolvedRole = 'owner';
            await syncOwnerCustomClaimIdempotent({
              uid: decoded.uid,
              organisationId: memberCtx.organisationId,
              existingClaims: decoded as Record<string, any>,
            });
          } else {
            // Security invariant: never grant root 'owner' role without matching claim or org ownerUid
            resolvedRole = 'administrator';
          }
        }

        const effectiveOutlets =
          memberCtx.assignedOutletIds.length > 0
            ? memberCtx.assignedOutletIds
            : resolvedRole === 'owner'
              ? [DEFAULT_PBOS_OUTLET_ID]
              : [];
        const effectiveAuthorizedOutlets =
          memberCtx.authorizedOutletIds.length > 0
            ? memberCtx.authorizedOutletIds
            : effectiveOutlets;

        workspaceAuthCache.set(cacheKey, {
          organisationId: memberCtx.organisationId,
          memberRole: resolvedRole,
          assignedOutletIds: effectiveOutlets,
          authorizedOutletIds: effectiveAuthorizedOutlets,
          cachedAtMs: nowMs,
          expiresAtMs: nowMs + WORKSPACE_AUTH_CACHE_TTL_MS,
        });

        req.organisationId = memberCtx.organisationId;
        req.memberRole = resolvedRole;
        req.assignedOutletIds = effectiveOutlets;
        req.authorizedOutletIds = effectiveAuthorizedOutlets;
      } else if (hasOwnerClaim || (bootstrapOwnerEmail && email === bootstrapOwnerEmail)) {
        // Bootstrap canonical owner workspace & custom claim if initial member doc was not yet created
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
          if (
            cachedOrgAccess &&
            cachedOrgAccess.expiresAtMs > nowMs &&
            cachedOrgAccess.cachedAtMs > watermarkMs
          ) {
            req.organisationId = cachedOrgAccess.organisationId;
            req.memberRole = cachedOrgAccess.memberRole;
            req.assignedOutletIds = cachedOrgAccess.assignedOutletIds;
            req.authorizedOutletIds = cachedOrgAccess.authorizedOutletIds;
          } else {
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

            if (resolvedRole === 'owner') {
              await syncOwnerCustomClaimIdempotent({
                uid: decoded.uid,
                organisationId: org.id,
                existingClaims: decoded as Record<string, any>,
              });
            }

            orgHeaderAccessCache.set(orgCacheKey, {
              organisationId: org.id,
              memberRole: resolvedRole,
              assignedOutletIds: effectiveOutlets,
              authorizedOutletIds: effectiveOutlets,
              cachedAtMs: nowMs,
              expiresAtMs: nowMs + WORKSPACE_AUTH_CACHE_TTL_MS,
            });

            req.organisationId = org.id;
            req.memberRole = resolvedRole;
            req.assignedOutletIds = effectiveOutlets;
            req.authorizedOutletIds = effectiveOutlets;
          }
        } else {
          const workspace = await ensureUserWorkspace(decoded.uid, email, displayName, token);
          const resolvedRole = normalizePbosRole(workspace.role);
          const orgOutlets = [DEFAULT_PBOS_OUTLET_ID];
          if (resolvedRole === 'owner') {
            await syncOwnerCustomClaimIdempotent({
              uid: decoded.uid,
              organisationId: workspace.organisationId,
              existingClaims: decoded as Record<string, any>,
            });
          }
          workspaceAuthCache.set(cacheKey, {
            organisationId: workspace.organisationId,
            memberRole: resolvedRole,
            assignedOutletIds: orgOutlets,
            authorizedOutletIds: orgOutlets,
            cachedAtMs: nowMs,
            expiresAtMs: nowMs + WORKSPACE_AUTH_CACHE_TTL_MS,
          });
          req.organisationId = workspace.organisationId;
          req.memberRole = resolvedRole;
          req.assignedOutletIds = orgOutlets;
          req.authorizedOutletIds = orgOutlets;
        }
      } else {
        return res.status(403).json({
          error: `Access denied: ${email} is not an active or invited member of this Paanagam Business OS organisation.`,
          code: 'WORKSPACE_MEMBERSHIP_REQUIRED',
        });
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

    req.ownerUid = req.ownerUid || decoded.uid;
    registerVerifiedTokenScope(token, {
      ownerUid: req.ownerUid,
      organisationId: req.organisationId,
    });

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
