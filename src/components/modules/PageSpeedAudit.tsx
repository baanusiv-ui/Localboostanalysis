import {useState,useRef,useEffect} from 'react';
import {buildPerformancePrompt} from '../../config/performancePatchPrompt';
import {parsePageSpeed,publicAuditUrl,type PageSpeedMeasurement} from '../../config/pageSpeedEvidence';
export default function PageSpeedAudit(){
 const [url,setUrl]=useState('');
 const [result,setResult]=useState<PageSpeedMeasurement[]>([]);
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState('');
 const prompt=buildPerformancePrompt(result);
 const [copyStatus,setCopyStatus]=useState('');
 const controller=useRef<AbortController|null>(null);
 useEffect(()=>()=>controller.current?.abort(),[]);
 async function run(){
  if(busy)return;
  setResult([]);setError('');
  let target:string;
  try{target=publicAuditUrl(url);}catch{setError('Enter a public HTTPS website URL without credentials, query or fragment.');return;}
  const c=new AbortController();controller.current=c;setBusy(true);
  const timer=setTimeout(()=>c.abort(),90000);
  try{
   const values:PageSpeedMeasurement[]=[];
   for(const strategy of ['mobile','desktop'] as const){
    const qs=new URLSearchParams({url:target,strategy,category:'performance'});
    const response=await fetch('https://www.googleapis.com/pagespeedonline/v5/runPagespeed?'+qs,{signal:c.signal,credentials:'omit'});
    if(!response.ok)throw new Error('PageSpeed service unavailable ('+response.status+').');
    values.push(parsePageSpeed(await response.json(),strategy));
    setResult([...values]);
   }
  }catch(e){setError(e instanceof Error?e.message:'Audit unavailable');}
  finally{clearTimeout(timer);setBusy(false);}
 }
 return <section className="rounded-xl border p-4 space-y-2"><h3 className="font-semibold">PageSpeed performance audit</h3><p className="text-sm">Manual public URL audit via Google. The URL is shared with Google; do not enter private or authenticated pages. Quotas may apply.</p><label className="block">Public website URL<input className="block w-full rounded border p-2" value={url} onChange={e=>{setUrl(e.target.value);setResult([]);setError('');}} disabled={busy} type="url"/></label><button className="rounded border p-2" disabled={busy} onClick={()=>void run()}>{busy?'Measuring…':'Run mobile and desktop audit'}</button>{error&&<p role="alert">{error}</p>}{result.map(r=><article key={r.strategy} className="rounded border p-3"><h4>{r.strategy} — Lighthouse lab performance</h4><p>{r.score===null?'Unavailable':r.score+'/100'}</p><p className="text-xs">{r.observedAt} · {r.url}</p><p className="text-sm">Field Core Web Vitals are not evaluated by this score.</p></article>)}{prompt&&<details className="rounded border p-3"><summary>Corrective AI Studio prompt</summary><textarea readOnly className="w-full min-h-48 border rounded p-2" value={prompt}/><button className="rounded border p-2" onClick={async()=>{try{await navigator.clipboard.writeText(prompt);setCopyStatus("Copied");}catch{setCopyStatus("Select and copy the prompt manually.");}}}>Copy prompt</button><p role="status">{copyStatus}</p></details>}</section>;
}
