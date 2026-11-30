import type { PaymentSplit } from '../types/domain';
export function parseCounterRupees(value:string):number{
 const m=/^(\d+)(?:\.(\d{1,2}))?$/.exec(value.trim());
 if(!m)throw new Error('Enter a non-negative amount with at most two decimal places.');
 const n=BigInt(m[1])*100n+BigInt((m[2]||'').padEnd(2,'0'));
 if(n>BigInt(Number.MAX_SAFE_INTEGER))throw new Error('Amount too large.');
 return Number(n);
}
export function counterCashPayment(total:number,digital:number,received:number){
 if(![total,digital,received].every(n=>Number.isSafeInteger(n)&&n>=0)||digital>total)throw new Error('Invalid payment amount.');
 const applied=total-digital;
 if(received<applied||(!applied&&received))throw new Error('Cash received must cover the cash portion; digital payments cannot generate change.');
 const splits:PaymentSplit[]=[];
 if(applied)splits.push({method:'CASH',amountPaise:applied});
 if(digital)splits.push({method:'UPI',amountPaise:digital});
 return {splits,changePaise:received-applied};
}
