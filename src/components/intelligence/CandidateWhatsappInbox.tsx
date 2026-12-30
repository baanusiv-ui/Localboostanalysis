import {ownerAssurance} from '../../security/owner-session.mjs';
import {useEffect,useState,useRef} from 'react';
import type {CandidateAccess} from '../executive/SupabaseExecutiveDashboard';
import type {CandidateReplyReview} from '../../lib/whatsapp-approval-draft';
import {buttonSecondaryClass,cardClass} from '../ui/primitives';

type Message={replyState?:'available'|'blocked'|'accepted'|'pending'|'unknown'|'rejected';eventId:string;receivedAt:string;type:string;preview:string;review:CandidateReplyReview;evidenceDigest:string;audit?:{state:'recorded';recordedAt:string}|{state:'evidence_changed'}};
type Conversation={key:string;contact:string;lastReceivedAt:string;sampleMessages:number;messages:Message[];marketingConsent:'not_verified'};
type Sample={source:'PBOS_SIGNED_INBOX_LEDGER';scope:'latest_event_sample';sampledEvents:number;statusEvents:number;excluded:number;conversations:Conversation[];sendEnabled:false;consentVerified:false;reviewEnabled?:boolean};
const count=(v:unknown)=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0&&v<=100;
const validDate=(value:unknown)=>typeof value==='string'&&Number.isFinite(Date.parse(value));
const validReview=(v:unknown)=>{
 if(!v||typeof v!=='object')return false;
 const r=v as CandidateReplyReview;
 return r.requiresHuman===true&&typeof r.intent==='string'&&r.intent.length<=50&&
  (r.state==='consent_review'||r.state==='human_review'||(r.state==='draft_only'&&typeof r.replyTamil==='string'&&r.replyTamil.length<=500&&typeof r.replyEnglish==='string'&&r.replyEnglish.length<=500));
};
export function validInboxSample(v:unknown):v is Sample{
 if(!v||typeof v!=='object')return false;
 const x=v as Sample;
 return x.source==='PBOS_SIGNED_INBOX_LEDGER'&&x.scope==='latest_event_sample'&&x.sendEnabled===false&&x.consentVerified===false&&(x.reviewEnabled===undefined||typeof x.reviewEnabled==='boolean')&&
  count(x.sampledEvents)&&count(x.statusEvents)&&count(x.excluded)&&Array.isArray(x.conversations)&&x.conversations.length<=100&&
  x.conversations.every(c=>typeof c.key==='string'&&/^[a-f0-9]{64}$/.test(c.key)&&typeof c.contact==='string'&&/^Contact ••••\d{4}$/.test(c.contact)&&
   validDate(c.lastReceivedAt)&&count(c.sampleMessages)&&c.marketingConsent==='not_verified'&&Array.isArray(c.messages)&&c.messages.length===c.sampleMessages&&
   c.messages.every(m=>typeof m.eventId==='string'&&/^[a-f0-9]{64}$/.test(m.eventId)&&validDate(m.receivedAt)&&typeof m.type==='string'&&typeof m.preview==='string'&&m.preview.length<=500&&validReview(m.review)&&(m.replyState===undefined||['available','blocked','accepted','pending','unknown','rejected'].includes(m.replyState))&&typeof m.evidenceDigest==='string'&&/^[a-f0-9]{64}$/.test(m.evidenceDigest)&&
    (m.audit===undefined||m.audit.state==='evidence_changed'||(m.audit.state==='recorded'&&validDate(m.audit.recordedAt)))))&&
  x.statusEvents+x.excluded+x.conversations.reduce((n,c)=>n+c.sampleMessages,0)===x.sampledEvents;
}
type InboxProps={token:()=>Promise<string|null>;access:CandidateAccess;scopeKey:string;fetchImpl?:typeof fetch};
export function CandidateWhatsappInbox(props:InboxProps){
 const {access}=props;
 if(!access.ok||access.role!=='OWNER'||!ownerAssurance(access))return null;
 return <ScopedInbox key={props.scopeKey} {...props}/>;
}
function ScopedInbox({token,scopeKey,fetchImpl=fetch}:InboxProps){
 const pending=useRef<AbortController|null>(null);
 useEffect(()=>()=>pending.current?.abort(),[]);
 const [attempt,setAttempt]=useState(0);
 const [result,setResult]=useState<{key:string;state:'disabled'|'binding_unavailable'|'unavailable'|'sample_available';sample?:Sample}>();
 const [search,setSearch]=useState('');
 const [saving,setSaving]=useState<string|null>(null);
 const [saveResult,setSaveResult]=useState('');
 const key=JSON.stringify([scopeKey,attempt]);
 const current=result?.key===key?result:undefined;
 useEffect(()=>{
  if(!attempt)return;
  const controller=new AbortController(),{signal}=controller;
  void(async()=>{
   const t=await token();if(!t||signal.aborted)throw Error();
   const r=await fetchImpl('/api/candidate/whatsapp-inbox',{headers:{Authorization:'Bearer '+t},cache:'no-store',credentials:'omit',signal});
   if(!r.ok)throw Error();const b=await r.json();
   if(b?.ok!==true||b.sendEnabled!==false)throw Error();
   if(b.state==='sample_available'&&validInboxSample(b)){if(!signal.aborted)setResult({key,state:'sample_available',sample:b});}
   else if(['disabled','binding_unavailable'].includes(b.state)){if(!signal.aborted)setResult({key,state:b.state});}
   else throw Error();
  })().catch(()=>{if(!signal.aborted)setResult({key,state:'unavailable'});});
  return()=>controller.abort();
 },[attempt,key,token,fetchImpl]);

 const sample=current?.sample;
 async function recordReview(m:Message){
  if(!sample?.reviewEnabled||m.audit||pending.current)return;
  const controller=new AbortController();
  const {signal}=controller;
  pending.current=controller;
  setSaving(m.eventId);setSaveResult('');
  try{
   const t=await token();if(signal.aborted)return;if(!t)throw Error();
   const decision=m.review.state==='draft_only'?'draft_reviewed':m.review.state==='consent_review'?'opt_out_reviewed':'human_reviewed';
   const r=await fetchImpl('/api/candidate/whatsapp-inbox/review',{signal,method:'POST',headers:{Authorization:'Bearer '+t,'Content-Type':'application/json'},cache:'no-store',credentials:'omit',body:JSON.stringify({eventId:m.eventId,evidenceDigest:m.evidenceDigest,decision})});
   const b=await r.json();
   if(signal.aborted)return;
   if(!r.ok||b?.ok!==true||b.state!=='recorded'||b.sendEnabled!==false||b.consentVerified!==false||!validDate(b.recordedAt))throw Error();
   setSaveResult('Review recorded. No consent change or message sent.');
   setAttempt(n=>n+1);
  }catch{if(!signal.aborted)setSaveResult('Review not confirmed. Refresh the inbox before retrying.');}
  finally{pending.current=null;if(!signal.aborted)setSaving(null);}
 }
 async function sendReply(m:Message,text:string){
  if(pending.current||m.replyState!=='available'||!text.trim())return;
  const controller=new AbortController();
  pending.current=controller;
  const {signal}=controller;
  setSaving(m.eventId);setSaveResult('');
  try{
   const t=await token();
   if(signal.aborted)return;
   if(!t)throw Error();
   const response=await fetchImpl('/api/candidate/whatsapp-inbox/reply',{
    method:'POST',signal,cache:'no-store',credentials:'omit',
    headers:{Authorization:'Bearer '+t,'Content-Type':'application/json'},
    body:JSON.stringify({eventId:m.eventId,evidenceDigest:m.evidenceDigest,text:text.trim()})
   });
   const data=await response.json();
   if(!signal.aborted)setSaveResult(response.ok&&data.ok&&data.state==='accepted'?'Meta accepted your reply. Delivery is unconfirmed.':
    data.state==='blocked'?'Reply blocked. Check the review, permission and service window.':
    data.state==='rejected'?'Meta declined the reply.':'Send outcome unknown. Do not resend.');
  }catch{if(!signal.aborted)setSaveResult('Send outcome unknown. Do not resend.');}
  finally{
   pending.current=null;
   if(!signal.aborted){setSaving(null);setAttempt(n=>n+1);}
  }
 }
 const [queue,setQueue]=useState('All');
 const matches=(m:Message,k:string)=>k==='All'||(k==='Eligible'
  ?sample?.reviewEnabled&&m.audit?.state==='recorded'&&m.replyState==='available'&&m.review.state!=='consent_review'
  :!m.audit&&(k==='Opt-outs'?m.review.state==='consent_review':k==='Owner review'?m.review.state==='human_review':m.review.state==='draft_only'));
 const q=search.trim().toLowerCase();
 const items=sample?.conversations.filter(c=>c.messages.some(m=>matches(m,queue)&&(!q||c.contact.toLowerCase().includes(q)||m.preview.toLowerCase().includes(q))))??[];
 return <section aria-label="PBOS WhatsApp inbox evidence" className={cardClass+' p-4 space-y-3'}>
  <header className="rounded-xl bg-emerald-950 text-white p-4">
   <p className="text-xs uppercase tracking-widest text-orange-200">Paanagam Café · Owner</p>
   <h3 className="text-xl font-semibold">Customer WhatsApp inbox</h3>
   <p className="text-sm">Review drafts or write your own reply. You approve every send.</p>
   <a className="inline-block mt-3 underline" href="https://96degree.co.in/admin?conversation=" target="_blank" rel="noopener noreferrer">Website registrations & inbox ↗</a>
  </header>
  <p>Contacts are masked. Recording a review sends nothing. Only eligible customer service replies can be approved here. Marketing is disabled.</p>
  <p className="text-sm">For service replies, the customer can send <strong>PBOS REPLY YES</strong> as a separate WhatsApp message before their enquiry. Permission lasts up to 24 hours. Send STOP to revoke it.</p>
  <button type="button" className={buttonSecondaryClass} disabled={Boolean(saving)||(attempt>0&&!current)} onClick={()=>{setQueue('All');setAttempt(n=>n+1);}}>Check latest inbox</button>
  <p role="status">{!current?(attempt?'Checking inbox…':'Inbox not verified'):current.state==='disabled'?'Inbox review is not enabled':current.state==='binding_unavailable'?'Verified receiver binding needed':current.state==='unavailable'?'Inbox data unavailable':`Sample: ${sample!.sampledEvents} events · ${sample!.conversations.length} inbound conversations · ${sample!.statusEvents} unassigned status events · ${sample!.excluded} excluded`}</p>
  {saveResult&&<p role="status">{saveResult}</p>}
  {sample&&<>
   <div role="group" aria-label="Filter conversations" className="flex flex-wrap gap-2">
    {['All','Owner review','Drafts',...(sample.reviewEnabled?['Eligible']:[]),'Opt-outs'].map(k=>
     <button key={k} type="button" aria-pressed={queue===k} disabled={!!saving}
      className={'rounded-full border px-3 py-2 text-sm '+(queue===k?'bg-emerald-900 text-white':'')}
      onClick={()=>setQueue(k)}>{k} · {sample.conversations.filter(c=>c.messages.some(m=>matches(m,k))).length}</button>)}
   </div>
   <label className="block text-sm">Search sample<input value={search} onChange={e=>setSearch(e.target.value)} className="block rounded border p-2 w-full" placeholder="Last four digits or message text"/></label>
   {!items.length&&<p>No matching inbound conversations in this verified sample.</p>}
   {items.map(c=><details key={c.key} className="rounded border p-3">
    <summary className="cursor-pointer font-medium">{c.contact} · {c.sampleMessages} sample message(s) · Consent not verified</summary>
    <ul className="space-y-2 mt-2">{c.messages.map(m=><li key={m.eventId} className="border-t py-2">
     <p className="text-xs">{new Date(m.receivedAt).toLocaleString('en-IN',{timeZone:'Asia/Kolkata'})} · {m.type}</p><p className="whitespace-pre-wrap break-words">{m.preview||'No text preview'}</p>
     <p className="text-xs font-medium">{m.review.state==='consent_review'?'Possible opt-out — review consent before any communication':m.review.state==='human_review'?'Human review required — '+m.review.intent:'Bilingual reply draft — not approved for sending'}</p>
     {m.review.state==='draft_only'&&<div className="mt-1 text-sm space-y-1"><p lang="ta">{m.review.replyTamil}</p><p lang="en">{m.review.replyEnglish}</p></div>}
     {m.audit?.state==='recorded'?<p className="text-xs">Owner review recorded · {new Date(m.audit.recordedAt).toLocaleString('en-IN',{timeZone:'Asia/Kolkata'})}</p>:m.audit?.state==='evidence_changed'?<p className="text-xs">Previously reviewed evidence changed. Review history preserved; no send allowed.</p>:sample.reviewEnabled&&<button type="button" className={buttonSecondaryClass} disabled={Boolean(saving)} onClick={()=>void recordReview(m)}>{saving===m.eventId?'Recording…':'Record reviewed (no send)'}</button>}
     {m.replyState==='available'&&m.audit?.state==='recorded'&&m.review.state!=='consent_review'&&sample.reviewEnabled&&
      <ReplyForm review={m.review} disabled={Boolean(saving)} contact={c.contact} send={text=>void sendReply(m,text)}/>}
     {m.replyState&&m.replyState!=='available'&&<p role="status">{{
      accepted:'Accepted by Meta · delivery unconfirmed',pending:'Dispatch pending · do not resend',
      rejected:'Rejected by Meta',unknown:'Outcome unknown · do not resend',blocked:'Reply unavailable'
     }[m.replyState]}</p>}
    </li>)}</ul>
   </details>)}
  </>}
 </section>;
}

function ReplyForm({review,disabled,contact,send}:{review:CandidateReplyReview;disabled:boolean;contact:string;send:(text:string)=>void}){
 const [text,setText]=useState('');
 const [confirm,setConfirm]=useState(false);
 const [busy,setBusy]=useState(false);
 const [note,setNote]=useState('');
 async function suggest(){
  if(review.state!=='draft_only'||text||busy||disabled||confirm)return;
  setBusy(true);setNote('');
  let session:LocalSession|undefined;
  try{
   const model=(window as Window & {LanguageModel?:LocalModel}).LanguageModel;
   if(!model||await model.availability()!=='available')throw Error();
   session=await model.create();
   // Only send a fixed topic to the local model, never conversation content.
   const topic=review.intent==='menu_enquiry'?'a menu question':review.intent==='feedback'?'feedback':'an enquiry';
   const draft=(await session.prompt('Write only a brief friendly English WhatsApp acknowledgement from Paanagam Café for '+topic+'. Thank the guest and say we will check details. No claims, offers, prices, links or order confirmations.')).trim();
   if(!draft||draft.length>500)throw Error();
   setText(draft);setNote('On-device AI draft · Check the wording before sending.');
  }catch{setNote('Local AI unavailable. Use a template or write your own reply.');}
  finally{setBusy(false);session?.destroy();}
 }
 return <div className="mt-3 rounded-lg border p-3 space-y-2">
  {review.state==='draft_only'&&!confirm&&<>
   <div className="flex gap-2 flex-wrap">
    <button className={buttonSecondaryClass} type="button" disabled={disabled||busy||!!text} onClick={()=>void suggest()}>{busy?'Drafting…':'Draft with AI'}</button>
    <button className={buttonSecondaryClass} type="button" disabled={disabled||busy||!!text} onClick={()=>{setText(review.replyTamil);setNote('');}}>Use Tamil</button>
    <button className={buttonSecondaryClass} type="button" disabled={disabled||busy||!!text} onClick={()=>{setText(review.replyEnglish);setNote('');}}>Use English</button>
   </div>
   {note&&<p role="status">{note}</p>}
  </>}
  <label>Service reply to {contact}
   <textarea className="block w-full rounded border p-2" maxLength={1000} rows={3} value={text}
    disabled={disabled||confirm||busy} onChange={e=>setText(e.target.value)}/>
  </label>
  {confirm?<><p>Send this reply once to {contact}?</p>
   <button type="button" disabled={disabled} className={buttonSecondaryClass} onClick={()=>setConfirm(false)}>Edit</button>
   <button type="button" disabled={disabled} className={buttonSecondaryClass} onClick={()=>send(text)}>Approve and send</button></>:
   <button type="button" disabled={disabled||!text.trim()} className={buttonSecondaryClass} onClick={()=>setConfirm(true)}>Review reply</button>}
 </div>;
}

type LocalSession={prompt:(prompt:string)=>Promise<string>;destroy:()=>void};
type LocalModel={availability:()=>Promise<string>;create:()=>Promise<LocalSession>};
