import { auditLoggingService } from './audit-logging-service';

export type ApprovalStatusRaw =
  | 'Draft'
  | 'Ready for Review'
  | 'Pending'
  | 'Approved'
  | 'Rejected'
  | 'Publishing'
  | 'Published'
  | 'draft'
  | 'ready_for_review'
  | 'pending'
  | 'approved'
  | 'rejected'
  | 'publishing'
  | 'published';

export type NormalizedApprovalStatus =
  | 'Draft'
  | 'Ready for Review'
  | 'Pending'
  | 'Approved'
  | 'Rejected'
  | 'Publishing'
  | 'Published';

export interface ApprovalEntityRecord {
  id: string | number;
  title?: string | null;
  caption?: string | null;
  body?: string | null;
  content?: string | null;
  mediaUrl?: string | null;
  status: ApprovalStatusRaw | string;
  approvedVersion?: number | null;
  approvedByUid?: string | null;
  approvedByEmail?: string | null;
  approvedAt?: string | null;
  approvalInvalidated?: boolean;
  [key: string]: unknown;
}

export interface ApprovalTransitionParams {
  entity: ApprovalEntityRecord;
  targetStatus: ApprovalStatusRaw | string;
  actorUid: string;
  actorEmail?: string | null;
  actorRole?: string;
  restaurantId?: number | string | null;
  organisationId?: number | string | null;
  reason?: string | null;
  idToken?: string;
}

export interface ApprovalEditParams {
  entity: ApprovalEntityRecord;
  updatedFields: Partial<ApprovalEntityRecord>;
  actorUid: string;
  actorEmail?: string | null;
  restaurantId?: number | string | null;
  organisationId?: number | string | null;
  idToken?: string;
}

const STATUS_MAP: Record<string, NormalizedApprovalStatus> = {
  draft: 'Draft',
  'ready for review': 'Ready for Review',
  ready_for_review: 'Ready for Review',
  pending: 'Pending',
  approved: 'Approved',
  rejected: 'Rejected',
  publishing: 'Publishing',
  published: 'Published',
};

export function normalizeApprovalStatus(status: unknown): NormalizedApprovalStatus {
  if (!status) return 'Draft';
  const str = String(status).trim().toLowerCase();
  return STATUS_MAP[str] || 'Draft';
}

const ALLOWED_TRANSITIONS: Record<NormalizedApprovalStatus, NormalizedApprovalStatus[]> = {
  'Draft': ['Ready for Review', 'Pending', 'Approved', 'Rejected'],
  'Ready for Review': ['Draft', 'Pending', 'Approved', 'Rejected'],
  'Pending': ['Draft', 'Ready for Review', 'Approved', 'Rejected'],
  'Approved': ['Draft', 'Ready for Review', 'Pending', 'Publishing', 'Rejected'],
  'Rejected': ['Draft', 'Ready for Review', 'Pending'],
  'Publishing': ['Published', 'Rejected', 'Draft'],
  'Published': ['Draft', 'Ready for Review'],
};

export class ApprovalEngineModule {
  /**
   * Validates if a state transition is permitted by the state machine.
   */
  public canTransition(currentStatus: unknown, targetStatus: unknown): boolean {
    const current = normalizeApprovalStatus(currentStatus);
    const target = normalizeApprovalStatus(targetStatus);
    if (current === target) return true;
    const allowed = ALLOWED_TRANSITIONS[current] || [];
    return allowed.includes(target);
  }

  /**
   * Executes a state transition with validation, permission rules, and audit logging.
   */
  public async transition(params: ApprovalTransitionParams): Promise<{
    entity: ApprovalEntityRecord;
    previousStatus: NormalizedApprovalStatus;
    nextStatus: NormalizedApprovalStatus;
    transitionAllowed: boolean;
  }> {
    const currentStatus = normalizeApprovalStatus(params.entity.status);
    const targetStatus = normalizeApprovalStatus(params.targetStatus);

    const allowed = this.canTransition(currentStatus, targetStatus);
    if (!allowed) {
      throw new Error(`Invalid approval state transition from '${currentStatus}' to '${targetStatus}'.`);
    }

    // Role enforcement for approval / rejection (owner or manager required for Approved/Rejected)
    if ((targetStatus === 'Approved' || targetStatus === 'Rejected') && params.actorRole) {
      const role = String(params.actorRole).toLowerCase();
      if (role !== 'owner' && role !== 'manager' && role !== 'administrator') {
        throw new Error(`User role '${params.actorRole}' is unauthorized to transition content to '${targetStatus}'. Owner or manager role required.`);
      }
    }

    const nowIso = new Date().toISOString();
    const updatedEntity: ApprovalEntityRecord = {
      ...params.entity,
      status: targetStatus,
    };

    if (targetStatus === 'Approved') {
      const currentVersion = Number(params.entity.approvedVersion || 0);
      updatedEntity.approvedVersion = currentVersion + 1;
      updatedEntity.approvedByUid = params.actorUid;
      updatedEntity.approvedByEmail = params.actorEmail || null;
      updatedEntity.approvedAt = nowIso;
      updatedEntity.approvalInvalidated = false;
    } else if (targetStatus === 'Rejected' || targetStatus === 'Draft') {
      if (targetStatus === 'Draft') {
        updatedEntity.approvalInvalidated = true;
      }
    }

    try {
      await auditLoggingService.logContentApproval({
        organisationId: params.organisationId,
        restaurantId: params.restaurantId,
        ownerUid: params.actorUid,
        actorUid: params.actorUid,
        actorEmail: params.actorEmail,
        decision: targetStatus.toLowerCase().replace(/\s+/g, '_'),
        entityId: params.entity.id,
        targetLabel: String(params.entity.title || params.entity.caption || `Entity #${params.entity.id}`),
        reason: params.reason || null,
        idToken: params.idToken,
      });
    } catch {
      // non-blocking audit log
    }

    return {
      entity: updatedEntity,
      previousStatus: currentStatus,
      nextStatus: targetStatus,
      transitionAllowed: true,
    };
  }

  /**
   * Evaluates content edits and automatically invalidates approval status if approved or published content is modified.
   */
  public async evaluateContentEdit(params: ApprovalEditParams): Promise<{
    entity: ApprovalEntityRecord;
    approvalInvalidated: boolean;
    previousStatus: NormalizedApprovalStatus;
    newStatus: NormalizedApprovalStatus;
  }> {
    const currentStatus = normalizeApprovalStatus(params.entity.status);
    const wasApprovedOrPublished = currentStatus === 'Approved' || currentStatus === 'Published';

    const materialFields: Array<keyof ApprovalEntityRecord> = ['title', 'caption', 'body', 'content', 'mediaUrl'];
    let materialChanged = false;
    for (const field of materialFields) {
      if (
        params.updatedFields[field] !== undefined &&
        params.updatedFields[field] !== params.entity[field]
      ) {
        materialChanged = true;
        break;
      }
    }

    const approvalInvalidated = wasApprovedOrPublished && materialChanged;
    const nextStatus: NormalizedApprovalStatus = approvalInvalidated ? 'Draft' : currentStatus;

    const updatedEntity: ApprovalEntityRecord = {
      ...params.entity,
      ...params.updatedFields,
      status: nextStatus,
    };

    if (approvalInvalidated) {
      updatedEntity.approvalInvalidated = true;
      updatedEntity.approvedAt = null;
      updatedEntity.approvedByUid = null;
      updatedEntity.approvedByEmail = null;

      try {
        await auditLoggingService.logContentApproval({
          organisationId: params.organisationId,
          restaurantId: params.restaurantId,
          ownerUid: params.actorUid,
          actorUid: params.actorUid,
          actorEmail: params.actorEmail,
          decision: 'approval_invalidated_by_edit',
          entityId: params.entity.id,
          targetLabel: String(params.entity.title || params.entity.caption || `Entity #${params.entity.id}`),
          reason: 'Content was edited after approval; state automatically reset to Draft.',
          idToken: params.idToken,
        });
      } catch {
        // non-blocking audit log
      }
    }

    return {
      entity: updatedEntity,
      approvalInvalidated,
      previousStatus: currentStatus,
      newStatus: nextStatus,
    };
  }
}

export const approvalEngineModule = new ApprovalEngineModule();
