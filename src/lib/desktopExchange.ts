import { addDays, istDateKey, isValidDateKey, posSourceState } from './executiveDashboard.ts';
import { loadExchangeSales, MAX_EXCHANGE_DAYS } from './executivePosExchange.ts';

export function calendarDays(key:string, now:number) {
  const today=istDateKey(now);
  const start=key.length===4?key+'-01-01':key+'-01';
  if(!isValidDateKey(start)||start>today) throw Error('Invalid period');
  const days:string[]=[];
  for(let day=start;day<=today&&day.startsWith(key);day=addDays(day,1)) days.push(day);
  return days;
}

type Options=Omit<Parameters<typeof loadExchangeSales>[0],'days'>;
export async function readDesktop(key:string, now:number, options:Options) {
  const days=calendarDays(key,now);
  const products=new Map<string,number>();
  const hours=[0,0,0,0,0];
  let units=0,productDays=0,hourDays=0,bills=0,paise=0,reported=0;
  let latest='';
  const points=days.map(day=>({day,value:null as number|null}));
  for(let i=0;i<days.length;i+=MAX_EXCHANGE_DAYS){
    options.signal?.throwIfAborted();
    const part=await loadExchangeSales({...options,days:days.slice(i,i+MAX_EXCHANGE_DAYS)});
    options.signal?.throwIfAborted();
    if(part.disabled) return null;
    if(part.failedDays.length) throw Error('Incomplete exchange read');
    for(const row of part.rows){
      const stamp=posSourceState([row],false,now).lastSyncAt;
      if(!stamp) continue;
      if(stamp>latest) latest=stamp;
      reported++;
      const amount=Math.round(row.netSales*100);
      paise+=amount;
      bills+=row.orderCount;
      points[days.indexOf(row.periodDate)].value=row.netSales;
      const hourly=Object.entries(row.hourlyOrders??{});
      if(hourly.length && hourly.reduce((n,[,v])=>n+v,0)===row.orderCount){
        hourDays++;
        for(const [h,v] of hourly) hours[+h<5||+h>=20?4:+h<9?0:+h<13?1:+h<16?2:3]+=v;
      }
      const demand=part.productDemandByDay?.find(d=>d.day===row.periodDate);
      if(demand){
        productDays++;
        for(const {productId,grossUnitsSold} of demand.rows){
          units+=grossUnitsSold;
          products.set(productId,(products.get(productId)??0)+grossUnitsSold);
        }
      }
    }
  }
  if(![paise,bills,units].every(Number.isSafeInteger)) throw Error('Invalid totals');
  const complete=reported===days.length;
  const trend=key.length===7?points:days.filter(d=>d.endsWith('-01')).map(day=>{
    const month=points.filter(p=>p.day.slice(0,7)===day.slice(0,7));
    return {day:day.slice(0,7),value:month.every(p=>p.value!==null)?month.reduce((n,p)=>n+Math.round(p.value!*100),0)/100:null};
  });
  return {start:days[0],end:days.at(-1)!,latest,reported,total:days.length,trend,
    sales:complete?paise/100:null,bills:complete?bills:null,average:complete&&bills?paise/100/bills:null,
    hourDays,productDays,hours:hourDays===days.length?hours:null,
    units:productDays===days.length?units:null,
    products:productDays===days.length?[...products].sort((a,b)=>b[1]-a[1]):null};
}
