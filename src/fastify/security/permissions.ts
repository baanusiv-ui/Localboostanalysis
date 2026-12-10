import type {
  OrganisationMemberRecord,
  PermissionEffect,
  WorkspaceRole,
} from '../types.ts';

export type IamPermission =
  | 'org:read'
  | 'org:update'
  | 'org:billing.manage'
  | 'members:read'
  | 'members:invite'
  | 'members:update_role'
  | 'members:suspend'
  | 'members:permissions.manage'
  | 'restaurants:read'
  | 'restaurants:create'
  | 'restaurants:update'
  | 'restaurants:delete'
  | 'integrations:read'
  | 'integrations:manage'
  | 'campaigns:read'
  | 'campaigns:write'
  | 'campaigns:publish'
  | 'content:read'
  | 'content:write'
  | 'content:approve'
  | 'content:publish'
  | 'approvals:read'
  | 'approvals:submit'
  | 'approvals:decide'
  | 'analytics:read'
  | 'audit:read';

export interface IamPermissionDescriptor {
  permission: IamPermission;
  domain:
    | 'organisation'
    | 'members'
    | 'restaurants'
    | 'integrations'
    | 'campaigns'
    | 'content'
    | 'approvals'
    | 'analytics'
    | 'audit';
  description: string;
  ownerOnly?: boolean;
}

export const IAM_PERMISSION_CATALOG: readonly IamPermissionDescriptor[] = [
  { permission: 'org:read', domain: 'organisation', description: 'View organisation profile and settings.' },
  { permission: 'org:update', domain: 'organisation', description: 'Update organisation name and workspace metadata.' },
  { permission: 'org:billing.manage', domain: 'organisation', description: 'Change subscription plan and billing configuration.', ownerOnly: true },
  { permission: 'members:read', domain: 'members', description: 'List organisation members and inspect roles.' },
  { permission: 'members:invite', domain: 'members', description: 'Invite or onboard new members into the organisation.' },
  { permission: 'members:update_role', domain: 'members', description: 'Change member roles and assigned outlet scopes.' },
  { permission: 'members:suspend', domain: 'members', description: 'Suspend or reactivate organisation memberships.' },
  { permission: 'members:permissions.manage', domain: 'members', description: 'Assign granular allow/deny permission overrides.', ownerOnly: true },
  { permission: 'restaurants:read', domain: 'restaurants', description: 'Read tenant restaurant profiles within assigned scope.' },
  { permission: 'restaurants:create', domain: 'restaurants', description: 'Create new restaurant profiles in the organisation.' },
  { permission: 'restaurants:update', domain: 'restaurants', description: 'Update restaurant profile metadata and active status.' },
  { permission: 'restaurants:delete', domain: 'restaurants', description: 'Archive or remove restaurant profiles.' },
  { permission: 'integrations:read', domain: 'integrations', description: 'Inspect connected channel and POS integration status.' },
  { permission: 'integrations:manage', domain: 'integrations', description: 'Connect, rotate, or disconnect external integrations.' },
  { permission: 'campaigns:read', domain: 'campaigns', description: 'View marketing campaigns and schedules.' },
  { permission: 'campaigns:write', domain: 'campaigns', description: 'Create and edit draft marketing campaigns.' },
  { permission: 'campaigns:publish', domain: 'campaigns', description: 'Publish live marketing campaigns to external channels.' },
  { permission: 'content:read', domain: 'content', description: 'Read generated content drafts and visual assets.' },
  { permission: 'content:write', domain: 'content', description: 'Create and edit draft content items and assets.' },
  { permission: 'content:approve', domain: 'content', description: 'Approve draft content for publishing.' },
  { permission: 'content:publish', domain: 'content', description: 'Publish approved content to live channels.' },
  { permission: 'approvals:read', domain: 'approvals', description: 'View approval requests and review trails.' },
  { permission: 'approvals:submit', domain: 'approvals', description: 'Submit draft items for owner/approver review.' },
  { permission: 'approvals:decide', domain: 'approvals', description: 'Approve or reject submitted approval requests.' },
  { permission: 'analytics:read', domain: 'analytics', description: 'View cross-channel and POS intelligence dashboards.' },
  { permission: 'audit:read', domain: 'audit', description: 'Inspect tenant IAM and operational audit logs.' },
] as const;

export const ALL_IAM_PERMISSIONS: readonly IamPermission[] = IAM_PERMISSION_CATALOG.map(
  (item) => item.permission
);

const PERMISSION_SET = new Set<string>(ALL_IAM_PERMISSIONS);

export const OWNER_ONLY_PERMISSIONS: ReadonlySet<IamPermission> = new Set(
  IAM_PERMISSION_CATALOG.filter((item) => item.ownerOnly).map((item) => item.permission)
);

export const ROLE_BASE_PERMISSIONS: Record<WorkspaceRole, readonly IamPermission[]> = {
  owner: [...ALL_IAM_PERMISSIONS],
  manager: [
    'org:read',
    'org:update',
    'members:read',
    'members:invite',
    'restaurants:read',
    'restaurants:create',
    'restaurants:update',
    'integrations:read',
    'integrations:manage',
    'campaigns:read',
    'campaigns:write',
    'content:read',
    'content:write',
    'approvals:read',
    'approvals:submit',
    'analytics:read',
    'audit:read',
  ],
  operator: [
    'org:read',
    'members:read',
    'restaurants:read',
    'integrations:read',
    'campaigns:read',
    'campaigns:write',
    'content:read',
    'content:write',
    'approvals:read',
    'approvals:submit',
    'analytics:read',
  ],
  viewer: [
    'org:read',
    'members:read',
    'restaurants:read',
    'integrations:read',
    'campaigns:read',
    'content:read',
    'approvals:read',
    'analytics:read',
  ],
};

export function isValidIamPermission(value: unknown): value is IamPermission {
  return typeof value === 'string' && PERMISSION_SET.has(value);
}

export function resolveEffectivePermissions(
  role: WorkspaceRole,
  overrides: ReadonlyArray<{ permission: IamPermission; effect: PermissionEffect }> = []
): ReadonlySet<IamPermission> {
  const effective = new Set<IamPermission>(ROLE_BASE_PERMISSIONS[role] ?? []);

  // Apply explicit allow overrides first, then explicit deny overrides so deny always takes precedence.
  for (const entry of overrides) {
    if (entry.effect === 'allow' && isValidIamPermission(entry.permission)) {
      effective.add(entry.permission);
    }
  }
  for (const entry of overrides) {
    if (entry.effect === 'deny' && isValidIamPermission(entry.permission)) {
      effective.delete(entry.permission);
    }
  }

  return effective;
}

export function hasPermission(
  effective: ReadonlySet<IamPermission>,
  required: IamPermission
): boolean {
  return effective.has(required);
}

export function hasAllPermissions(
  effective: ReadonlySet<IamPermission>,
  required: readonly IamPermission[]
): boolean {
  return required.every((perm) => effective.has(perm));
}

export function hasAnyPermission(
  effective: ReadonlySet<IamPermission>,
  required: readonly IamPermission[]
): boolean {
  return required.some((perm) => effective.has(perm));
}

export interface OverrideMutationValidationInput {
  actorRole: WorkspaceRole;
  actorUserId: number;
  actorEffectivePermissions: ReadonlySet<IamPermission>;
  targetMember: Pick<OrganisationMemberRecord, 'userId' | 'role'>;
  activeOwnerCount: number;
  overrides: ReadonlyArray<{ permission: string; effect: string }>;
}

export interface OverrideMutationValidationResult {
  valid: boolean;
  reason?: string;
  normalized?: Array<{ permission: IamPermission; effect: PermissionEffect }>;
}

export function validatePermissionOverrideMutation(
  input: OverrideMutationValidationInput
): OverrideMutationValidationResult {
  if (!input.actorEffectivePermissions.has('members:permissions.manage')) {
    return { valid: false, reason: 'Forbidden: Missing members:permissions.manage permission.' };
  }

  if (input.targetMember.role === 'owner' && input.actorRole !== 'owner') {
    return {
      valid: false,
      reason: 'Forbidden: Only an organisation owner can modify permissions of an owner.',
    };
  }

  const seen = new Set<string>();
  const normalized: Array<{ permission: IamPermission; effect: PermissionEffect }> = [];

  for (const item of input.overrides) {
    if (!isValidIamPermission(item.permission)) {
      return { valid: false, reason: `Unknown permission "${String(item.permission)}".` };
    }
    if (item.effect !== 'allow' && item.effect !== 'deny') {
      return {
        valid: false,
        reason: `Invalid permission effect "${String(item.effect)}". Expected "allow" or "deny".`,
      };
    }
    if (seen.has(item.permission)) {
      return {
        valid: false,
        reason: `Duplicate override entry for permission "${item.permission}".`,
      };
    }
    seen.add(item.permission);

    if (item.effect === 'allow') {
      if (input.actorRole !== 'owner' && OWNER_ONLY_PERMISSIONS.has(item.permission)) {
        return {
          valid: false,
          reason: `Forbidden: Permission "${item.permission}" can only be granted by an organisation owner.`,
        };
      }
      if (!input.actorEffectivePermissions.has(item.permission)) {
        return {
          valid: false,
          reason: `Forbidden: Cannot grant permission "${item.permission}" that you do not possess.`,
        };
      }
    }

    if (
      item.effect === 'deny' &&
      item.permission === 'members:permissions.manage' &&
      input.targetMember.role === 'owner' &&
      input.activeOwnerCount <= 1
    ) {
      return {
        valid: false,
        reason: 'Cannot revoke members:permissions.manage from the last active owner.',
      };
    }

    normalized.push({ permission: item.permission, effect: item.effect });
  }

  return { valid: true, normalized };
}

/**
 * Enforces optional outlet-level scoping for operators and viewers.
 * Owners and managers have organisation-wide restaurant access;
 * operators and viewers with non-empty assignedOutletIds can only access assigned restaurants.
 */
export function canAccessRestaurantOutlet(
  membership: Pick<OrganisationMemberRecord, 'role' | 'assignedOutletIds'>,
  restaurantId: number
): boolean {
  if (membership.role === 'owner' || membership.role === 'manager') {
    return true;
  }
  const assigned = membership.assignedOutletIds || [];
  if (assigned.length === 0) {
    return true;
  }
  return assigned.includes(String(restaurantId));
}

export function isSafeHttpUrl(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return true;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}
