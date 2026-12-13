/**
 * Explicit operator-run cleanup for the retired integration in the named PBOS Firestore DB.
 * Default is read-only. Never prints document contents or credential values.
 * Do not apply before the retired runtime is deployed and writers are stopped.
 */
import { createHash } from 'node:crypto';
import { applicationDefault, initializeApp } from 'firebase-admin/app';
import { FieldValue, getFirestore } from 'firebase-admin/firestore';
import { classifyRetiredGrowthRecord } from './retired-growth-record-plan.mjs';

const PROJECT = 'gen-lang-client-0958063085';
const DATABASE = 'ai-studio-7386f56b-34d5-4005-a1a8-985829db20a7';
const DEDICATED = ['pbosMakeConfig', 'pbosMakeJobs', 'pbosMakeAnalytics'];
const IDEM_PREFIXES = [
  'make_evt_idem_', 'make_daily_manual:', 'make_daily_6am:',
  'make_publish_live:', 'make_publish_dryrun:', 'make_social_ready_', 'make_eu2_test:',
];
const args = process.argv.slice(2);
const apply = args.includes('--apply');
const digestArg = args.find(arg => arg.startsWith('--plan-sha256='))?.split('=')[1];
if (args.some(arg => arg !== '--apply' && !/^--plan-sha256=[a-f0-9]{64}$/.test(arg)) ||
    (apply && (!digestArg || process.env.PBOS_RETIRED_WRITERS_STOPPED !== 'yes'))) {
  throw new Error('Apply requires --plan-sha256=<digest> and PBOS_RETIRED_WRITERS_STOPPED=yes after verified retirement.');
}
if (process.env.FIRESTORE_EMULATOR_HOST) throw new Error('Use the separately approved named PBOS database; emulator override not allowed.');
const app = initializeApp({ credential: applicationDefault(), projectId: PROJECT });
const db = getFirestore(app, DATABASE);
const candidates = [];
const blocked = [];
const counts = {};
const fieldUpdateCounts = {};
const manualReviewCounts = {};
const byAction = { delete: 0, strip_fields: 0 };
async function scan(collection, predicate) {
  counts[collection] = 0;
  const snapshot = await db.collection(collection).get();
  for (const doc of snapshot.docs) {
    if (!predicate(doc)) continue;
    if ((await doc.ref.listCollections()).length) {
      blocked.push(collection);
      continue;
    }
    candidates.push({ ref: doc.ref, path: doc.ref.path, updateTime: doc.updateTime, action: 'delete', fields: [] });
    counts[collection]++;
    byAction.delete++;
  }
}
for (const collection of DEDICATED) await scan(collection, () => true);
await scan('pbosIdempotency', doc => IDEM_PREFIXES.some(prefix => doc.id.startsWith(prefix)));
await scan('pbosGrowthRecommendations', doc => /^rec_[a-z0-9_-]+_make_connect$/.test(doc.id));
const growthCollection = 'pbosGrowthContentQueue';
counts[growthCollection] = 0;
fieldUpdateCounts[growthCollection] = 0;
manualReviewCounts[growthCollection] = 0;
const growthSnapshot = await db.collection(growthCollection).get();
for (const doc of growthSnapshot.docs) {
  const plan = classifyRetiredGrowthRecord(doc.data());
  if (!plan) continue;
  if (plan.action === 'review') {
    manualReviewCounts[growthCollection]++;
    continue;
  }
  if (plan.action === 'delete' && (await doc.ref.listCollections()).length) {
    blocked.push(growthCollection);
    continue;
  }
  candidates.push({ ref: doc.ref, path: doc.ref.path, updateTime: doc.updateTime, ...plan });
  if (plan.action === 'delete') counts[growthCollection]++;
  else fieldUpdateCounts[growthCollection]++;
  byAction[plan.action]++;
}
candidates.sort((a, b) => a.path.localeCompare(b.path));
const digest = createHash('sha256').update(JSON.stringify(candidates.map(item => [
  item.path, item.updateTime.seconds, item.updateTime.nanoseconds, item.action, item.fields,
]))).digest('hex');
console.log(JSON.stringify({ project: PROJECT, database: DATABASE, mode: apply ? 'apply' : 'read-only',
  counts, fieldUpdateCounts, manualReviewCounts, byAction, candidateCount: candidates.length, blockedNestedDocuments: blocked.length, planSha256: digest,
  exclusions: ['Shared marketing outbox/delivery events require per-record provenance review',
    'Unknown growth record types and shared provider credential stores require manual review',
    'Cloud environment variables and external account settings are not changed by this utility'],
}, null, 2));
if (apply) {
  if (blocked.length) throw new Error('Nested documents require a separately reviewed cleanup. No deletes performed.');
  if (digestArg !== digest) throw new Error('Deletion plan changed. No deletes performed.');
  let deleted = 0;
  let updated = 0;
  for (let i = 0; i < candidates.length; i += 200) {
    const batch = db.batch();
    const chunk = candidates.slice(i, i + 200);
    for (const item of chunk) {
      if (item.action === 'delete') batch.delete(item.ref, { lastUpdateTime: item.updateTime });
      else if (item.action === 'strip_fields') batch.update(item.ref, Object.fromEntries(item.fields.map(key => [key, FieldValue.delete()])), { lastUpdateTime: item.updateTime });
      else throw new Error('Unknown cleanup operation.');
    }
    await batch.commit();
    deleted += chunk.filter(item => item.action === 'delete').length;
    updated += chunk.filter(item => item.action === 'strip_fields').length;
    console.log(JSON.stringify({ deletedSoFar: deleted, updatedSoFar: updated }));
  }
  console.log(JSON.stringify({ deleted, updated, note: 'Run read-only again to confirm remaining candidates; shared record review is separate.' }));
}
