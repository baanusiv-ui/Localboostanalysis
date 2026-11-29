import type { HeldBill, ReturnRefundRecord, ReceiptPrinterConfig } from '../domain/pos/types/domain.ts';
import { PBOS_FIRESTORE_COLLECTIONS as C, PbosPersistenceError, type PbosPersistenceAdapter } from './pbos-firestore-store.ts';

/** Typed, outlet-bound views over the existing canonical Firestore repository. */
export class PbosPosRepository {
  constructor(readonly adapter: PbosPersistenceAdapter, readonly outletId: string) {
    if (!/^[a-z0-9_-]{1,64}$/.test(outletId)) throw new PbosPersistenceError('INVALID_OUTLET', 'Invalid outlet scope.', 422);
  }
  async heldBills() {
    const records = await this.adapter.queryDocs<HeldBill & { outletId: string; status: 'held' | 'billed' | 'cancelled' }>(C.heldBills,
      { field: 'outletId', value: this.outletId });
    return records.filter((row) => row.data.status === 'held').map((row) => row.data);
  }
  async creditNotes() {
    return (await this.adapter.queryDocs<ReturnRefundRecord & { outletId: string }>(C.creditNotes,
      { field: 'outletId', value: this.outletId })).map((row) => row.data);
  }
  printer() { return this.adapter.getDoc<ReceiptPrinterConfig>(C.posSettings, `${this.outletId}__printer`); }
}
