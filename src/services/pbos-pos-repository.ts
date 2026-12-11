import type { HeldBill, ReturnRefundRecord, ReceiptPrinterConfig } from '../domain/pos/types/domain.ts';
import { PBOS_FIRESTORE_COLLECTIONS as C, PbosPersistenceError, type PbosPersistenceAdapter } from './pbos-firestore-store.ts';

/** Typed, outlet-bound views over the existing canonical Firestore repository. */
export class PbosPosRepository {
  constructor(readonly adapter: PbosPersistenceAdapter, readonly outletId: string, readonly orgId?: number) {
    if (!/^[a-z0-9_-]{1,64}$/.test(outletId)) throw new PbosPersistenceError('INVALID_OUTLET', 'Invalid outlet scope.', 422);
  }
  private scoped(row: {orgId?: number}) { return this.orgId === undefined ? this.adapter.driverName === 'test_in_memory' : row.orgId === this.orgId; }
  async heldBills() {
    const records = await this.adapter.queryDocs<HeldBill & { orgId?: number; outletId: string; status: 'held' | 'billed' | 'cancelled' }>(C.heldBills,
      { field: 'outletId', value: this.outletId });
    return records.filter((row) => row.data.status === 'held' && this.scoped(row.data)).map((row) => row.data);
  }
  async creditNotes() {
    return (await this.adapter.queryDocs<ReturnRefundRecord & { orgId?: number; outletId: string }>(C.creditNotes,
      { field: 'outletId', value: this.outletId })).filter(row => this.scoped(row.data)).map((row) => row.data);
  }
  printer() { return this.adapter.getDoc<ReceiptPrinterConfig>(C.posSettings, `${this.outletId}__printer`); }
}
