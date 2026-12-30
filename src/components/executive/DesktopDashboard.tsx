import {useEffect,useState} from 'react';
import {LineChart,Line,ResponsiveContainer,Tooltip,XAxis,YAxis} from 'recharts';
import {formatInr,formatIstDateTime,istDateKey} from '../../lib/executiveDashboard';
import {readDesktop} from '../../lib/desktopExchange';
import type {SupabaseExecutiveDashboardProps} from './SupabaseExecutiveDashboard';

const colors=['#145ade','#029665','#d68a06','#8243d6','#de4655'];
const panel='min-w-0 rounded-lg border border-slate-200 bg-white p-3';
const months='Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ');
type Data=NonNullable<Awaited<ReturnType<typeof readDesktop>>>;

function Mix({parts}:{parts:[string,number][]}){
  const total=parts.reduce((n,p)=>n+p[1],0);
  if(!total)return <p>No activity reported.</p>;
  let offset=0;
  const stops=parts.map(([,v],i)=>colors[i]+' '+offset+'% '+(offset+=100*v/total)+'%');
  return <div className="flex flex-wrap items-center gap-3 py-3">
    <div aria-hidden className="grid size-28 place-items-center rounded-full" style={{background:'conic-gradient('+stops.join(',')+')'}}>
      <b className="grid size-20 place-items-center rounded-full bg-white">{total.toLocaleString('en-IN')}</b>
    </div>
    <div className="min-w-0 flex-1">{parts.map(([name,n],i)=><div key={i} className="flex justify-between gap-2 py-1">
      <span className="truncate" title={name}><span style={{color:colors[i]}}>● </span>{name}</span>
      <b title={String(n)}>{(100*n/total).toFixed(1)}%</b>
    </div>)}</div>
  </div>;
}

function Figures({data:d}:{data:Data}){
  const products=d.products?.slice(0,5);
  const mix=d.products?.slice(0,4);
  if(mix&&d.products&&d.products.length>4)mix.push(['Other products',d.products.slice(4).reduce((n,p)=>n+p[1],0)]);
  const peak=d.trend.filter(p=>p.value!==null).sort((a,b)=>b.value!-a.value!)[0];
  const metrics=[['Net sales',formatInr(d.sales,2)],['Bills',d.bills?.toLocaleString('en-IN')],['Average bill',formatInr(d.average,2)],['Gross units',d.units?.toLocaleString('en-IN')],['Days reported',d.reported+' / '+d.total]];
  return <>
    <div className="grid grid-cols-5 gap-2">{metrics.map(([name,value],i)=><div key={name} className={panel} style={{borderTop:'4px solid '+colors[i]}}>
      <span className="font-semibold uppercase">{name}</span><strong className="block break-words text-xl">{value??'—'}</strong>
    </div>)}</div>
    <div className="grid grid-cols-12 gap-2">
      <section className={panel+' col-span-6'}><b>Net sales · ₹</b>
        {d.trend.some(p=>p.value!==null)?<ResponsiveContainer width="100%" height={165}><LineChart data={d.trend}>
          <XAxis dataKey="day" tickFormatter={(v:string)=>v.slice(5)} minTickGap={12}/><YAxis width={68}/>
          <Tooltip/><Line dataKey="value" name="Net sales (₹)" stroke={colors[1]} strokeWidth={2} connectNulls={false} isAnimationActive={false}/>
        </LineChart></ResponsiveContainer>:<p>No complete intervals for this chart.</p>}
      </section>
      <section className={panel+' col-span-4'}><b>Product mix · gross units</b>{mix?<Mix parts={mix}/>:<p>Product data incomplete</p>}</section>
      <section className={panel+' col-span-2'}><b>Highest reported sales</b><strong className="my-4 block break-words text-xl text-green-700">{formatInr(peak?.value,2)??'—'}</strong>{peak?.day??'No complete intervals'}</section>
      <section className={panel+' col-span-4'}><b>Best sellers · before refunds</b>
        {products?.length?products.map(([id,n])=><div key={id} className="my-1 grid grid-cols-[1fr_1fr_auto] items-center gap-2">
          <span className="truncate" title={id}>{id}</span><div className="h-3 bg-red-400" style={{width:100*n/Math.max(1,products[0][1])+'%'}}/>{n}
        </div>):<p>{products?'No units reported':'Product data incomplete'}</p>}
      </section>
      <section className={panel+' col-span-4'}><b>Bills by hour · IST</b>
        {d.hours?<Mix parts={d.hours.map((v,i)=>[['5–9 am','9 am–1 pm','1–4 pm','4–8 pm','Other hours'][i],v])}/>:<p>Hourly bills incomplete</p>}
      </section>
      <section className={panel+' col-span-4'}><b>Source coverage</b>
        {['Sales','Products','Hourly bills'].map((name,i)=>{
          const n=[d.reported,d.productDays,d.hourDays][i];
          return <div key={name}>{name} · {n}/{d.total} days<div className="mb-2 h-2 bg-slate-100"><div className="h-full" style={{width:100*n/d.total+'%',background:colors[i]}}/></div></div>;
        })}
        <p>Footfall, QR sign-ups, coupons and targets unavailable.</p>
      </section>
    </div>
    <p>{d.start} – {d.end} IST · Latest publication {formatIstDateTime(d.latest)??'unavailable'} · Incomplete totals show —. Today is provisional.</p>
  </>;
}

type Props=Pick<SupabaseExecutiveDashboardProps,'getAccessToken'|'fetchImpl'|'scopeKey'> & {details:()=>void};
export function DesktopDashboard({getAccessToken,fetchImpl,scopeKey,details}:Props){
  const today=istDateKey(),thisYear=Number(today.slice(0,4));
  const [key,setKey]=useState(today.slice(0,7));
  const [revision,refresh]=useState(0);
  const [result,setResult]=useState<{key:string;revision:number;scopeKey:string;token:Props['getAccessToken'];data:Data|null|'failed'}>();
  const [screenError,setScreenError]=useState(false);
  useEffect(()=>{
    const controller=new AbortController();
    let timer:number|undefined;
    const save=(data:Data|null|'failed')=>{
      if(controller.signal.aborted)return;
      setResult({key,revision,scopeKey,token:getAccessToken,data});
      timer=window.setInterval(()=>{if(document.visibilityState==='visible')refresh(n=>n+1)},300000);
    };
    void readDesktop(key,Date.now(),{getToken:getAccessToken,fetchImpl,signal:controller.signal}).then(save,()=>save('failed'));
    return ()=>{controller.abort();window.clearInterval(timer)};
  },[key,revision,getAccessToken,scopeKey,fetchImpl]);
  const data=result&&result.key===key&&result.token===getAccessToken&&result.scopeKey===scopeKey&&result.revision===revision?result.data:undefined;
  const year=key.slice(0,4);
  return <section aria-label="Executive Dashboard" className="space-y-2 overflow-auto rounded-xl bg-[#edf4fa] p-3 text-sm text-[#112e51]">
    <div className={panel+' flex flex-wrap items-center gap-4'}>
      <strong className="mr-auto text-xl text-blue-700">Paanagam Café · Dashboard</strong>
      <button type="button" disabled={data===undefined} onClick={()=>refresh(n=>n+1)}>Refresh</button>
      <button type="button" onClick={details}>Detailed analysis</button>
      <button type="button" onClick={async e=>{
        try{setScreenError(false);if(document.fullscreenElement)await document.exitFullscreen();else await e.currentTarget.closest('section')!.requestFullscreen()}
        catch{setScreenError(true)}
      }}>Full screen</button>
      {screenError&&<span role="status">Use F11 for full screen.</span>}
    </div>
    <p>Read-only candidate POS snapshots · Not for live financial reporting · Refreshes every five minutes while visible</p>
    <div className="grid grid-cols-[104px_minmax(0,1fr)] gap-2">
      <aside className={panel}>
        <select aria-label="Year" className="w-full bg-white py-2" value={year} onChange={e=>setKey(e.target.value)}>
          {[thisYear,thisYear-1].map(y=><option key={y}>{y}</option>)}
        </select>
        {['All months',...months].map((label,i)=>{
          const value=i?year+'-'+String(i).padStart(2,'0'):year;
          return <button type="button" key={label} disabled={value>today.slice(0,7)} aria-pressed={key===value}
            className={'my-0.5 block w-full rounded py-1 disabled:opacity-40 '+(key===value?'bg-blue-700 text-white':'bg-blue-50 text-blue-900')}
            onClick={()=>setKey(value)}>{label}</button>;
        })}
      </aside>
      <div className="min-w-0 space-y-2">{data&&data!=='failed'?<Figures data={data}/>:<p role="status" className={panel}>
        {data===undefined?'Reading POS snapshots…':data===null?'POS exchange disabled. No figures available.':'POS read failed. Refresh to retry.'}
      </p>}</div>
    </div>
  </section>;
}
