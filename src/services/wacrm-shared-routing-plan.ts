// Source-only contract for a future single verified shared ingress.
// It neither forwards webhooks nor makes any provider calls. The receiver must
// authenticate the original envelope and use the existing durable inbox.
import {extractPbosWhatsappEvents,type PbosWhatsappBinding} from './pbos-whatsapp-inbox.ts';
import {canonicalMetaContact} from '../lib/wacrm-contact-identity.ts';

export type RoutingOwner='pos_receipt'|'pbos_customer'|'website_campaign';
type OwnerEvidence={
 owner:RoutingOwner; organisationId:number; restaurantId:number;
 wabaId:string; phoneNumberId:string; messageId:string; recipient:string;
};
// An authoritative lookup must cover all three sender ledgers, including the
// existing campaign processor. Empty != verified absence unless complete.
export type RoutingEvidence={complete:boolean;matches:readonly OwnerEvidence[];campaignInbound:'claimed'|'excluded'|'unknown'};
export type RouteDecision={eventId:string;destination:RoutingOwner|'review';reason:string};
export function planSharedWhatsappRoutes(binding:PbosWhatsappBinding,authenticatedEnvelope:unknown,
 lookup:(eventId:string)=>RoutingEvidence|undefined):RouteDecision[]{
 const events=extractPbosWhatsappEvents(binding,authenticatedEnvelope);
 return events.map(event=>{
  const review=(reason:string):RouteDecision=>({eventId:event.id,destination:'review',reason});
  const route=(destination:RoutingOwner,reason:string):RouteDecision=>({eventId:event.id,destination,reason});
  const value=event.payload.entry[0].changes[0].value;
  const raw=event.kind==='message'?value.messages[0]:value.statuses[0];
  const recipient=canonicalMetaContact(event.kind==='message'?raw.from:raw.recipient_id);
  if(!recipient)return review('INVALID_RECIPIENT');
  const evidence=lookup(event.id);
  if(!evidence?.complete||!Array.isArray(evidence.matches)||!['claimed','excluded'].includes(evidence.campaignInbound))return review('OWNERSHIP_UNVERIFIED');
  // The lookup must be tied to the provider status ID or to a replied-to
  // message ID, never just a contact, campaign prefix or display name.
  const contextId=event.kind==='status'?event.providerMessageId:raw.context?.id;
  if(evidence.matches.some(m=>m.organisationId!==binding.organisationId||m.restaurantId!==binding.restaurantId||
    m.wabaId!==binding.wabaId||m.phoneNumberId!==binding.phoneNumberId||m.messageId!==contextId||
    canonicalMetaContact(m.recipient)!==recipient||!['pos_receipt','pbos_customer','website_campaign'].includes(m.owner)))
    return review('OWNERSHIP_MISMATCH');
  if(evidence.matches.length>1)return review('AMBIGUOUS_OWNERSHIP');
  const match=evidence.matches[0];
  if(event.kind==='status'){
   if(!match)return review('STATUS_UNCORRELATED');
   return route(match.owner,'EXACT_PROVIDER_STATUS_OWNER');
  }
  // No automatic second reply when a legacy campaign owns an inbound event.
  // A receipt enquiry belongs in PBOS human review, never POS auto-reply.
  if(evidence.campaignInbound==='claimed'){
   if(match&&match.owner!=='website_campaign')return review('CONFLICTING_CAMPAIGN_OWNERSHIP');
   return route('website_campaign','EXISTING_CAMPAIGN_INBOUND');
  }
  if(match?.owner==='website_campaign')return review('CAMPAIGN_CONTEXT_UNRESOLVED');
  if(contextId&&!match)return review('REPLY_CONTEXT_UNCORRELATED');
  return route('pbos_customer','CUSTOMER_INBOUND_ONLY');
 });
}
