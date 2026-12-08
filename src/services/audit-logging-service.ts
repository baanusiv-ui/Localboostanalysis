import { and, desc, eq, type SQL } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { auditLogs } from '../db/schema.ts';
import { nextNumericId, queryCollection, setDoc } from '../db/firestore-rest.ts';

export type AuditActorType = 'user' | 'agent' | 'system';

export type AuditCategory =
  | 'content_approval'
  | 'ai_generation'
  | 'publishing_attempt'
  | 'governance'
  | 'general';

export type AuditOutcome =
  | 'success'
  | 'failure'
  | 'denied'
  | 'blocked'
  | 'queued'
  | 'pending';

export interface AuditLogInput {
  organisationId?: number | string | null;
  restaurantId?: number | string | null;
  ownerUid: string;
  actorUid: string;
  actorType?: AuditActorType;
  actorEmail?: string | null;
  category?: AuditCategory;
  action: string;
  entityType: string;
  entityId: string | number;
  targetLabel?: string | null;
  outcome?: AuditOutcome;
  outcomeReason?: string | null;
  metadata?: Record<string, unknown>;
  /** Optional Firebase ID token for mirroring to tenant Firestore audit trail. */
  idToken?: string;
}

export interface PersistedAuditLogRecord {
  id: number;
  organisationId: number | null;
  tenantOrgRef: string;
  restaurantId: number | null;
  tenantRestaurantRef: string;
  ownerUid: string;
  actorUid: string;
  actorType: AuditActorType;
  actorEmail: string | null;
  category: AuditCategory;
  action: string;
  entityType: string;
  entityId: string;
  targetLabel: string | null;
  outcome: AuditOutcome;
  outcomeReason: string | null;
  metadata: Record<string, unknown>;
  createdAt: string;
  persistedToPostgres: boolean;
  persistedToFirestore: boolean;
}

export interface AuditLogQueryFilter {
  ownerUid: string;
  organisationId?: number | string | null;
  restaurantId?: number | string | null;
  category?: AuditCategory;
  outcome?: AuditOutcome;
  actorType?: AuditActorType;
  entityType?: string;
  limit?: number;
  idToken?: string;
}

const PG_INT4_MAX = 2_147_483_647;
const SENSITIVE_KEY_PATTERN =
  /token|secret|password|passwd|authorization|apikey|api_key|privatekey|private_key|credential|cookie|session/i;

function toSafePgInt4(value: number | string | null | undefined): number | null {
  if (value === null || value === undefined || value === '') return null;
  const num = Number(value);
  if (!Number.isInteger(num) || num <= 0 || num > PG_INT4_MAX) return null;
  return num;
}

function toSafeString(value: unknown, maxLen: number, fallback = ''): string {
  const str = String(value ?? '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').trim();
  if (!str) return fallback;
  return str.slice(0, maxLen);
}

/**
 * Recursively strips secret/credential keys and caps value sizes before storing audit metadata.
 */
export function sanitizeAuditMetadata(
  input: unknown,
  depth = 0
): Record<string, unknown> {
  if (!input || typeof input !== 'object' || Array.isArray(input) || depth > 4) {
    return {};
  }
  const out: Record<string, unknown> = {};
  const entries = Object.entries(input as Record<string, unknown>).slice(0, 40);
  for (const [key, rawVal] of entries) {
    const cleanKey = key.slice(0, 80);
    if (SENSITIVE_KEY_PATTERN.test(cleanKey)) {
      out[cleanKey] = '[REDACTED]';
      continue;
    }
    if (rawVal === undefined) continue;
    if (rawVal === null || typeof rawVal === 'boolean' || typeof rawVal === 'number') {
      out[cleanKey] = rawVal;
    } else if (typeof rawVal === 'string') {
      out[cleanKey] = rawVal.slice(0, 500);
    } else if (Array.isArray(rawVal)) {
      out[cleanKey] = rawVal.slice(0, 20).map((item) => {
        if (item === null || typeof item === 'boolean' || typeof item === 'number') return item;
        if (typeof item === 'string') return item.slice(0, 200);
        if (typeof item === 'object') return sanitizeAuditMetadata(item, depth + 1);
        return String(item).slice(0, 200);
      });
    } else if (typeof rawVal === 'object') {
      out[cleanKey] = sanitizeAuditMetadata(rawVal, depth + 1);
    }
  }
  return out;
}

export function inferAuditCategory(action: string, entityType: string): AuditCategory {
  const combined = `${action} ${entityType}`.toLowerCase();
  if (/(approv|reject|decision|transition|review_reply_approve)/.test(combined)) {
    return 'content_approval';
  }
  if (/(^ai[._-]|ai_run|generate|briefing|caption|seo_keywords|video_brief|skill)/.test(combined)) {
    return 'ai_generation';
  }
  if (/(publish|dispatch|broadcast|outbox|make_job)/.test(combined)) {
    return 'publishing_attempt';
  }
  if (/(member|role|rbac|backup|restore|credential|integration|auth)/.test(combined)) {
    return 'governance';
  }
  return 'general';
}

export function inferAuditOutcome(action: string, explicit?: AuditOutcome): AuditOutcome {
  if (explicit) return explicit;
  const lower = action.toLowerCase();
  if (/(fail|error)/.test(lower)) return 'failure';
  if (/(denied|forbid|unauth)/.test(lower)) return 'denied';
  if (/(block|reject)/.test(lower)) return 'blocked';
  if (/(queue|schedul|retry)/.test(lower)) return 'queued';
  if (/(pending|submit)/.test(lower)) return 'pending';
  return 'success';
}

export interface AuditPersistenceDeps {
  insertPostgresRow: (row: {
    organisationId: number | null;
    tenantOrgRef: string;
    restaurantId: number | null;
    tenantRestaurantRef: string;
    ownerUid: string;
    actorUid: string;
    actorType: AuditActorType;
    actorEmail: string | null;
    category: AuditCategory;
    action: string;
    entityType: string;
    entityId: string;
    targetLabel: string | null;
    outcome: AuditOutcome;
    outcomeReason: string | null;
    metadata: Record<string, unknown>;
  }) => Promise<{ id: number; createdAt: Date }>;
  queryPostgresRows: (filter: {
    ownerUid: string;
    tenantOrgRef?: string;
    tenantRestaurantRef?: string;
    category?: AuditCategory;
    outcome?: AuditOutcome;
    actorType?: AuditActorType;
    entityType?: string;
    limit: number;
  }) => Promise<Array<typeof auditLogs.$inferSelect>>;
  mirrorFirestoreRow: (params: {
    organisationId: string;
    id: number;
    payload: Record<string, unknown>;
    idToken: string;
  }) => Promise<void>;
  queryFirestoreRows: (params: {
    organisationId: string;
    ownerUid: string;
    idToken: string;
  }) => Promise<Array<Record<string, any>>>;
}

const defaultDeps: AuditPersistenceDeps = {
  async insertPostgresRow(row) {
    try {
      const inserted = await db
        .insert(auditLogs)
        .values({
          organisationId: row.organisationId,
          tenantOrgRef: row.tenantOrgRef,
          restaurantId: row.restaurantId,
          tenantRestaurantRef: row.tenantRestaurantRef,
          ownerUid: row.ownerUid,
          actorUid: row.actorUid,
          actorType: row.actorType,
          actorEmail: row.actorEmail,
          category: row.category,
          action: row.action,
          entityType: row.entityType,
          entityId: row.entityId,
          targetLabel: row.targetLabel,
          outcome: row.outcome,
          outcomeReason: row.outcomeReason,
          metadata: row.metadata,
        })
        .returning({ id: auditLogs.id, createdAt: auditLogs.createdAt });

      const first = inserted[0];
      return {
        id: first?.id ?? nextNumericId(),
        createdAt: first?.createdAt ?? new Date(),
      };
    } catch (error) {
      throw new Error('PostgreSQL audit_logs insert failed.', { cause: error });
    }
  },

  async queryPostgresRows(filter) {
    try {
      const conditions: SQL[] = [eq(auditLogs.ownerUid, filter.ownerUid)];
      if (filter.tenantOrgRef) {
        conditions.push(eq(auditLogs.tenantOrgRef, filter.tenantOrgRef));
      }
      if (filter.tenantRestaurantRef) {
        conditions.push(eq(auditLogs.tenantRestaurantRef, filter.tenantRestaurantRef));
      }
      if (filter.category) {
        conditions.push(eq(auditLogs.category, filter.category));
      }
      if (filter.outcome) {
        conditions.push(eq(auditLogs.outcome, filter.outcome));
      }
      if (filter.actorType) {
        conditions.push(eq(auditLogs.actorType, filter.actorType));
      }
      if (filter.entityType) {
        conditions.push(eq(auditLogs.entityType, filter.entityType));
      }

      return await db
        .select()
        .from(auditLogs)
        .where(and(...conditions))
        .orderBy(desc(auditLogs.createdAt))
        .limit(filter.limit);
    } catch (error) {
      throw new Error('PostgreSQL audit_logs query failed.', { cause: error });
    }
  },

  async mirrorFirestoreRow({ organisationId, id, payload, idToken }) {
    await setDoc(`organisations/${organisationId}/auditLogs/${id}`, payload, idToken);
  },

  async queryFirestoreRows({ organisationId, ownerUid, idToken }) {
    return queryCollection<Record<string, any>>(
      `organisations/${organisationId}`,
      'auditLogs',
      [{ field: 'ownerUid', op: 'EQUAL', value: ownerUid }],
      idToken
    );
  },
};

export function createAuditLoggingService(customDeps?: Partial<AuditPersistenceDeps>) {
  const deps: AuditPersistenceDeps = { ...defaultDeps, ...customDeps };

  async function logPlatformAuditEvent(input: AuditLogInput): Promise<PersistedAuditLogRecord> {
    const ownerUid = toSafeString(input.ownerUid, 128, 'unknown');
    const actorUid = toSafeString(input.actorUid || ownerUid, 160, ownerUid);
    const actorType: AuditActorType = input.actorType || 'user';
    const actorEmail = input.actorEmail ? toSafeString(input.actorEmail, 254) : null;
    const action = toSafeString(input.action, 120, 'platform.action');
    const entityType = toSafeString(input.entityType, 80, 'resource');
    const entityId = toSafeString(input.entityId, 160, 'unknown');
    const targetLabel = input.targetLabel ? toSafeString(input.targetLabel, 240) : null;
    const category = input.category || inferAuditCategory(action, entityType);
    const outcome = inferAuditOutcome(action, input.outcome);
    const outcomeReason = input.outcomeReason ? toSafeString(input.outcomeReason, 500) : null;

    const tenantOrgRef =
      input.organisationId !== null && input.organisationId !== undefined
        ? toSafeString(input.organisationId, 64)
        : '';
    const tenantRestaurantRef =
      input.restaurantId !== null && input.restaurantId !== undefined
        ? toSafeString(input.restaurantId, 64)
        : '';

    const safeMetadata = sanitizeAuditMetadata({
      ...(input.metadata ?? {}),
      actorType,
      category,
      outcome,
      ...(outcomeReason ? { outcomeReason } : {}),
      ...(targetLabel ? { targetLabel } : {}),
      ...(actorEmail ? { actorEmail } : {}),
    });

    const pgRow = {
      organisationId: toSafePgInt4(input.organisationId),
      tenantOrgRef,
      restaurantId: toSafePgInt4(input.restaurantId),
      tenantRestaurantRef,
      ownerUid,
      actorUid,
      actorType,
      actorEmail,
      category,
      action,
      entityType,
      entityId,
      targetLabel,
      outcome,
      outcomeReason,
      metadata: safeMetadata,
    };

    let persistedToPostgres = false;
    let persistedToFirestore = false;
    let recordId = nextNumericId();
    let createdAtIso = new Date().toISOString();

    try {
      const inserted = await deps.insertPostgresRow(pgRow);
      recordId = inserted.id;
      createdAtIso = inserted.createdAt.toISOString();
      persistedToPostgres = true;
    } catch (err) {
      // Do not crash user-facing routes if the SQL socket is temporarily unreachable;
      // preserve structured server error log without exposing credentials.
      console.warn(
        '[audit-logging-service] PostgreSQL audit_logs write deferred:',
        err instanceof Error ? err.message : 'unavailable'
      );
    }

    if (input.idToken && input.idToken !== 'test-token' && tenantOrgRef) {
      try {
        const numericOrgId = Number(tenantOrgRef);
        const numericRestId = tenantRestaurantRef ? Number(tenantRestaurantRef) : null;
        await deps.mirrorFirestoreRow({
          organisationId: tenantOrgRef,
          id: recordId,
          idToken: input.idToken,
          payload: {
            id: recordId,
            organisationId: Number.isFinite(numericOrgId) ? numericOrgId : 0,
            restaurantId: numericRestId !== null && Number.isFinite(numericRestId) ? numericRestId : null,
            ownerUid,
            actorUid,
            action,
            entityType,
            entityId,
            metadata: safeMetadata,
            createdAt: createdAtIso,
          },
        });
        persistedToFirestore = true;
      } catch (fsErr) {
        console.warn(
          '[audit-logging-service] Firestore audit mirror skipped:',
          fsErr instanceof Error ? fsErr.message : 'unavailable'
        );
      }
    }

    return {
      id: recordId,
      organisationId: pgRow.organisationId,
      tenantOrgRef,
      restaurantId: pgRow.restaurantId,
      tenantRestaurantRef,
      ownerUid,
      actorUid,
      actorType,
      actorEmail,
      category,
      action,
      entityType,
      entityId,
      targetLabel,
      outcome,
      outcomeReason,
      metadata: safeMetadata,
      createdAt: createdAtIso,
      persistedToPostgres,
      persistedToFirestore,
    };
  }

  async function logContentApproval(params: {
    organisationId?: number | string | null;
    restaurantId?: number | string | null;
    ownerUid: string;
    actorUid: string;
    actorEmail?: string | null;
    actorType?: AuditActorType;
    decision: 'submitted' | 'ready_for_review' | 'approved' | 'rejected' | 'cancelled' | string;
    entityType?: string;
    entityId: string | number;
    targetLabel?: string | null;
    outcome?: AuditOutcome;
    reason?: string | null;
    metadata?: Record<string, unknown>;
    idToken?: string;
  }) {
    const decisionSlug = toSafeString(params.decision, 60, 'updated').toLowerCase();
    const derivedOutcome: AuditOutcome =
      params.outcome ||
      (decisionSlug === 'rejected'
        ? 'blocked'
        : decisionSlug === 'submitted' || decisionSlug === 'ready_for_review'
          ? 'pending'
          : 'success');

    return logPlatformAuditEvent({
      organisationId: params.organisationId,
      restaurantId: params.restaurantId,
      ownerUid: params.ownerUid,
      actorUid: params.actorUid,
      actorType: params.actorType || 'user',
      actorEmail: params.actorEmail,
      category: 'content_approval',
      action: `approval.${decisionSlug}`,
      entityType: params.entityType || 'content_item',
      entityId: params.entityId,
      targetLabel: params.targetLabel,
      outcome: derivedOutcome,
      outcomeReason: params.reason || null,
      metadata: {
        decision: decisionSlug,
        ...(params.metadata ?? {}),
      },
      idToken: params.idToken,
    });
  }

  async function logAiGeneration(params: {
    organisationId?: number | string | null;
    restaurantId?: number | string | null;
    ownerUid: string;
    actorUid?: string;
    agentName: string;
    provider?: string;
    model?: string;
    moduleId?: string;
    targetId: string | number;
    targetLabel?: string | null;
    outcome: 'success' | 'failure' | 'blocked';
    outcomeReason?: string | null;
    tokensUsed?: number;
    durationMs?: number;
    metadata?: Record<string, unknown>;
    idToken?: string;
  }) {
    const agentIdentity = params.actorUid
      ? `${params.actorUid} via agent:${params.agentName}`
      : `agent:${params.agentName}`;

    return logPlatformAuditEvent({
      organisationId: params.organisationId,
      restaurantId: params.restaurantId,
      ownerUid: params.ownerUid,
      actorUid: agentIdentity,
      actorType: 'agent',
      category: 'ai_generation',
      action: `ai.${toSafeString(params.moduleId || params.agentName, 60, 'generation').toLowerCase().replace(/[^a-z0-9_.-]/g, '_')}`,
      entityType: 'ai_generation_task',
      entityId: params.targetId,
      targetLabel: params.targetLabel || `${params.agentName}${params.model ? ` (${params.model})` : ''}`,
      outcome: params.outcome,
      outcomeReason: params.outcomeReason || null,
      metadata: {
        agentName: params.agentName,
        provider: params.provider || null,
        model: params.model || null,
        moduleId: params.moduleId || null,
        tokensUsed: typeof params.tokensUsed === 'number' ? params.tokensUsed : null,
        durationMs: typeof params.durationMs === 'number' ? params.durationMs : null,
        ...(params.metadata ?? {}),
      },
      idToken: params.idToken,
    });
  }

  async function logPublishingAttempt(params: {
    organisationId?: number | string | null;
    restaurantId?: number | string | null;
    ownerUid: string;
    actorUid: string;
    actorEmail?: string | null;
    actorType?: AuditActorType;
    channel: string;
    entityType?: string;
    entityId: string | number;
    targetLabel?: string | null;
    outcome: 'success' | 'failure' | 'denied' | 'blocked' | 'queued';
    outcomeReason?: string | null;
    metadata?: Record<string, unknown>;
    idToken?: string;
  }) {
    const channelSlug = toSafeString(params.channel, 60, 'channel').toLowerCase().replace(/[^a-z0-9_.-]/g, '_');
    const actionSuffix =
      params.outcome === 'success'
        ? 'published'
        : params.outcome === 'queued'
          ? 'queued'
          : params.outcome === 'denied' || params.outcome === 'blocked'
            ? 'blocked'
            : 'failed';

    return logPlatformAuditEvent({
      organisationId: params.organisationId,
      restaurantId: params.restaurantId,
      ownerUid: params.ownerUid,
      actorUid: params.actorUid,
      actorType: params.actorType || 'user',
      actorEmail: params.actorEmail,
      category: 'publishing_attempt',
      action: `publish.${channelSlug}.${actionSuffix}`,
      entityType: params.entityType || 'publishing_target',
      entityId: params.entityId,
      targetLabel: params.targetLabel || `${params.channel} #${params.entityId}`,
      outcome: params.outcome,
      outcomeReason: params.outcomeReason || null,
      metadata: {
        channel: params.channel,
        ...(params.metadata ?? {}),
      },
      idToken: params.idToken,
    });
  }

  async function queryAuditLogs(filter: AuditLogQueryFilter): Promise<{
    source: 'postgresql' | 'firestore_fallback';
    logs: Array<{
      id: number;
      timestamp: string;
      actorUid: string;
      actorType: AuditActorType;
      actorEmail: string | null;
      category: AuditCategory;
      action: string;
      entityType: string;
      entityId: string;
      targetLabel: string | null;
      outcome: AuditOutcome;
      outcomeReason: string | null;
      metadata: Record<string, unknown>;
    }>;
  }> {
    const limit = Math.min(200, Math.max(1, Math.round(Number(filter.limit) || 50)));
    const tenantOrgRef =
      filter.organisationId !== null && filter.organisationId !== undefined
        ? toSafeString(filter.organisationId, 64)
        : undefined;
    const tenantRestaurantRef =
      filter.restaurantId !== null && filter.restaurantId !== undefined
        ? toSafeString(filter.restaurantId, 64)
        : undefined;

    try {
      const rows = await deps.queryPostgresRows({
        ownerUid: filter.ownerUid,
        tenantOrgRef,
        tenantRestaurantRef,
        category: filter.category,
        outcome: filter.outcome,
        actorType: filter.actorType,
        entityType: filter.entityType,
        limit,
      });

      return {
        source: 'postgresql',
        logs: rows.map((row) => ({
          id: row.id,
          timestamp: row.createdAt instanceof Date ? row.createdAt.toISOString() : String(row.createdAt),
          actorUid: row.actorUid,
          actorType: (row.actorType as AuditActorType) || 'user',
          actorEmail: row.actorEmail ?? null,
          category: (row.category as AuditCategory) || 'general',
          action: row.action,
          entityType: row.entityType,
          entityId: row.entityId,
          targetLabel: row.targetLabel ?? null,
          outcome: (row.outcome as AuditOutcome) || 'success',
          outcomeReason: row.outcomeReason ?? null,
          metadata: (row.metadata as Record<string, unknown>) || {},
        })),
      };
    } catch {
      if (!tenantOrgRef || !filter.idToken) {
        return { source: 'postgresql', logs: [] };
      }
      const fsRows = await deps
        .queryFirestoreRows({
          organisationId: tenantOrgRef,
          ownerUid: filter.ownerUid,
          idToken: filter.idToken,
        })
        .catch(() => []);

      const mapped = fsRows
        .map((row) => {
          const meta = (row.metadata && typeof row.metadata === 'object' ? row.metadata : {}) as Record<
            string,
            unknown
          >;
          const action = String(row.action || 'platform.action');
          const entityType = String(row.entityType || 'resource');
          const category = (meta.category as AuditCategory) || inferAuditCategory(action, entityType);
          const outcome = inferAuditOutcome(action, meta.outcome as AuditOutcome | undefined);
          const actorType = (meta.actorType as AuditActorType) || 'user';
          return {
            id: Number(row.id) || 0,
            timestamp: String(row.createdAt || ''),
            actorUid: String(row.actorUid || row.ownerUid || ''),
            actorType,
            actorEmail: typeof meta.actorEmail === 'string' ? meta.actorEmail : null,
            category,
            action,
            entityType,
            entityId: String(row.entityId || ''),
            targetLabel: typeof meta.targetLabel === 'string' ? meta.targetLabel : null,
            outcome,
            outcomeReason: typeof meta.outcomeReason === 'string' ? meta.outcomeReason : null,
            metadata: meta,
          };
        })
        .filter((item) => {
          if (filter.category && item.category !== filter.category) return false;
          if (filter.outcome && item.outcome !== filter.outcome) return false;
          if (filter.actorType && item.actorType !== filter.actorType) return false;
          if (filter.entityType && item.entityType !== filter.entityType) return false;
          return true;
        })
        .sort((a, b) => Date.parse(b.timestamp || '0') - Date.parse(a.timestamp || '0'))
        .slice(0, limit);

      return { source: 'firestore_fallback', logs: mapped };
    }
  }

  return {
    logPlatformAuditEvent,
    logContentApproval,
    logAiGeneration,
    logPublishingAttempt,
    queryAuditLogs,
  };
}

export const auditLoggingService = createAuditLoggingService();
