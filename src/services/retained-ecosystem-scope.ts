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

export const RETAINED_FEDERATION_PROJECTS = [
  'paanagam-intelligence', 'paanagam-ai-pos', 'paanagam-website', 'paanagam-campaign',
] as const;

// Publishing channels are not a cross-application WhatsApp dispatch gateway.
export const RETAINED_FEDERATION_GATEWAY_CHANNELS = ['meta_facebook', 'meta_instagram', 'google_business_profile'] as const;

export const RETAINED_FEDERATION_CAPABILITIES = [
  'read_only_analytics_catalogue', 'independent_pbos_whatsapp',
  'approved_publishing_submission', 'customer_intelligence',
] as const;

export const RETAINED_FEDERATION_DATASETS = ['reviews_sentiment_summary', 'campaign_performance_summary'] as const;

export function isRetainedFederationProject(project: unknown): boolean {
  return typeof project === 'string' && (RETAINED_FEDERATION_PROJECTS as readonly string[]).includes(project);
}

export function isRetainedFederationDataset(dataset: string): boolean {
  return (RETAINED_FEDERATION_DATASETS as readonly string[]).includes(dataset);
}

/** A federation token cannot grant retired operations or elevate its original scopes. */
export function retainedFederationScopes(scopes: readonly string[]): string[] {
  return scopes.filter(s => [
    'analytics:read', 'events:route', 'gateway:whatsapp.customer_communication',
    'gateway:meta.publish_request', 'gateway:gbp.publish_request',
    'dataset:pos_sales_summaries:read', 'dataset:website_menu_catalogue:read',
    'dataset:campaign_approved_schedules:read', 'hub:query_business_info',
  ].includes(s));
}

export function isRetiredOperationalPath(path: string): boolean {
  const p = path.replace(/^\/v1(?=\/)/i, '').replace(/\/+$/, '').toLowerCase();
  return p === '/routing/whatsapp/receipt-status' ||
    /^\/ecosystem\/datasets\/approved_recipe_images_mirror\/(?:download|sync)$/.test(p) ||
    /^\/restaurants\/[^/]+\/ecosystem\/connections\/(?:paanagam-sop(?:\/.*)?|ping-all)$/.test(p) ||
    /^\/restaurants\/[^/]+\/routing\/(?:pos-reconciliation|whatsapp\/classify-order)$/.test(p) ||
    /^\/restaurants\/[^/]+\/ecosystem\/(?:central\/(?:orders|receipts|website-menu)|recipe-images\/sync|events\/retry-outbox|gateway\/analyze-whatsapp|imports\/[^/]+\/decision|connections\/[^/]+\/(?:import|sync|preview))$/.test(p);
}

/** Historical operational logs remain stored, but are not active PBOS workflows. */
export function isRetainedInternalWorkflow(workflow: unknown): boolean {
  return typeof workflow === 'string' && ['bill_to_analytics', 'purchase_to_loyalty_rewards', 'inactivity_to_winback', 'review_to_sentiment_analysis'].includes(workflow);
}
