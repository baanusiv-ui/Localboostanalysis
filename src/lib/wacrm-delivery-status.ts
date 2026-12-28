// Adapted from wacrm 0.8.0, src/lib/whatsapp/message-status.ts.
// Copyright (c) 2026 Arnas Donauskas; MIT, see third_party/wacrm/LICENSE.
// PBOS keeps inbound "received" separate from outbound provider states.
import type {WhatsappMessageStatus} from './whatsapp.ts';
const ladder: readonly WhatsappMessageStatus[]=['sandbox_queued','sent','delivered','read'];
const failFrom:readonly WhatsappMessageStatus[]=['sandbox_queued','sent'];
const isOutbound=(value:unknown):value is WhatsappMessageStatus=>typeof value==='string'&&(ladder.includes(value as WhatsappMessageStatus)||value==='failed');

export function canAdvanceWhatsappDelivery(current:unknown,incoming:unknown):boolean{
 if(!isOutbound(current)||!isOutbound(incoming)||incoming==='sandbox_queued')return false;
 if(incoming==='failed')return failFrom.includes(current);
 if(current==='failed')return false;
 return ladder.indexOf(incoming)>ladder.indexOf(current);
}

// When two already-stored replicas contain conflicting evidence, successful
// delivery/read is stronger than a stale failure. The live transition remains
// strict: a failed message is never automatically retried or resent.
export function mergeWhatsappDelivery(a:WhatsappMessageStatus,b:WhatsappMessageStatus):WhatsappMessageStatus{
 if(a===b)return a;
 if(!isOutbound(a)||!isOutbound(b))return a;
 if(a==='read'||b==='read')return 'read';
 if(a==='delivered'||b==='delivered')return 'delivered';
 if(a==='failed'||b==='failed')return 'failed';
 return ladder.indexOf(a)>=ladder.indexOf(b)?a:b;
}
