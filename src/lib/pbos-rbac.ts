/**
 * Paanagam Business OS (PBOS) — Unified 7-Role RBAC & Outlet Isolation Matrix
 *
 * Enforces strict backend and UI permission boundaries across all 7 PBOS roles
 * (plus backward compatibility for legacy 'operator' and 'viewer' roles):
 *   - owner
 *   - administrator
 *   - manager
 *   - cashier          (blocked from financial dashboards & restricted cash balances)
 *   - kitchen_staff    (orders/KDS, recipes & SOP, inventory read only)
 *   - marketing_staff  (marketing, website content, SEO/GEO, WhatsApp, CRM/loyalty non-financial)
 *   - customer         (strictly public storefront, self orders, loyalty offers, QR receipts ONLY)
 *
 * Security Invariants:
 *   - Fail closed: unknown or missing roles map to 'customer' (never 'owner' or 'operator').
 *   - Fail closed outlet isolation: outlet-scoped roles MUST have a non-empty assignedOutletIds list
 *     and the requested outletId MUST be explicitly included in assignedOutletIds.
 *   - Owner & administrator cross-outlet access is strictly scoped to authorizedOutletIds when provided.
 */

export const PBOS_ROLES = [
  'owner',
  'administrator',
  'manager',
  'cashier',
  'kitchen_staff',
  'accountant',
  'marketing_staff',
  'customer',
  // Legacy compatibility roles preserved from prior releases
  'operator',
  'viewer',
] as const;

export type PbosRole = (typeof PBOS_ROLES)[number];

export const INVITABLE_PBOS_ROLES: readonly Exclude<PbosRole, 'owner'>[] = [
  'administrator',
  'manager',
  'cashier',
  'kitchen_staff',
  'accountant',
  'marketing_staff',
  'customer',
  'operator',
  'viewer',
] as const;

export type PbosPermission =
  | 'executive_dashboard:read'
  | 'billing:read'
  | 'billing:create'
  | 'billing:refund'
  | 'pos:petty_expense_approve'
  | 'billing:offline_sync'
  | 'billing:print_receipt'
  | 'orders:read'
  | 'orders:confirm'
  | 'orders:kitchen_prep'
  | 'inventory:read'
  | 'inventory:write'
  | 'finance:read'
  | 'finance:cash_balances'
  | 'finance:reconcile'
  | 'recipes_sop:read'
  | 'recipes_sop:publish'
  | 'staff_operations:read'
  | 'staff_operations:shift_close'
  | 'staff_operations:manage'
  | 'website:read'
  | 'website:manage'
  | 'customers_loyalty:read'
  | 'customers_loyalty:manage'
  | 'marketing:read'
  | 'marketing:manage'
  | 'whatsapp:read'
  | 'whatsapp:manage'
  | 'seo_geo:read'
  | 'seo_geo:manage'
  | 'automations:read'
  | 'automations:manage'
  | 'settings:read'
  | 'settings:governance'
  | 'migration:manage'
  | 'public:storefront'
  | 'public:self_order'
  | 'public:qr_receipt';

export type PbosNavSectionId =
  | 'executive_dashboard'
  | 'business_intelligence'
  | 'sales_intelligence'
  | 'competitor_intelligence'
  | 'ai_advisor'
  | 'reports_alerts'
  | 'billing'
  | 'orders'
  | 'inventory_purchases'
  | 'finance'
  | 'recipes_sop'
  | 'staff_operations'
  | 'facilities_utilities'
  | 'website_management'
  | 'customers_loyalty'
  | 'marketing'
  | 'whatsapp_communications'
  | 'seo_geo'
  | 'automations'
  | 'settings';

export const DEFAULT_PBOS_OUTLET_ID = 'valayapatty-main';

const ALL_INTERNAL_PERMISSIONS: readonly PbosPermission[] = [
  'executive_dashboard:read',
  'billing:read',
  'billing:create',
  'billing:refund',
  'pos:petty_expense_approve',
  'billing:offline_sync',
  'billing:print_receipt',
  'orders:read',
  'orders:confirm',
  'orders:kitchen_prep',
  'inventory:read',
  'inventory:write',
  'finance:read',
  'finance:cash_balances',
  'finance:reconcile',
  'recipes_sop:read',
  'recipes_sop:publish',
  'staff_operations:read',
  'staff_operations:shift_close',
  'staff_operations:manage',
  'website:read',
  'website:manage',
  'customers_loyalty:read',
  'customers_loyalty:manage',
  'marketing:read',
  'marketing:manage',
  'whatsapp:read',
  'whatsapp:manage',
  'seo_geo:read',
  'seo_geo:manage',
  'automations:read',
  'automations:manage',
  'settings:read',
  'settings:governance',
  'migration:manage',
  'public:storefront',
  'public:self_order',
  'public:qr_receipt',
];

export const PBOS_ROLE_PERMISSIONS: Record<PbosRole, ReadonlySet<PbosPermission>> = {
  owner: new Set<PbosPermission>(ALL_INTERNAL_PERMISSIONS),
  administrator: new Set<PbosPermission>(ALL_INTERNAL_PERMISSIONS),
  manager: new Set<PbosPermission>([
    // Managers: POS-only operational permissions (no owner Intelligence, Finance, Marketing, Website, SEO, or Settings)
    'billing:read',
    'billing:create',
    'billing:refund',
  'pos:petty_expense_approve',
    'billing:offline_sync',
    'billing:print_receipt',
    'orders:read',
    'orders:confirm',
    'orders:kitchen_prep',
    'inventory:read',
    'inventory:write',
    'recipes_sop:read',
    'staff_operations:read',
    'staff_operations:shift_close',
    'customers_loyalty:read',
    'public:storefront',
    'public:self_order',
    'public:qr_receipt',
  ]),
  accountant: new Set<PbosPermission>([
    'billing:refund',
  'pos:petty_expense_approve',
    'orders:read', 'staff_operations:read', 'finance:read',
    'finance:cash_balances', 'finance:reconcile',
  ]),
  // Cashiers: billing, order confirmation, blind shift close, SOP read — NEVER financial dashboards or cash balances
  cashier: new Set<PbosPermission>([
    'billing:read',
    'billing:create',
    'billing:offline_sync',
    'billing:print_receipt',
    'orders:read',
    'orders:confirm',
    'recipes_sop:read',
    'staff_operations:read',
    'staff_operations:shift_close',
    'public:storefront',
    'public:qr_receipt',
  ]),
  // Kitchen staff: live order prep/KDS, recipes/SOP & training, inventory read — NEVER finance, billing, or CRM
  kitchen_staff: new Set<PbosPermission>([
    'orders:read',
    'orders:kitchen_prep',
    'inventory:read',
    'recipes_sop:read',
    'public:storefront',
  ]),
  // Marketing staff: website content, CRM/loyalty, marketing, WhatsApp, SEO/GEO — NEVER finance or cash balances
  marketing_staff: new Set<PbosPermission>([
    'website:read',
    'website:manage',
    'customers_loyalty:read',
    'customers_loyalty:manage',
    'marketing:read',
    'marketing:manage',
    'whatsapp:read',
    'whatsapp:manage',
    'seo_geo:read',
    'seo_geo:manage',
    'public:storefront',
  ]),
  // Customers: strictly public storefront, own orders, loyalty/offers, privacy-protected QR receipts ONLY
  customer: new Set<PbosPermission>([
    'public:storefront',
    'public:self_order',
    'public:qr_receipt',
  ]),
  // Legacy operator maps to cashier + basic WhatsApp/CRM handling (no finance/cash balances)
  operator: new Set<PbosPermission>([
    'billing:read',
    'billing:create',
    'billing:offline_sync',
    'billing:print_receipt',
    'orders:read',
    'orders:confirm',
    'inventory:read',
    'recipes_sop:read',
    'staff_operations:read',
    'staff_operations:shift_close',
    'whatsapp:read',
    'customers_loyalty:read',
    'public:storefront',
    'public:qr_receipt',
  ]),
  // Legacy viewer maps to non-sensitive read-only dashboard & operational visibility (no cash balances/mutations)
  viewer: new Set<PbosPermission>([
    'executive_dashboard:read',
    'orders:read',
    'inventory:read',
    'recipes_sop:read',
    'website:read',
    'marketing:read',
    'seo_geo:read',
    'public:storefront',
  ]),
};

export const PBOS_SECTION_REQUIRED_PERMISSION: Record<PbosNavSectionId, PbosPermission> = {
  executive_dashboard: 'executive_dashboard:read',
  business_intelligence: 'executive_dashboard:read',
  sales_intelligence: 'executive_dashboard:read',
  competitor_intelligence: 'seo_geo:read',
  ai_advisor: 'executive_dashboard:read',
  reports_alerts: 'executive_dashboard:read',
  billing: 'billing:read',
  orders: 'orders:read',
  inventory_purchases: 'inventory:read',
  finance: 'finance:read',
  recipes_sop: 'recipes_sop:read',
  staff_operations: 'staff_operations:shift_close',
  facilities_utilities: 'settings:read',
  website_management: 'website:read',
  customers_loyalty: 'customers_loyalty:read',
  marketing: 'marketing:read',
  whatsapp_communications: 'whatsapp:read',
  seo_geo: 'seo_geo:read',
  automations: 'automations:read',
  settings: 'settings:read',
};

export function normalizePbosRole(role: string | null | undefined): PbosRole {
  const raw = String(role || '').trim().toLowerCase();
  if ((PBOS_ROLES as readonly string[]).includes(raw)) {
    return raw as PbosRole;
  }
  return 'customer';
}

export function isPrivilegedAdminRole(role: string | null | undefined): boolean {
  const normalized = normalizePbosRole(role);
  return normalized === 'owner' || normalized === 'administrator';
}

export function hasPbosPermission(
  role: string | null | undefined,
  permission: PbosPermission
): boolean {
  const normalized = normalizePbosRole(role);
  return PBOS_ROLE_PERMISSIONS[normalized].has(permission);
}

export function canAccessPbosSection(
  role: string | null | undefined,
  sectionId: PbosNavSectionId
): boolean {
  const reqPerm = PBOS_SECTION_REQUIRED_PERMISSION[sectionId];
  return hasPbosPermission(role, reqPerm);
}

export function isInternalStaffRole(role: string | null | undefined): boolean {
  const normalized = normalizePbosRole(role);
  return normalized !== 'customer';
}

export function canViewRestrictedFinancials(role: string | null | undefined): boolean {
  return (
    hasPbosPermission(role, 'finance:read') &&
    hasPbosPermission(role, 'finance:cash_balances')
  );
}

export interface OutletAccessDecision {
  allowed: boolean;
  outletId: string;
  reason?: string;
}

export function verifyOrganisationScope(params: {
  requestedOrganisationId?: number | string | null;
  verifiedOrganisationId?: number | null;
}): { allowed: boolean; reason?: string } {
  if (!params.verifiedOrganisationId || params.verifiedOrganisationId <= 0) {
    return { allowed: false, reason: 'Missing verified organisation membership.' };
  }
  if (
    params.requestedOrganisationId !== undefined &&
    params.requestedOrganisationId !== null &&
    String(params.requestedOrganisationId).trim() !== ''
  ) {
    const parsed = Number(params.requestedOrganisationId);
    if (!Number.isInteger(parsed) || parsed !== params.verifiedOrganisationId) {
      return {
        allowed: false,
        reason: 'Cross-organisation access rejected.',
      };
    }
  }
  return { allowed: true };
}

/**
 * Strict fail-closed outlet isolation check.
 * - Rejects invalid outletId format.
 * - Rejects 'customer' from internal outlet operational access.
 * - For 'owner' and 'administrator': allowed across verified organisation outlets
 *   (and strictly rejected if authorizedOutletIds is provided and does NOT include requestedOutletId).
 * - For all outlet-scoped staff roles ('manager', 'cashier', 'kitchen_staff', 'marketing_staff',
 *   'operator', 'viewer'): FAILS CLOSED whenever assignedOutletIds is missing/empty OR does not
 *   explicitly include the requested outletId.
 */
export function verifyOutletAccess(params: {
  role: string | null | undefined;
  requestedOutletId?: string | null;
  assignedOutletIds?: string[] | null;
  authorizedOutletIds?: string[] | null;
}): OutletAccessDecision {
  const normalizedRole = normalizePbosRole(params.role);
  const requested = String(params.requestedOutletId || DEFAULT_PBOS_OUTLET_ID)
    .trim()
    .toLowerCase();

  if (!/^[a-z0-9_-]{2,64}$/.test(requested)) {
    return {
      allowed: false,
      outletId: DEFAULT_PBOS_OUTLET_ID,
      reason: 'Invalid outletId format.',
    };
  }

  if (normalizedRole === 'customer') {
    return {
      allowed: false,
      outletId: requested,
      reason: 'Customers cannot access internal outlet records.',
    };
  }

  const normalizedAuthorizedOrgOutlets = (params.authorizedOutletIds || [])
    .map((id) => String(id || '').trim().toLowerCase())
    .filter(Boolean);

  if (normalizedRole === 'owner' || normalizedRole === 'administrator') {
    if (
      !normalizedAuthorizedOrgOutlets.includes(requested)
    ) {
      return {
        allowed: false,
        outletId: requested,
        reason: `Outlet '${requested}' does not belong to your verified organisation.`,
      };
    }
    return { allowed: true, outletId: requested };
  }

  const assigned = (params.assignedOutletIds || [])
    .map((id) => String(id || '').trim().toLowerCase())
    .filter(Boolean);

  if (assigned.length === 0) {
    return {
      allowed: false,
      outletId: requested,
      reason: `Outlet isolation violation: role '${normalizedRole}' has no assigned outlets configured.`,
    };
  }

  if (!assigned.includes(requested)) {
    return {
      allowed: false,
      outletId: requested,
      reason: `Outlet isolation violation: role '${normalizedRole}' is not authorized for outlet '${requested}'.`,
    };
  }

  if (
    !normalizedAuthorizedOrgOutlets.includes(requested)
  ) {
    return {
      allowed: false,
      outletId: requested,
      reason: `Outlet '${requested}' is outside verified organisation boundaries.`,
    };
  }

  return { allowed: true, outletId: requested };
}
