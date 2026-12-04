import type { z } from 'zod';
import { getFirestoreDb } from '../integrations/firebaseAdmin.js';

export class OutletScopedRepository<T extends { id: string; orgId: string; outletId: string }> {
  constructor(
    private readonly collectionName: string,
    private readonly schema: z.ZodType<T>,
  ) {}

  private getCollectionRef(orgId: string, outletId: string) {
    const db = getFirestoreDb();
    if (!db) {
      throw new Error('FIRESTORE_UNAVAILABLE');
    }
    return db
      .collection('organizations')
      .doc(orgId)
      .collection('outlets')
      .doc(outletId)
      .collection(this.collectionName);
  }

  async getById(orgId: string, outletId: string, id: string): Promise<T | null> {
    const doc = await this.getCollectionRef(orgId, outletId).doc(id).get();
    if (!doc.exists) {
      return null;
    }
    const parsed = this.schema.safeParse(doc.data());
    if (!parsed.success) {
      throw new Error(`Invalid record in ${this.collectionName}/${id}: ${parsed.error.message}`);
    }
    if (parsed.data.orgId !== orgId || parsed.data.outletId !== outletId) {
      throw new Error('CROSS_TENANT_ACCESS_VIOLATION');
    }
    return parsed.data;
  }

  async upsert(orgId: string, outletId: string, record: T): Promise<T> {
    if (record.orgId !== orgId || record.outletId !== outletId) {
      throw new Error('CROSS_TENANT_WRITE_VIOLATION');
    }
    const validated = this.schema.parse(record);
    await this.getCollectionRef(orgId, outletId).doc(validated.id).set(validated, { merge: true });
    return validated;
  }
}
