import React, {useCallback,useEffect,useState} from 'react';
import {apiRequest} from '../../lib/api';
import {Globe,RefreshCw,ExternalLink} from 'lucide-react';

type Overview={state:string;checkedAt?:string;analytics?:Record<string,number|null>;menu?:{status:string;count:number|null;syncedAt:string};offerCount?:number|null;integrations?:Array<{key:string;label:string;status:string;lastSyncedAt:string}>};
const metrics=[['pageViews','Page views'],['menuViews','Menu views'],['whatsappClicks','WhatsApp clicks'],['directionClicks','Direction clicks'],['chatbotQueries','Chatbot queries']] as const;
export function WebsiteAdminOverviewModule({owner}:{owner:boolean}){
  const [data,setData]=useState<Overview|null>(null),[loading,setLoading]=useState(false),[failed,setFailed]=useState(false);
  const refresh=useCallback(async()=>{
    if(!owner)return;
    setLoading(true);setFailed(false);setData(null);
    try{setData(await apiRequest<Overview>('/api/v1/pbos/website/admin-overview'));}
    catch{setFailed(true);}
    finally{setLoading(false);}
  },[owner]);
  useEffect(()=>{void refresh();},[refresh]);
  const connected=owner&&data?.state==='connected';
  const format=(value:number|null|undefined)=>value==null?'Unavailable':value.toLocaleString('en-IN');
  return <section className="space-y-4 text-[#3E2723] dark:text-[#FFF8E7]">
    <div className="rounded-xl border border-[#E8DEC8] dark:border-[#3E2B21] bg-white dark:bg-[#221712] p-4 space-y-3">
      <div className="flex flex-wrap justify-between items-center gap-2">
        <h2 className="font-semibold text-lg flex gap-2 items-center"><Globe className="h-5 w-5"/> Website Administration</h2>
        {owner&&<button type="button" disabled={loading} onClick={()=>void refresh()} className="rounded-lg border px-3 py-2 flex items-center gap-2 text-sm"><RefreshCw className={'h-4 w-4 '+(loading?'animate-spin':'')}/>Refresh</button>}
      </div>
      <p className="text-sm">Official Paanagam website · Tamil, English and Hindi</p>
      <div className="flex flex-wrap gap-2">
        <a href="https://96degree.co.in" target="_blank" rel="noopener noreferrer" className="border rounded-lg px-3 py-2 text-sm inline-flex gap-1 items-center">Open website <ExternalLink className="w-4 h-4"/></a>
        {owner&&<a href="https://admin.96degree.co.in/admin" target="_blank" rel="noopener noreferrer" className="bg-[#3E2723] dark:bg-[#D97706] text-white rounded-lg px-3 py-2 text-sm inline-flex gap-1 items-center">Open website editing controls <ExternalLink className="w-4 h-4"/></a>}
      </div>
      {!owner?<p className="text-sm">Website administration requires the verified owner.</p>:<p role="status" className="text-sm">{loading?'Checking website connection…':failed?'Website admin access unavailable.':connected?'Verified website overview received.':data?.state==='configuration_required'?'Server bridge configuration required.':'Website admin connection unavailable. Check the owner mapping and website deployment.'}</p>}
    </div>
    {connected&&<>
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-2">
        {metrics.map(([key,label])=><div key={key} className="rounded-lg border p-3 bg-white dark:bg-[#221712]"><p className="text-xs opacity-80">{label}</p><strong className="text-lg">{format(data?.analytics?.[key])}</strong></div>)}
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        <div className="rounded-lg border p-3"><p className="text-sm">Public menu · {data?.menu?.status||'Unknown'}</p><strong>{format(data?.menu?.count)}</strong><p className="text-xs">Last sync: {data?.menu?.syncedAt||'Unavailable'}</p></div>
        <div className="rounded-lg border p-3"><p className="text-sm">Website offers</p><strong>{format(data?.offerCount)}</strong></div>
      </div>
      <div className="rounded-lg border p-3 space-y-2"><h3 className="font-semibold">Website connection reports</h3><p className="text-xs">Provider states reported by the website; a configured provider is not necessarily live-verified.</p>
        {data?.integrations?.map((x,i)=><div key={x.key+':'+i} className="flex flex-wrap justify-between gap-2 border-t pt-2 text-sm"><span>{x.label}</span><span>{x.status||'Unknown'}</span></div>)}
      </div>
      <p className="text-xs">Overview received: {data?.checkedAt||'Unavailable'}. This view is read-only. Use the original website admin to edit campaigns, offers, content, chatbot or provider configuration until those workflows are securely migrated.</p>
    </>}
  </section>;
}
