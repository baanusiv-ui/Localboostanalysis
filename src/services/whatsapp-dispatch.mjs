import {assessPbosSendClaim,reviewedActionDigest} from './wacrm-send-eligibility.ts';
import {randomUUID,createHash} from 'node:crypto';
import {canonicalMetaContact} from '../lib/wacrm-contact-identity.ts';
import {projectCandidateInbox} from './candidate-whatsapp-inbox-read.ts';

export function repliesConfigured(env){
 const token=env.PBOS_WHATSAPP_ACCESS_TOKEN;
 return env.PBOS_WHATSAPP_REPLY_ENABLED==='1' && env.PBOS_WHATSAPP_SOURCE==='shared'
  && typeof token==='string' && /^\S{32,4096}$/.test(token)
  && ![env.WHATSAPP_META_APP_SECRET,env.PBOS_WHATSAPP_RELAY_KEY_HEX,env.WHATSAPP_WEBHOOK_VERIFY_TOKEN].includes(token);
}

function target(row,message){
 if(row?.body?.ownership!=='pbos_customer_v1'||message?.type!=='text'||message.review.state==='consent_review')return;
 const raw=row.body.payload.entry[0].changes[0].value.messages[0];
 const age=Date.now()-Number(raw.timestamp)*1000;
 if(!/^\d{10}$/.test(raw.timestamp)||age<0||age>=86400000-30000||!message.preview||
    raw.text?.body?.trim()!==message.preview||raw.context||raw.referral)return;
 const to=canonicalMetaContact(raw.from);
 if(to)return {to,id:raw.id,expiresAt:Number(raw.timestamp)*1000+86400000-30000};
}

// The CRM adapter must supply the complete verified preference set for this
// bound event, including revocations. Missing adapters never imply consent.
async function preferenceSets(runtime,tenant,ids){
 const {rows}=await runtime.query(`select event_id,preferences from pbos.whatsapp_reply_preferences
  where organization_id=$1 and outlet_id=$2 and event_id=any($3::text[]) and complete is true`,[...tenant,ids]);
 return id=>{
  const matches=rows.filter(r=>r.event_id===id);
  return matches.length===1&&Array.isArray(matches[0].preferences)?matches[0].preferences:[];
 };
}
function eligible(row,message,actor,preferences,digest){
 const recipient=target(row,message);
 const preference=preferences.find(p=>p?.purpose==='customer_reply');
 if(!recipient||!preference||preferences.some(p=>!p))return false;
 const action={...row.body.binding,recipient:recipient.to,sourceEventId:message.eventId,
  purpose:'customer_reply',contentDigest:digest,actionId:randomUUID(),templateId:null,expiresAt:recipient.expiresAt};
 const approval={actor,digest:reviewedActionDigest(action,preference),expiresAt:action.expiresAt};
 return assessPbosSendClaim(action,preferences,approval,{
  releaseEnabled:true,bindingVerified:true,sharedRoutingVerified:true,consentSetComplete:true
 },Date.now()).state==='eligible_for_durable_claim_review';
}

export async function annotateReplies(runtime,tenant,rows,messages,actor){
 const audit=await runtime.query(`select event_id,state from pbos.whatsapp_dispatch
  where organization_id=$1 and outlet_id=$2 and event_id=any($3::text[])`,[...tenant,messages.map(m=>m.eventId)]);
 const preferences=await preferenceSets(runtime,tenant,messages.map(m=>m.eventId));
 const seen=new Set();
 for(const m of messages){
  const row=rows.find(r=>r.event_id===m.eventId);
  const phone=row.body.payload.entry[0].changes[0].value.messages[0].from;
  const previous=audit.rows.find(r=>r.event_id===m.eventId);
  m.replyState=previous?.state??(!seen.has(phone)&&m.audit?.state==='recorded'&&m.reviewActor===actor&&eligible(row,m,actor,preferences(m.eventId),m.evidenceDigest)?'available':'blocked');
  seen.add(phone);
 }
}

export async function dispatch(runtime,config,binding,actor,input,token,transport){
 const args=[...config.tenant,input.eventId];
 const source=await runtime.query(`select event_id,received_at,body from pbos.whatsapp_inbox
  where organization_id=$1 and outlet_id=$2 and event_id=$3`,args);
 const message=projectCandidateInbox(binding,source.rows).conversations[0]?.messages[0];
 if(!message||message.eventId!==input.eventId||message.evidenceDigest!==input.evidenceDigest)return 'blocked';
 const recipient=target(source.rows[0],message);
 if(!recipient)return 'blocked';
 const digest=createHash('sha256').update(input.text).digest('hex');
 const preferences=(await preferenceSets(runtime,config.tenant,[input.eventId]))(input.eventId);
 if(!eligible(source.rows[0],message,actor,preferences,digest))return 'blocked';
 // Commit the claim before contacting Meta. Never retry an ambiguous request.
 const claim=await runtime.query(`insert into pbos.whatsapp_dispatch(organization_id,outlet_id,event_id,actor,reply_digest)
 select r.organization_id,r.outlet_id,r.event_id,r.actor,$6 from pbos.whatsapp_inbox_review r
 join pbos.whatsapp_inbox i using(organization_id,outlet_id,event_id)
 where r.organization_id=$1 and r.outlet_id=$2 and r.event_id=$3 and r.actor=$4::uuid and r.evidence_digest=$5
 and r.decision in ('human_reviewed','draft_reviewed')
 and exists (select 1 from pbos.whatsapp_reply_preferences p where p.organization_id=$1 and p.outlet_id=$2
 and p.event_id=$3 and p.complete is true and p.preferences=$8::jsonb)
 and not exists (select 1 from pbos.whatsapp_inbox n where n.organization_id=$1 and n.outlet_id=$2
 and n.body->'binding'=i.body->'binding' and n.body#>>'{payload,entry,0,changes,0,value,messages,0,from}'=$7
 and n.event_id<>i.event_id and n.received_at>=i.received_at)
 on conflict do nothing returning event_id`,[...args,actor,input.evidenceDigest,digest,recipient.to,JSON.stringify(preferences)]);
 if(claim.rows.length!==1)return 'blocked';
 let state='unknown',provider=null;
 try{
  const response=await transport('https://graph.facebook.com/v27.0/'+binding.phoneNumberId+'/messages',{
   method:'POST',redirect:'error',signal:AbortSignal.timeout(10000),
   headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
   body:JSON.stringify({messaging_product:'whatsapp',to:recipient.to,context:{message_id:recipient.id},
    type:'text',text:{preview_url:false,body:input.text}})
  });
  if(response.ok){
   const id=(await response.json())?.messages?.[0]?.id;
   if(typeof id==='string'&&/^wamid\.\S{1,500}$/.test(id)){state='accepted';provider=id;}
  }else if(response.status>=400&&response.status<500)state='rejected';
 }catch{ /* Leave ambiguous results locked for manual reconciliation. */ }
 const saved=await runtime.query(`update pbos.whatsapp_dispatch set state=$4,provider_id=$5,finished_at=clock_timestamp()
  where organization_id=$1 and outlet_id=$2 and event_id=$3 and state='pending' returning event_id`,[...args,state,provider]);
 return saved.rows.length===1?state:'unknown';
}
