import test from 'node:test';
import assert from 'node:assert/strict';
import {priceCommercialCreditCheckout,priceCommercialCheckout} from '../src/services/pbos-commercial-pricing.ts';
import type {CommercialCheckout} from '../src/services/pbos-commercial-pricing.ts';
import type {PbosMenuProductCatalogEntry} from '../src/services/pbos-internal-workflows.ts';
const catalog=[{sku:'coffee',name:'Coffee',priceInr:100,availability:'in_stock'}] as PbosMenuProductCatalogEntry[];
const request:CommercialCheckout={lines:[{sku:'coffee',qty:1}],orderType:'TAKEAWAY',discountPercent:0,tenders:[{method:'UPI',amountPaise:4000}]};
test('credit quote reuses canonical pricing and caps cumulative exposure',()=>{
 const q=priceCommercialCreditCheckout(catalog,request,{limitPaise:10000,existingExposurePaise:3500});
 assert.equal(q.totals.totalPaise,10500);
 assert.equal(q.outstandingPaise,6500);
 assert.equal(q.paidPaise,4000);
 assert.throws(()=>priceCommercialCreditCheckout(catalog,request,{limitPaise:10000,existingExposurePaise:3501}));
 assert.throws(()=>priceCommercialCheckout(catalog,request,true));
 assert.throws(()=>priceCommercialCreditCheckout(catalog,{...request,tenders:[{method:'UPI',amountPaise:10501}]},{limitPaise:10000,existingExposurePaise:0}));
});
