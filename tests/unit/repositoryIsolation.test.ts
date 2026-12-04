import { describe, expect, it, vi } from 'vitest';
import { salesSummarySchema } from '../../shared/schemas/firestore.js';
import { OutletScopedRepository } from '../../server/repositories/baseRepository.js';
import * as firebaseAdmin from '../../server/integrations/firebaseAdmin.js';

describe('OutletScopedRepository Tenant Isolation', () => {
  it('fails closed when Firestore is unavailable', async () => {
    vi.spyOn(firebaseAdmin, 'getFirestoreDb').mockReturnValue(null);
    const repo = new OutletScopedRepository('sales_daily', salesSummarySchema);

    await expect(repo.getById('paanagam-cafe', 'valayapatty-namakkal', '2026-12-27')).rejects.toThrow(
      'FIRESTORE_UNAVAILABLE',
    );
  });

  it('rejects cross-tenant writes', async () => {
    const repo = new OutletScopedRepository('sales_daily', salesSummarySchema);
    await expect(
      repo.upsert('paanagam-cafe', 'valayapatty-namakkal', {
        id: '2026-12-27',
        orgId: 'namakkal-market',
        outletId: 'other-outlet',
        sourceSystem: 'pos_adapter',
        sourceRecordId: '1',
        createdAt: '2026-12-27T10:00:00.000Z',
        updatedAt: '2026-12-27T10:00:00.000Z',
        schemaVersion: 1,
        periodDate: '2026-12-27',
        grossSalesPaise: 10000,
        discountsPaise: 0,
        refundsPaise: 0,
        netSalesPaise: 10000,
        transactionCount: 1,
      }),
    ).rejects.toThrow('CROSS_TENANT_WRITE_VIOLATION');
  });
});
