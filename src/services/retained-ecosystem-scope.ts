/**
 * Active PBOS Intelligence & Growth boundary. The older federation/routing
 * implementation remains for historical compatibility and migration tests only.
 * Operational ordering, billing, receipt dispatch and SOP belong to other apps.
 */
export const RETAINED_CANONICAL_EVENTS = [
  'pos.analysis.updated',
  'customer.feedback.received',
  'customer.consent.updated',
  'reward.issued',
  'reward.redeemed',
] as const;

export const RETAINED_EVENT_ALIASES = {
  'review.received': 'customer.feedback.received',
} as const;

export const RETAINED_ROUTING_EVENTS = [
  ...RETAINED_CANONICAL_EVENTS,
  'review.received',
] as const;

export function isRetainedRoutingEvent(eventType: unknown): boolean {
  return typeof eventType === 'string' &&
    (RETAINED_ROUTING_EVENTS as readonly string[]).includes(eventType);
}

/** Marketing publishing remains in the authorized publishing approval workflow,
 * not the historical immediate gateway. POS analytics are unchanged. */
export function isRetainedFederationEvent(eventType: unknown, source: unknown): boolean {
  if (source === 'paanagam-website') {
    return eventType === 'whatsapp.customer_communication' || eventType === 'endpoint.uri_updated';
  }
  if (source === 'paanagam-ai-pos') return eventType === 'endpoint.uri_updated';
  return source === 'paanagam-campaign' && eventType === 'publishing.approved_request';
}

export function isRetiredOperationalPath(path: string): boolean {
  const p = path.replace(/^\/v1(?=\/)/i, '').replace(/\/+$/, '').toLowerCase();
  return p === '/routing/whatsapp/receipt-status' ||
    /^\/restaurants\/[^/]+\/routing\/(?:pos-reconciliation|whatsapp\/classify-order)$/.test(p) ||
    /^\/restaurants\/[^/]+\/ecosystem\/(?:central\/(?:orders|receipts|website-menu)|recipe-images\/sync|events\/retry-outbox|gateway\/analyze-whatsapp|imports\/[^/]+\/decision|connections\/[^/]+\/(?:import|sync|preview))$/.test(p);
}
