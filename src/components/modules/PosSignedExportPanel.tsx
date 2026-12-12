import {useEffect,useRef,useState} from 'react';
import {apiRequest,ApiRequestError} from '../../lib/api';

type ExportHealth = {
 status: 'unconfigured'|'unavailable'|'endpoints_responding';
 handshakeVerified?: boolean;
 handshakeHttpStatus?: number|null;
 salesHttpStatus?: number|null;
 inventoryHttpStatus?: number|null;
 recordsReconciled?: boolean;
 recordsImported?: boolean;
};

const displayStatus = (code?:number|null, attempted = false) => typeof code==='number' ? 'HTTP '+code : attempted ? 'No HTTP response' : 'Not checked';

export function PosSignedExportPanel({restaurantId}:{restaurantId:number}){
 const [result,setResult]=useState<ExportHealth|null>(null);
 const [busy,setBusy]=useState(false);
 const [failed,setFailed]=useState(false);
 const active=useRef<AbortController|null>(null);
 useEffect(()=>()=>{active.current?.abort();},[]);
 const verify=async()=>{
  if(active.current)return;
  const controller=new AbortController();
  active.current=controller;
  setBusy(true);setFailed(false);setResult(null);
  try{
   const response=await apiRequest<ExportHealth>('/api/v1/restaurants/'+restaurantId+'/pos/export-health',{method:'GET',signal:controller.signal});
   if(!controller.signal.aborted){
    if(response.status==='endpoints_responding')setResult(response);
    else setFailed(true);
   }
  }catch(error){
   if(controller.signal.aborted)return;
   if(error instanceof ApiRequestError&&error.status===503&&['unconfigured','unavailable'].includes(error.data?.status)){
    setResult(error.data as ExportHealth);
   }else setFailed(true);
  }finally{
   if(active.current===controller)active.current=null;
   if(!controller.signal.aborted)setBusy(false);
  }
 };
 return <section aria-labelledby="signed-pos-heading" className="rounded-xl border border-black/10 dark:border-white/10 p-4 space-y-3">
  <div>
   <h3 id="signed-pos-heading" className="font-semibold text-base">Paanagam POS · Signed analytics connection</h3>
   <p className="text-sm opacity-75">Read-only connection diagnostics. Credentials remain on the server. WhatsApp connections are separate.</p>
  </div>
  <button type="button" disabled={busy} onClick={()=>void verify()} className="min-h-[44px] rounded-lg px-4 py-2 bg-[#3478C9] text-white font-medium disabled:opacity-50">{busy?'Checking…':'Verify POS connection'}</button>
  <div role="status" aria-live="polite" className="text-sm space-y-2">
   {failed&&<p>Unable to verify the diagnostic. Check your session or backend availability.</p>}
   {result&&<>
    <p className="font-medium">{result.status==='unconfigured'?'Server configuration required':result.status==='endpoints_responding'?'Endpoints responding — data not reconciled':'Export unavailable'}</p>
    <dl className="grid grid-cols-[1fr_auto] gap-x-3 gap-y-2">
     <dt>Verified POS identity</dt><dd>{result.handshakeVerified===true?'Verified':result.handshakeVerified===false?'Not verified':'Not checked'}</dd>
     <dt>Handshake</dt><dd>{displayStatus(result.handshakeHttpStatus)}</dd>
     <dt>Sales export</dt><dd>{displayStatus(result.salesHttpStatus,result.handshakeVerified===true)}</dd>
     <dt>Inventory export</dt><dd>{displayStatus(result.inventoryHttpStatus,result.handshakeVerified===true)}</dd>
    </dl>
    <p className="opacity-75">No records imported or reconciled by this check.</p>
   </>}
   {!result&&!failed&&!busy&&<p className="opacity-75">Not checked yet.</p>}
  </div>
 </section>;
}
