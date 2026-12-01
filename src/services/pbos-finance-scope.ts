import { verifyOutletAccess, verifyOrganisationScope } from '../lib/pbos-rbac.ts';
import { PbosPersistenceError } from './pbos-firestore-store.ts';
export interface FinanceContext { orgId: number; outletId: string; uid: string; role: string; assignedOutletIds?: string[] | null; authorizedOutletIds?: string[] | null }
export function assertFinanceScope(c: FinanceContext, roles: string[]) {
 if (!Number.isSafeInteger(c.orgId) || !verifyOrganisationScope({verifiedOrganisationId:c.orgId}).allowed || !c.uid || !roles.includes(c.role.toLowerCase()) || !c.outletId || !verifyOutletAccess({role:c.role,requestedOutletId:c.outletId,assignedOutletIds:c.assignedOutletIds,authorizedOutletIds:c.authorizedOutletIds}).allowed) throw new PbosPersistenceError('FINANCE_SCOPE_DENIED','Verified finance scope required',403);
}
export function sameScope(row: any,c: FinanceContext) { return row?.orgId === c.orgId && row?.outletId === c.outletId; }
