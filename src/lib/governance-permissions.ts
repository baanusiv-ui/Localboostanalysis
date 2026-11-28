import type { InvitableMemberRole, WorkspaceRole } from './api.ts';

export const INVITABLE_ROLES: readonly InvitableMemberRole[] = [
  'administrator',
  'manager',
  'cashier',
  'kitchen_staff',
  'marketing_staff',
  'customer',
  'operator',
  'viewer',
] as const;

export const INVITABLE_ROLE_OPTIONS: ReadonlyArray<{
  value: InvitableMemberRole;
  label: string;
  description: string;
}> = [
  {
    value: 'administrator',
    label: 'Administrator',
    description: 'Full PBOS governance, Firebase consolidation, and cross-outlet settings.',
  },
  {
    value: 'manager',
    label: 'Manager',
    description: 'Manage outlet operations, finance, inventory, recipes/SOP, and marketing.',
  },
  {
    value: 'cashier',
    label: 'Cashier',
    description: 'POS billing, Bill QR, order confirmation, blind shift close (no finance/cash balances).',
  },
  {
    value: 'kitchen_staff',
    label: 'Kitchen Staff',
    description: 'Live order KDS prep, approved recipes & SOP training, inventory read-only.',
  },
  {
    value: 'marketing_staff',
    label: 'Marketing Staff',
    description: 'Website content, Meta social, WhatsApp, SEO/GEO, and non-financial loyalty.',
  },
  {
    value: 'customer',
    label: 'Customer',
    description: 'Public storefront, self orders, loyalty offers, and QR receipts only.',
  },
  {
    value: 'operator',
    label: 'Operator (Legacy)',
    description: 'Daily POS billing, order activity, and customer communication.',
  },
  {
    value: 'viewer',
    label: 'Viewer (Legacy)',
    description: 'Read-only visibility across non-financial dashboards and visibility tools.',
  },
];

export class OwnerPermissionError extends Error {
  public readonly code = 'OWNER_ROLE_REQUIRED' as const;
  public readonly attemptedRole: string;

  constructor(attemptedRole: string, actionLabel = 'add workspace members') {
    super(
      `Permission denied: Role '${attemptedRole || 'unknown'}' cannot ${actionLabel}. Only workspace owners are permitted.`
    );
    this.name = 'OwnerPermissionError';
    this.attemptedRole = attemptedRole;
  }
}

/**
 * Strictly checks whether the active workspace member holds the 'owner' role.
 */
export function isOwnerRole(
  role: WorkspaceRole | string | null | undefined
): role is 'owner' {
  return role === 'owner';
}

/**
 * Permission check wrapper for privileged GovernanceAndAuditView API triggers.
 * Ensures only users with the 'owner' role can invoke the wrapped async API call;
 * non-owners are blocked immediately before any network request is dispatched.
 */
export function createOwnerGuardedAction<TArgs extends unknown[], TResult>(
  userRole: WorkspaceRole | string | null | undefined,
  action: (...args: TArgs) => Promise<TResult>,
  actionLabel = 'add workspace members'
): (...args: TArgs) => Promise<TResult> {
  return async (...args: TArgs): Promise<TResult> => {
    if (!isOwnerRole(userRole)) {
      throw new OwnerPermissionError(String(userRole ?? 'unknown'), actionLabel);
    }
    return action(...args);
  };
}

export interface InviteMemberInput {
  email: string;
  displayName?: string;
  role: string;
  existingEmails?: string[];
}

export interface ValidatedInviteMemberPayload {
  email: string;
  displayName: string;
  role: InvitableMemberRole;
}

export function validateInviteMemberInput(
  input: InviteMemberInput
):
  | { ok: true; payload: ValidatedInviteMemberPayload }
  | { ok: false; error: string } {
  const email = String(input.email || '').trim().toLowerCase();
  if (!email || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
    return { ok: false, error: 'Please enter a valid email address.' };
  }

  const role = String(input.role || '').trim().toLowerCase();
  if (!INVITABLE_ROLES.includes(role as InvitableMemberRole)) {
    return {
      ok: false,
      error: 'Select a valid member role: manager, operator, or viewer.',
    };
  }

  const existingSet = new Set(
    (input.existingEmails || []).map((e) => String(e || '').trim().toLowerCase())
  );
  if (existingSet.has(email)) {
    return {
      ok: false,
      error: `${email} is already a member of this workspace.`,
    };
  }

  const rawDisplayName = String(input.displayName || '').trim();
  const displayName = (rawDisplayName || email.split('@')[0] || 'Team Member').slice(0, 160);

  return {
    ok: true,
    payload: {
      email,
      displayName,
      role: role as InvitableMemberRole,
    },
  };
}
