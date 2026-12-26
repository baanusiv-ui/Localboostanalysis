import {useEffect,useState} from 'react';
import { ResponsiveTableContainer } from './ResponsiveTableContainer';
type HourRow={hour:number;bills:number;refundEvents:number;grossCollectedPaise:number;refundPaise:number;netCollectionsPaise:number};
type Snapshot={hourlySales:HourRow[]|null;forecastReadiness:{ready:false;reason:string;productionRecommendationAllowed:false};totals:{bills:number;refundEvents:number;netRevenuePaise:number;netCollectionsPaise:number;refundPaise:number};productDemand:{productId:string;grossUnitsSold:number}[];inventory:{ingredientId:string;unit:string;eligibleQuantity:number}[];blockers:string[]};
type Reply={ok:boolean;day:string;state:'candidate'|'missing'|'disabled'|'unavailable';authoritative:false;revision?:number;publishedAt?:string|null;snapshot:Snapshot|null};
const today=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const money=(v:number)=>new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR'}).format(v/100);
export function PosExchangeCandidatePanel({getAccessToken,initialDay}:{getAccessToken:()=>Promise<string|null>;initialDay?:string}){
 const [day,setDay]=useState(()=>initialDay??today()),[reload,setReload]=useState(0),[result,setResult]=useState<Reply|null>(null),[message,setMessage]=useState('Loading candidate snapshot…');
 useEffect(()=>{
  let current=true;const abort=new AbortController();setResult(null);setMessage('Loading candidate snapshot…');
  void(async()=>{try{
   const token=await getAccessToken();if(!token){if(current)setMessage('Authorized PBOS session required.');return;}
   const r=await fetch('/api/candidate/pos-exchange/daily?day='+encodeURIComponent(day),{signal:abort.signal,cache:'no-store',credentials:'omit',headers:{Authorization:'Bearer '+token}});
   const v=await r.json() as Reply;if(!current)return;
   if(!r.ok||!v.ok||v.day!==day||v.authoritative!==false){setMessage(v.state==='disabled'?'Candidate exchange is disabled.':'Candidate snapshot unavailable or access denied.');return;}
   if(v.state==='missing'){setMessage('No snapshot published for this date. Missing data is not zero sales.');return;}
   if(v.state!=='candidate'||!v.snapshot){setMessage('Candidate snapshot unavailable.');return;}
   setResult(v);setMessage('');
  }catch{if(current)setMessage('Candidate snapshot unavailable.');}})();
  return()=>{current=false;abort.abort();};
 },[day,reload,getAccessToken]);
 const s=result?.day===day?result.snapshot:null;
 return <section><h2>POS sales intelligence — candidate only</h2><p className="notice">Read-only, non-authoritative reconciliation. Do not use for live financial reporting or demand forecasts.</p>
 <label>Business date (IST)<input type="date" value={day} max={today()} onChange={e=>{setResult(null);setDay(e.target.value);}}/></label><button type="button" onClick={()=>{setResult(null);setReload(x=>x+1);}}>Refresh summary</button>
 {message&&<p role="status">{message}</p>}
 {s&&<><p>Revision {result?.revision} · Candidate snapshot</p>
 <p>{result?.publishedAt?'Published '+new Date(result.publishedAt).toLocaleString('en-IN',{timeZone:'Asia/Kolkata'})+' IST':'Publication time unavailable'}. Publication time does not certify that every source event was received.</p><dl><dt>Posted bills</dt><dd>{s.totals.bills}</dd><dt>Net revenue</dt><dd>{money(s.totals.netRevenuePaise)}</dd><dt>Net collections</dt><dd>{money(s.totals.netCollectionsPaise)}</dd><dt>Refunds</dt><dd>{money(s.totals.refundPaise)} ({s.totals.refundEvents} events)</dd></dl>
 <h3>Hourly sales — recorded events (IST)</h3>
 {s.hourlySales==null?<p>Hourly breakdown unavailable for this revision.</p>:s.hourlySales.length===0?<p>No hourly sale or refund events in this snapshot.</p>:
 <ResponsiveTableContainer ariaLabel="Hourly sales recorded events (IST)">
 <table><thead><tr><th>Hour</th><th>Bills</th><th>Gross</th><th>Refunds</th><th>Net</th></tr></thead><tbody>{s.hourlySales.map(h=><tr key={h.hour}><td>{String(h.hour).padStart(2,'0')}:00</td><td>{h.bills}</td><td>{money(h.grossCollectedPaise)}</td><td>{money(h.refundPaise)}</td><td>{money(h.netCollectionsPaise)}</td></tr>)}</tbody></table>
 </ResponsiveTableContainer>}
 <p>Unlisted hours are not certified zero sales. Candidate events do not prove trading-hour coverage.</p>
 <h3>Demand forecast and chef planning</h3><p>Not ready — verified closed-day trading history and authoritative inventory, recipes, yields and production capacity are required. No production quantities or orders are inferred from candidate records.</p>
 <h3>Product demand — gross units before refunds</h3>{s.productDemand.length===0?<p>No posted product demand in this snapshot.</p>:<ul>{s.productDemand.slice(0,100).map(p=><li key={p.productId}>{p.productId}: {p.grossUnitsSold} units</li>)}</ul>}
 {s.productDemand.length>100&&<p>Showing first 100 product rows.</p>}
 <h3>Eligible raw ingredient balances</h3><p>Current eligible balances, not historical stock or sellable finished products.</p>{s.inventory.length===0?<p>No ingredient rows in this snapshot.</p>:<ul>{s.inventory.slice(0,100).map(i=><li key={i.ingredientId}>{i.ingredientId}: {i.eligibleQuantity} {i.unit}</li>)}</ul>}
 {s.inventory.length>100&&<p>Showing first 100 ingredient rows.</p>}<h3>Production release blockers</h3><ul>{s.blockers.map(k=><li key={k}>{k.replaceAll('_',' ')}</li>)}</ul></>}
 </section>;
}
