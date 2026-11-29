import test from 'node:test';
import assert from 'node:assert/strict';
import { createInMemoryPbosAdapter } from '../src/services/pbos-firestore-store.ts';
import { createSourceBackupSnapshot, executeMigrationRun, PBOS_SOURCE_FIREBASE_TARGETS,
  type MigrationDataAdapter } from '../src/services/pbos-migration-service.ts';

test('backup includes discovered unmapped collections and live migration stops before any operational write', async () => {
  const stateStore = createInMemoryPbosAdapter();
  let writes = 0;
  const adapter: MigrationDataAdapter = {
    async probeTarget() { return { accessible: true, collectionsFound: ['bills', 'heldBills'] }; },
    async readCollection(target, col) {
      return target.key !== 'master' && col === 'heldBills' ? [{ id: 'HOLD-1', collection: col, data: { note: 'preserve' } }] : [];
    },
    async writeCollectionDocs(_target, _collection, docs) { writes += docs.length; return docs.length; },
    async deleteCollectionDocs() { throw new Error('Source deletion is forbidden.'); },
  };
  const backup = await createSourceBackupSnapshot('pos', adapter, stateStore);
  assert.equal(backup.collections.heldBills[0].data.note, 'preserve');
  const run = await executeMigrationRun({ sourceApp: 'pos', mode: 'live', adapter, stateStore });
  assert.equal(run.status, 'failed'); assert.equal(writes, 0);
});

test('production-shaped persistence refuses live migration without explicit reviewed-backup approval', async () => {
  const stateStore = { ...createInMemoryPbosAdapter(), driverName: 'firestore_admin' as const };
  await assert.rejects(executeMigrationRun({ sourceApp: 'pos', mode: 'live', stateStore }),
    (err: any) => err.code === 'MIGRATION_APPROVAL_REQUIRED');
});

test('SOP provenance uses the original connected repository', () => {
  assert.equal(PBOS_SOURCE_FIREBASE_TARGETS.sop.sourceRepository, 'baanusiv-ui/paanagam-sop');
});
