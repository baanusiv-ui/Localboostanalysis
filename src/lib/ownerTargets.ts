/**
 * Persistent owner-approved revenue and profitability target validation + audit types.
 * Integer paise only; strict tenant/outlet scope; fail-closed on missing or invalid fields.
 * Does NOT modify POS records or approved menu prices.
 */

export type TargetPeriodKind = 'daily' | 'weekly' | 'monthly';

export type OwnerTargetInput = {
  organizationId: string;
  outletId: string;
  periodKind: TargetPeriodKind;
  effectiveFrom: string; // YYYY-MM-DD (IST)
  revenueTargetPaise: number;
  operatingProfitTargetPaise: number | null;
  foodCostTargetPct: number | null;
  approvedBy: string;
  note?: string;
};

export type ValidatedOwnerTarget = {
  organizationId: string;
  outletId: string;
  periodKind: TargetPeriodKind;
  effectiveFrom: string;
  revenueTargetPaise: number;
  operatingProfitTargetPaise: number | null;
  foodCostTargetPct: number | null;
  approvedBy: string;
  note: string | null;
};

export type OwnerTargetAuditEvent = {
  action: 'created' | 'superseded';
  targetKey: string;
  previousRevenueTargetPaise: number | null;
  nextRevenueTargetPaise: number;
  actor: string;
  recordedAtIso: string;
  reason: string;
};

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const PERIOD_KINDS: ReadonlySet<string> = new Set(['daily', 'weekly', 'monthly']);

const isSafeId = (v: unknown): v is string =>
  typeof v === 'string' && v.trim().length > 0 && v.trim().length <= 128 && !v.includes('/');

const isValidDate = (d: unknown): d is string => {
  if (typeof d !== 'string' || !DATE_RE.test(d)) return false;
  const ms = Date.parse(`${d}T00:00:00Z`);
  return Number.isFinite(ms) && new Date(ms).toISOString().slice(0, 10) === d;
};

export function validateOwnerTarget(raw: unknown): ValidatedOwnerTarget {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('Target payload must be an object');
  }
  const input = raw as Record<string, unknown>;
  if (!isSafeId(input.organizationId) || !isSafeId(input.outletId)) {
    throw new Error('Target requires valid organizationId and outletId');
  }
  if (typeof input.periodKind !== 'string' || !PERIOD_KINDS.has(input.periodKind)) {
    throw new Error('Target periodKind must be daily, weekly, or monthly');
  }
  if (!isValidDate(input.effectiveFrom)) {
    throw new Error('Target effectiveFrom must be a valid YYYY-MM-DD date');
  }
  if (
    typeof input.revenueTargetPaise !== 'number' ||
    !Number.isSafeInteger(input.revenueTargetPaise) ||
    input.revenueTargetPaise <= 0
  ) {
    throw new Error('revenueTargetPaise must be a positive safe integer');
  }
  let operatingProfitTargetPaise: number | null = null;
  if (input.operatingProfitTargetPaise !== null && input.operatingProfitTargetPaise !== undefined) {
    if (
      typeof input.operatingProfitTargetPaise !== 'number' ||
      !Number.isSafeInteger(input.operatingProfitTargetPaise)
    ) {
      throw new Error('operatingProfitTargetPaise must be a safe integer or null');
    }
    operatingProfitTargetPaise = input.operatingProfitTargetPaise;
  }
  let foodCostTargetPct: number | null = null;
  if (input.foodCostTargetPct !== null && input.foodCostTargetPct !== undefined) {
    if (
      typeof input.foodCostTargetPct !== 'number' ||
      !Number.isFinite(input.foodCostTargetPct) ||
      input.foodCostTargetPct <= 0 ||
      input.foodCostTargetPct > 100
    ) {
      throw new Error('foodCostTargetPct must be between 0 (exclusive) and 100 (inclusive)');
    }
    foodCostTargetPct = Math.round(input.foodCostTargetPct * 100) / 100;
  }
  if (!isSafeId(input.approvedBy)) {
    throw new Error('Target requires approvedBy owner identity');
  }
  const note =
    typeof input.note === 'string' && input.note.trim().length > 0
      ? input.note.trim().slice(0, 500)
      : null;

  return {
    organizationId: input.organizationId.trim(),
    outletId: input.outletId.trim(),
    periodKind: input.periodKind as TargetPeriodKind,
    effectiveFrom: input.effectiveFrom,
    revenueTargetPaise: input.revenueTargetPaise,
    operatingProfitTargetPaise,
    foodCostTargetPct,
    approvedBy: input.approvedBy.trim(),
    note,
  };
}

export function buildTargetAuditEvent(
  next: ValidatedOwnerTarget,
  previousRevenueTargetPaise: number | null,
  recordedAtIso: string,
  reason: string
): OwnerTargetAuditEvent {
  if (!Number.isFinite(Date.parse(recordedAtIso))) {
    throw new Error('Invalid recordedAtIso timestamp');
  }
  const cleanReason = reason.trim();
  if (!cleanReason) {
    throw new Error('Audit reason is required');
  }
  return {
    action: previousRevenueTargetPaise === null ? 'created' : 'superseded',
    targetKey: `${next.organizationId}:${next.outletId}:${next.periodKind}:${next.effectiveFrom}`,
    previousRevenueTargetPaise,
    nextRevenueTargetPaise: next.revenueTargetPaise,
    actor: next.approvedBy,
    recordedAtIso,
    reason: cleanReason.slice(0, 500),
  };
}
