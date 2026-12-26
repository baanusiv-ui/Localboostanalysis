import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import express from 'express';
import { createPbosCandidateExchangeRouter } from '../src/services/pbos-candidate-exchange-router.mjs';
import { sections } from '../src/services/section-names.mjs';
import { posRehearsalFixture as fixture } from './fixtures/pos-rehearsal-snapshot.ts';
import { addDays, istDateKey, EXEC_TARGETS, buildExecutiveSales, posSourceState } from '../src/lib/executiveDashboard.ts';
import { CANDIDATE_PERIODS, exchangeDaysForPeriod, loadExchangeSales, replyToSummary } from '../src/lib/executivePosExchange.ts';
import { CANDIDATE_SECTIONS, candidateSectionFor } from '../src/lib/executiveCandidateNav.ts';

const scope = { organizationId: 'paanagam', outletId: 'branch_valayapatty' };
const t = fixture.sales.totals;
const baseRow = {
  organization_id: 'paanagam', outlet_id: 'branch_valayapatty', revision: 1, contract: 'pos-candidate-snapshot-v1', authoritative: false,
  production_export_allowed: false, currency: 'INR', timezone: 'Asia/Kolkata', bills: t.bills, refund_events: t.refundEvents,
  subtotal_paise: String(t.subtotalPaise), discount_paise: String(t.discountPaise), gross_collected_paise: String(t.grossCollectedPaise),
  refund_paise: String(t.refundPaise), net_collections_paise: String(t.netCollectionsPaise), net_tax_paise: String(t.netTaxPaise),
  net_revenue_paise: String(t.netRevenuePaise), product_demand: fixture.sales.productDemand, raw_inventory: fixture.inventory.rows,
  daily_movements: fixture.inventory.dailyMovements,
  hourly_sales: [{ hour: 5, bills: 1, refundEvents: 0, grossCollectedPaise: 1890, refundPaise: 0, netCollectionsPaise: 1890 }],
};

async function withExchange<T>(opts: { role?: string; aal?: string; foreign?: boolean; missing?: (day: string) => boolean; fail?: (day: string) => boolean; enabled?: boolean },
  run: (fetchImpl: typeof fetch, calls: string[]) => Promise<T>): Promise<T> {
  const oldA = process.env.PAANAGAM_SUPABASE_CANDIDATE, oldB = process.env.POS_PBOS_EXCHANGE_REHEARSAL;
  process.env.PAANAGAM_SUPABASE_CANDIDATE = '1'; process.env.POS_PBOS_EXCHANGE_REHEARSAL = '1';
  const calls: string[] = [];
  const app = express();
  app.use('/api/candidate/pos-exchange', createPbosCandidateExchangeRouter({
    scope, enabled: () => opts.enabled !== false,
    authorize: async (req: typeof scope & { authorization?: string }) => (req.authorization === 'Bearer good'
      ? { ok: true, organizationId: 'paanagam', outletId: opts.foreign ? 'other' : 'branch_valayapatty', role: opts.role ?? 'OWNER', aal: opts.aal ?? 'aal2' }
      : { ok: false, status: 403 }),
    query: async (sql: string, args: unknown[]) => {
      assert.match(sql, /^select /); // read-only
      const start=args[2] as string,end=args[3] as string;calls.push(start);
      assert.match(sql,/distinct on/);assert.deepEqual(args.slice(0,2),['paanagam','branch_valayapatty']);
      const rows=[];
      for(let day=start;day<=end;day=addDays(day,1)){
        if(opts.missing?.(day))continue;
        rows.push({...baseRow,business_day:day,published_at:new Date(),...(opts.fail?.(day)?{net_revenue_paise:'invalid'}:{})});
      }
      return {rows};
    },
  }));
  const server = await new Promise<import('node:http').Server>((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  const address = server.address(); assert.ok(address && typeof address !== 'string');
  const fetchImpl = ((url: string, init?: RequestInit) => fetch('http://127.0.0.1:' + address.port + url, init)) as typeof fetch;
  try { return await run(fetchImpl, calls); } finally {
    await new Promise((r) => server.close(r));
    if (oldA === undefined) delete process.env.PAANAGAM_SUPABASE_CANDIDATE; else process.env.PAANAGAM_SUPABASE_CANDIDATE = oldA;
    if (oldB === undefined) delete process.env.POS_PBOS_EXCHANGE_REHEARSAL; else process.env.POS_PBOS_EXCHANGE_REHEARSAL = oldB;
  }
}
const token = async () => 'good';

test('exchange days: today plus current and previous completed windows, IST, within request budget', () => {
  const now = Date.parse('2026-12-18T20:00:00Z'); // 2026-12-19 01:30 IST
  assert.deepEqual(exchangeDaysForPeriod('today', now), ['2026-12-19']);
  const d7 = exchangeDaysForPeriod('7d', now);
  assert.equal(d7.length, 15); assert.equal(d7[0], '2026-12-05'); assert.equal(d7.at(-1), '2026-12-19');
  assert.equal(exchangeDaysForPeriod('30d', now).length, 61);
  assert.deepEqual(CANDIDATE_PERIODS.map((p) => p.id), ['today', 'yesterday', '7d', '30d']); // 90d would exceed the range budget
  assert.throws(() => exchangeDaysForPeriod('90d', now), RangeError);
});

test('reply mapping: paise to INR, bills to orders, hourly validated, untrusted replies rejected', () => {
  const day = '2026-12-15';
  const good = { ok: true, day, state: 'candidate', authoritative: false, revision: 3, publishedAt: '2026-12-15T08:00:00.000Z',
    snapshot: { totals: { bills: 4, netRevenuePaise: 123450, grossCollectedPaise: 130000 }, hourlySales: [{ hour: 9, bills: 3 }, { hour: 10, bills: 1 }] } };
  const row = replyToSummary(day, good)!;
  assert.equal(row.netSales, 1234.5); assert.equal(row.grossSales, 1300); assert.equal(row.orderCount, 4);
  assert.deepEqual(row.hourlyOrders, { 9: 3, 10: 1 }); assert.equal(row.syncedAt, '2026-12-15T08:00:00.000Z');
  assert.equal(replyToSummary(day, { ...good, authoritative: true as unknown as false }), null);
  assert.equal(replyToSummary(day, { ...good, day: '2026-12-14' }), null);
  assert.equal(replyToSummary(day, { ...good, state: 'missing' }), null);
  assert.equal(replyToSummary(day, { ...good, snapshot: { totals: { bills: 1.5, netRevenuePaise: 1 } } }), null);
  assert.equal(replyToSummary(day, { ...good, revision: 0 }), null);
  assert.equal(replyToSummary('2026-02-30', good), null);
  assert.equal(replyToSummary(day, { ...good, snapshot: { ...good.snapshot, hourlySales: [{ hour: 9, bills: 1 }, { hour: 9, bills: 1 }] } })!.hourlyOrders, undefined, 'duplicate hours drop hourly data');
  assert.equal(replyToSummary(day, { ...good, snapshot: { ...good.snapshot, hourlySales: null } })!.hourlyOrders, undefined);
  assert.equal(replyToSummary(day, { ...good, publishedAt: null })!.syncedAt, '', 'no publication time stays unverified');
});

test('end to end through the real exchange router: rows, missing days and failures stay distinct, never zero', async () => {
  const now = Date.now(); const today = istDateKey(now);
  const missingDay = addDays(today, -3), failDay = addDays(today, -4);
  await withExchange({ missing: (d) => d === missingDay, fail: (d) => d === failDay }, async (fetchImpl, calls) => {
    const days = exchangeDaysForPeriod('7d', now);
    const r = await loadExchangeSales({ getToken: token, days, fetchImpl });
    assert.deepEqual(r.missingDays, [missingDay]); assert.deepEqual(r.failedDays, [failDay]);
    assert.equal(r.rows.length, days.length - 2); assert.equal(calls.length, 1);
    const sales = buildExecutiveSales(r.rows, '7d', now);
    assert.equal(sales.comparable, false, 'gaps in coverage withhold the comparison');
    assert.equal(sales.current.daysWithData, 5);
    assert.equal(sales.today.netSales, t.netRevenuePaise / 100);
    assert.equal(posSourceState(r.rows, false, now).state, 'verified');
  });
});

test('full coverage gives a comparison; every figure is INR from paise', async () => {
  const now = Date.now();
  await withExchange({}, async (fetchImpl) => {
    const r = await loadExchangeSales({ getToken: token, days: exchangeDaysForPeriod('7d', now), fetchImpl });
    const sales = buildExecutiveSales(r.rows, '7d', now);
    assert.equal(sales.comparable, true);
    assert.equal(sales.current.netSales, (t.netRevenuePaise / 100) * 7);
  });
});

test('authentication, MFA, membership and outlet isolation are enforced server-side; failures never become figures', async () => {
  const days = [istDateKey()];
  for (const o of [{ role: 'MANAGER', aal: 'aal2' }, { role: 'VIEWER' }, { aal: 'aal1' }, { foreign: true }]) {
    await withExchange(o, async (fetchImpl, calls) => {
      const r = await loadExchangeSales({ getToken: token, days, fetchImpl });
      assert.deepEqual(r.rows, []); assert.deepEqual(r.failedDays, days); assert.equal(calls.length, 0, 'query never reached');
    });
  }
  await withExchange({}, async (fetchImpl) => {
    const r = await loadExchangeSales({ getToken: async () => 'bad', days, fetchImpl });
    assert.deepEqual(r.rows, []); assert.deepEqual(r.failedDays, days);
    await assert.rejects(loadExchangeSales({ getToken: async () => null, days, fetchImpl }), /session required/);
  });
  await withExchange({ enabled: false }, async (fetchImpl) => {
    const r = await loadExchangeSales({ getToken: token, days, fetchImpl });
    assert.equal(r.disabled, true); assert.deepEqual(r.rows, []);
  });
});

test('every dashboard drill-down maps to an existing candidate section; unknown targets have no destination', () => {
  const candidate = Object.keys(sections);
  assert.deepEqual([...CANDIDATE_SECTIONS].sort(), [...candidate].sort(), 'section list stays in sync with the candidate');
  for (const [name, target] of Object.entries(EXEC_TARGETS)) {
    const s = candidateSectionFor(target.section, target.subTab);
    assert.ok(s && candidate.includes(s), `${name} -> ${s}`);
  }
  assert.equal(candidateSectionFor('settings', 'billing'), null);
  assert.equal(candidateSectionFor('retired_module'), null);
});

test('Executive Dashboard runtime sources contain no Firebase / legacy API import', () => {
  const files = ['src/components/executive/ExecutiveOverview.tsx', 'src/components/executive/SupabaseExecutiveDashboard.tsx', 'src/lib/executiveDashboard.ts',
    'src/lib/executivePosExchange.ts', 'src/lib/executiveCandidateNav.ts', 'src/lib/dataState.ts', 'src/components/RetainedSections.tsx', 'src/supabase-candidate.tsx'];
  for (const f of files) {
    const imports = [...readFileSync(f, 'utf8').matchAll(/(?:import|from)\s*(?:[^'"]*from\s*)?['"]([^'"]+)['"]/g)].map((m) => m[1]);
    for (const i of imports) assert.doesNotMatch(i, /firebase|firestore|(^|\/)lib\/api(\.ts)?$|(^|\/)App$|\/db\/|server\.ts$/i, `${f} imports ${i}`);
  }
});

test('range client rejects foreign, duplicate and missing reply days without fallback',async()=>{
 const days=['2026-12-14','2026-12-15'];
 const missing=(day:string)=>({ok:true,state:'missing',authoritative:false,snapshot:null,day});
 for(const replies of [[missing(days[0]),missing(days[0])],[missing(days[0]),missing('2026-12-16')],[missing(days[0])]]){
  let calls=0;
  const r=await loadExchangeSales({days,getToken:token,fetchImpl:async()=>{calls++;return new Response(JSON.stringify({ok:true,authoritative:false,start:days[0],end:days[1],replies}));}});
  assert.equal(calls,1);assert.deepEqual(r.rows,[]);assert.deepEqual(r.missingDays,[]);assert.deepEqual(r.failedDays,days);
 }
});

test('30-day compare uses one scoped request for 61 days, and abort discards late replies',async()=>{
 const now=Date.now(),days=exchangeDaysForPeriod('30d',now);
 await withExchange({},async(fetchImpl,calls)=>{
   const load=await loadExchangeSales({getToken:token,days,fetchImpl});
   assert.equal(calls.length,1);assert.equal(load.rows.length,61);assert.equal(buildExecutiveSales(load.rows,'30d',now).comparable,true);
 });
 const controller=new AbortController();
 let called=0;
 const load=await loadExchangeSales({getToken:token,days,signal:controller.signal,fetchImpl:async(_url,init)=>{
  called++;assert.equal(init?.signal,controller.signal);controller.abort();
  return new Response(JSON.stringify({ok:true,authoritative:false,start:days[0],end:days.at(-1),replies:days.map(day=>({ok:true,day,state:'missing',authoritative:false,snapshot:null}))}));
 }});
 assert.equal(called,1);assert.deepEqual(load.rows,[]);assert.deepEqual(load.missingDays,[]);assert.deepEqual(load.failedDays,[]);
});
