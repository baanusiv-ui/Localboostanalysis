import {createHash} from 'node:crypto';
import {canonicalMetaContact} from '../lib/wacrm-contact-identity.ts';
import {extractPbosWhatsappEvents,type PbosWhatsappBinding} from './pbos-whatsapp-inbox.ts';
import {parseMetaWebhookPayload} from '../lib/whatsapp.ts';

type LedgerRow={event_id:string;received_at:string|Date;body:unknown};
type InboxMessage={eventId:string;receivedAt:string;type:string;preview:string};
type Conversation={key:string;contact:string;lastReceivedAt:string;sampleMessages:number;messages:InboxMessage[];marketingConsent:'not_verified'};
const cap=100;
export const PBOS_INBOX_SAMPLE_LIMIT=cap;
const safeText=(value:unknown)=>typeof value==='string'?value.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g,'').slice(0,500):'';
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
   const raw=event.payload.entry[0].changes[0].value.messages[0];
   const parsed=parseMetaWebhookPayload(event.payload).messages;
   if(parsed.length!==1||parsed[0].wamid!==event.providerMessageId)throw Error();
   const phone=canonicalMetaContact(raw.from,parsed[0].waId);
   if(!phone||phone!==parsed[0].customerPhone)throw Error();
   const key=createHash('sha256').update(JSON.stringify([binding.organisationId,binding.restaurantId,binding.wabaId,binding.phoneNumberId,phone])).digest('hex');
   const m={eventId:row.event_id,receivedAt,type:parsed[0].messageType,preview:safeText(parsed[0].body)};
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
