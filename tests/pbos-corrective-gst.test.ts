import { describe, it, expect } from 'vitest';
import { calculatePosTotals, type CartLineInput } from '../src/domain/pos/engines/posEngine';
const line = (id:string, pricePaise:number,taxRatePercent:number):CartLineInput => ({product:{id,name:id,pricePaise,taxRatePercent,taxInclusive:false} as CartLineInput['product'],qty:1,selectedModifiers:[]});
describe('R12 discounted GST reconciliation',()=>{
 it('reconciles mixed-rate item taxes and totals',()=>{
 const r=calculatePosTotals([line('a',101,5),line('b',101,18)],50);
 expect(r.discountPaise).toBe(101);
 expect(r.items.reduce((n,i)=>n+i.taxPaise,0)).toBe(r.taxPaise);
 expect(r.items.reduce((n,i)=>n+i.lineTotalPaise,0)).toBe(r.totalPaise);
 expect(r.totalPaise).toBe(r.subtotalPaise-r.discountPaise+r.taxPaise);
 });
 it('fully discounted invoice has zero tax and total',()=>{
 const r=calculatePosTotals([line('a',101,5),line('b',101,18)],100);
 expect(r.taxPaise).toBe(0);expect(r.totalPaise).toBe(0);
 });
});
