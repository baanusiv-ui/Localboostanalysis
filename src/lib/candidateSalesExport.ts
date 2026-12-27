import {deduplicatePosSummaries} from './posSummaryDedup.ts';
import {posSourceState,type ExecutiveSales} from './executiveDashboard';
import type {ExchangeLoad} from './executivePosExchange';
import {parseSyncTimestamp} from './dataState';

/** Exactly the displayed current-period daily records; no credentials, customer data or inventory. */
export function candidateSalesCsv(sales:ExecutiveSales,exchange:ExchangeLoad,now:number):string|null {
 if(exchange.disabled||!sales.current.daysWithData)return null;
 const state=posSourceState(exchange.rows,false,now).state;
 const quality=sales.current.provisional||!sales.current.complete||exchange.failedDays.length||state!=='verified'?'provisional_or_incomplete_or_stale':'complete_candidate_coverage';
 const rows=new Map<string,ExchangeLoad['rows'][number]>();
 const ambiguous=new Set<string>();
 for(const row of deduplicatePosSummaries(exchange.rows.filter(r=>r.periodType==='daily'))){
   if(rows.has(row.periodDate))ambiguous.add(row.periodDate);
   rows.set(row.periodDate,row);
 }
 const failed=new Set(exchange.failedDays),missing=new Set(exchange.missingDays);
 return ['date_ist,candidate_net_revenue_inr,bills,coverage,source_revision,published_at_utc,period,window_start_ist,window_end_ist,quality,source,authoritative',
 ...sales.series.map(d=>{
   const row=d.hasData&&!ambiguous.has(d.date)?rows.get(d.date):undefined;
   const stamp=row?parseSyncTimestamp(row.syncedAt,now):null;
   const coverage=d.hasData?'reported':failed.has(d.date)?'failed':missing.has(d.date)?'missing':'invalid_or_unavailable';
   return [d.date,d.netSales?.toFixed(2)??'',d.orders??'',coverage,row&&Number.isSafeInteger(row.id)?row.id:'',stamp===null?'':new Date(stamp).toISOString(),sales.period,sales.current.startDate,sales.current.endDate,quality,'pos_candidate_exchange','false'].join(',');
 })].join('\r\n');
}
