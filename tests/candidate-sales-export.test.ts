import test from 'node:test';
import assert from 'node:assert/strict';
import {candidateSalesCsv} from '../src/lib/candidateSalesExport.ts';
import {buildExecutiveSales,type PosSalesSummary} from '../src/lib/executiveDashboard.ts';
import type {ExchangeLoad} from '../src/lib/executivePosExchange.ts';
const now=Date.parse('2026-12-26T12:00:00Z');
const row=(date:string,net:number,orders:number):PosSalesSummary=>({id:3,restaurantId:0,periodDate:date,periodType:'daily',grossSales:net,netSales:net,orderCount:orders,avgOrderValue:orders?net/orders:0,dedupeKey:date,sourceProvider:'pos_candidate_exchange',syncedAt:'2026-12-26T11:00:00Z'});
test('daily CSV contains only selected dates, recorded zero, explicit missing/failed and provenance',()=>{
 const exchange:ExchangeLoad={rows:[row('2026-12-25',0,0),row('2026-12-24',17,1),row('2026-12-17',9000,50),row('2026-12-26',9999,50)],missingDays:['2026-12-23'],failedDays:['2026-12-22'],disabled:false};
 const sales=buildExecutiveSales(exchange.rows,'7d',now);
 const csv=candidateSalesCsv(sales,exchange,now)!;
 assert.equal(csv.split('\r\n').length,8);
 assert.match(csv,/2026-12-25,0.00,0,reported,3,2026-12-26T11:00:00.000Z/);
 assert.match(csv,/2026-12-24,17.00,1,reported/);
 assert.match(csv,/2026-12-23,,,missing,/);
 assert.match(csv,/2026-12-22,,,failed,/);
 assert.match(csv,/provisional_or_incomplete_or_stale,pos_candidate_exchange,false/);
 assert.doesNotMatch(csv,/9000|9999|2026-12-17,/);
 assert.equal(candidateSalesCsv(buildExecutiveSales([],'7d',now),{...exchange,rows:[]},now),null);
 assert.equal(candidateSalesCsv(sales,{...exchange,disabled:true},now),null);
});
test('CSV uses the same revision as the KPI and missing numeric fields are not zero',()=>{
 const current=row('2026-12-25',22,1);
 const older={...current,id:1,dedupeKey:'earlier-revision',netSales:10,syncedAt:'2026-12-25T23:00:00Z'};
 const exchange={rows:[current,older],missingDays:[],failedDays:[],disabled:false};
 const sales=buildExecutiveSales(exchange.rows,'7d',now);
 assert.match(candidateSalesCsv(sales,exchange,now)!,/2026-12-25,22.00,1,reported,3,/);
 assert.equal(buildExecutiveSales([{...current,netSales:null as unknown as number}],'7d',now).current.daysWithData,0);
});
