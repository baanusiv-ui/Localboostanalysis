import {createHash} from 'node:crypto';
import {candidateReplyReview,type CandidateReplyReview} from '../lib/whatsapp-approval-draft.ts';
import {canonicalMetaContact} from '../lib/wacrm-contact-identity.ts';
import {extractPbosWhatsappEvents,type PbosWhatsappBinding} from './pbos-whatsapp-inbox.ts';

type LedgerRow={event_id:string;received_at:string|Date;body:unknown};
type InboxMessage={eventId:string;receivedAt:string;type:string;preview:string;review:CandidateReplyReview;evidenceDigest:string};
export function reviewDecision(review:CandidateReplyReview){
 return review.state==='draft_only'?'draft_reviewed':review.state==='consent_review'?'opt_out_reviewed':'human_reviewed';
}
export function reviewDigest(eventId:string,receivedAt:string,type:string,preview:string,review:CandidateReplyReview){
 // Versioned digest binds the review to displayed evidence; no phone or
 // message text is copied to the immutable audit relation.
 return createHash('sha256').update(JSON.stringify(['PBOS_INBOX_REVIEW_V1',eventId,receivedAt,type,preview,review])).digest('hex');
}
type Conversation={key:string;contact:string;lastReceivedAt:string;sampleMessages:number;messages:InboxMessage[];marketingConsent:'not_verified'};
const cap=100;
export const PBOS_INBOX_SAMPLE_LIMIT=cap;
const safeText=(value:unknown)=>typeof value==='string'?value.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g,'').slice(0,500):'';
// Candidate-only preview: do not import legacy WhatsApp transport or its Firebase
// dependency graph. Use only the already bound, signed, single inbound event.
function inboundPreview(raw:any):{type:string;preview:string}{
 const type=typeof raw?.type==='string'?raw.type.toLowerCase():'unknown';
 const read=(value:unknown)=>safeText(value).trim();
 if(type==='text')return {type,preview:read(raw.text?.body)};
 if(type==='button')return {type:'interactive',preview:read(raw.button?.text)};
 if(type==='interactive')return {type,preview:read(raw.interactive?.button_reply?.title??raw.interactive?.list_reply?.title)};
 if(['image','video','audio','document','location','sticker','reaction'].includes(type))
  return {type,preview:type==='image'||type==='video'?read(raw[type]?.caption)||'Attachment received':'Attachment or event received'};
 return {type:'unknown',preview:'Unsupported inbound message'};
}
export function projectCandidateInbox(binding:PbosWhatsappBinding,rows:LedgerRow[]){
 if(!Array.isArray(rows)||rows.length>cap)throw Error('Inbox sample bounds');
 const seen=new Set<string>(),conversations=new Map<string,Conversation>();
 let statusEvents=0,excluded=0;
 for(const row of rows){
  try{
   const event=row.body as any;
   if(!row.event_id||seen.has(row.event_id)||row.event_id!==event?.id||!/^([a-f0-9]{64})$/.test(row.event_id))throw Error();
   seen.add(row.event_id);
   if(event.binding?.organisationId!==binding.organisationId||event.binding?.restaurantId!==binding.restaurantId||
    event.binding?.phoneNumberId!==binding.phoneNumberId||event.binding?.wabaId!==binding.wabaId)throw Error();
   const checked=extractPbosWhatsappEvents(binding,event.payload);
   if(checked.length!==1||checked[0].id!==event.id||checked[0].kind!==event.kind||checked[0].providerMessageId!==event.providerMessageId||checked[0].status!==event.status)throw Error();
   const receivedAt=new Date(row.received_at).toISOString();
   if(event.providerMessageId.startsWith('wamid.probe_')||event.providerMessageId.startsWith('wamid.sim_')){excluded++;continue;}
   if(event.kind==='status'){statusEvents++;continue;} // do not claim ownership of POS receipt status
   const value=checked[0].payload.entry[0].changes[0].value;
   const raw=value.messages[0];
   if(value.messages.length!==1||raw.id!==event.providerMessageId)throw Error();
   const phone=canonicalMetaContact(raw.from);
   if(!phone||value.contacts.some((c:any)=>canonicalMetaContact(raw.from,c.wa_id)!==phone))throw Error();
   const key=createHash('sha256').update(JSON.stringify([binding.organisationId,binding.restaurantId,binding.wabaId,binding.phoneNumberId,phone])).digest('hex');
   const preview=inboundPreview(raw);
   const fullText=preview.type==='text'&&typeof raw.text?.body==='string'?raw.text.body:'';
   // A truncated preview is not sufficient for an ordinary reply draft. Still
   // detect possible opt-outs in the complete signed message and require human review.
   const proposed=candidateReplyReview(fullText||preview.preview,preview.type);
   const review:CandidateReplyReview=fullText.length>500&&proposed.state==='draft_only'
    ?{state:'human_review',intent:proposed.intent,requiresHuman:true}:proposed;
   const m={eventId:row.event_id,receivedAt,...preview,review,evidenceDigest:reviewDigest(row.event_id,receivedAt,preview.type,preview.preview,review)};
   const c=conversations.get(key)??{key,contact:'Contact ••••'+phone.slice(-4),lastReceivedAt:receivedAt,sampleMessages:0,messages:[],marketingConsent:'not_verified' as const};
   c.sampleMessages++;c.messages.push(m);if(receivedAt>c.lastReceivedAt)c.lastReceivedAt=receivedAt;
   conversations.set(key,c);
  }catch{excluded++;}
 }
 const items=[...conversations.values()].sort((a,b)=>b.lastReceivedAt.localeCompare(a.lastReceivedAt));
 for(const c of items)c.messages.sort((a,b)=>b.receivedAt.localeCompare(a.receivedAt));
 return {source:'PBOS_SIGNED_INBOX_LEDGER',sampledEvents:rows.length,statusEvents,excluded,
  conversations:items,sendEnabled:false,consentVerified:false,scope:'latest_event_sample'};
}
