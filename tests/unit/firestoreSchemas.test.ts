import { describe, expect, it } from 'vitest';
import { salesSummarySchema } from '../../shared/schemas/firestore.js';

describe('Firestore Typed Schemas', () => {
  it('validates salesSummarySchema with integer paise and required metadata', () => {
    const valid = salesSummarySchema.safeParse({
      id: '2026-12-27',
      orgId: 'paanagam-cafe',
      outletId: 'valayapatty-namakkal',
      sourceSystem: 'pos_adapter',
      sourceRecordId: 'pos-day-2026-12-27',
      createdAt: '2026-12-27T15:00:00.000Z',
      updatedAt: '2026-12-27T15:00:00.000Z',
      schemaVersion: 1,
      periodDate: '2026-12-27',
      grossSalesPaise: 250000,
      discountsPaise: 10000,
      refundsPaise: 0,
      netSalesPaise: 240000,
      transactionCount: 45,
    });
    expect(valid.success).toBe(true);
  });

  it('rejects floating-point paise values', () => {
    const invalid = salesSummarySchema.safeParse({
      id: '2026-12-27',
      orgId: 'paanagam-cafe',
      outletId: 'valayapatty-namakkal',
      sourceSystem: 'pos_adapter',
      sourceRecordId: 'pos-day-2026-12-27',
      createdAt: '2026-12-27T15:00:00.000Z',
      updatedAt: '2026-12-27T15:00:00.000Z',
      schemaVersion: 1,
      periodDate: '2026-12-27',
      grossSalesPaise: 250.5,
      discountsPaise: 0,
      refundsPaise: 0,
      netSalesPaise: 250.5,
      transactionCount: 1,
    });
    expect(invalid.success).toBe(false);
  });
});
