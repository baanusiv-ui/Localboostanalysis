import assert from 'node:assert/strict';
import { test } from 'node:test';
import { RETAINED_FEDERATION_GATEWAY_CHANNELS, RETAINED_ROUTING_EVENTS, isRetainedRoutingEvent, isRetiredOperationalPath, isRetainedFederationEvent, retainedFederationScopes, isRetainedFederationProject, isRetainedFederationDataset, isRetainedInternalWorkflow } from '../src/services/retained-ecosystem-scope.ts';
import { routeEcosystemEvent } from '../src/services/data-routing-engine.ts';

test('retained ecosystem supports signed analytics and customer intelligence, not operations', () => {
  assert.equal(RETAINED_ROUTING_EVENTS.length, 6);
  assert.equal(new Set(RETAINED_ROUTING_EVENTS).size, 6);
  for (const event of ['pos.analysis.updated','customer.feedback.received','customer.consent.updated','reward.issued','reward.redeemed','review.received']) assert.equal(isRetainedRoutingEvent(event), true);
  for (const event of ['order.requested','order.created','order.accepted','order.completed','order.cancelled','order.status.updated','order.rejected','catalogue.updated','menu.updated','price.updated','stock.updated','inventory.availability.updated','payment.confirmed','payment.completed','receipt.requested','recipe.published','recipe.updated','sop.updated','shift.closed','campaign.publish.requested']) assert.equal(isRetainedRoutingEvent(event), false, event);
});

test('retired routing rejects valid POS payment before receipt transport, metadata or rate limiting', async () => {
  const result = await routeEcosystemEvent({
    authenticatedOrigin: 'pos', retainedOnly: true,
    rawEnvelope: { eventId:'retired-payment-1', eventType:'payment.confirmed', originApp:'pos', destinationApp:'intelligence', timestamp:new Date().toISOString(), schemaVersion:'2.0', idempotencyKey:'retired-payment-1', payload:{} }
  });
  assert.equal(result.statusCode, 410);
  assert.equal(result.errorCode, 'RETIRED_OPERATIONAL_EVENT');
  assert.equal(result.payloadRetained, false);
  assert.equal(result.retryAtOriginRequired, false);
});

test('operational endpoint aliases are retired but native PBOS WhatsApp and analytics remain available', () => {
  for (const path of ['/routing/whatsapp/receipt-status','/v1/routing/whatsapp/receipt-status','/restaurants/1/routing/pos-reconciliation','/restaurants/1/routing/whatsapp/classify-order','/restaurants/1/ecosystem/central/orders','/restaurants/1/ecosystem/central/receipts','/restaurants/1/ecosystem/recipe-images/sync','/restaurants/1/ecosystem/events/retry-outbox','/restaurants/1/ecosystem/connections/paanagam-sop/import']) assert.equal(isRetiredOperationalPath(path), true, path);
  for (const path of ['/routing/events','/hub/telemetry','/intelligence/sync','/restaurants/1/routing/pos-analytics/live','/restaurants/1/routing/loyalty/personalized','/webhooks/whatsapp','/pbos/marketing']) assert.equal(isRetiredOperationalPath(path), false, path);
  assert.equal(isRetainedFederationEvent('whatsapp.receipt_request','paanagam-ai-pos'), false);
  assert.equal(isRetainedFederationEvent('order.routed_to_pos','paanagam-website'), false);
  assert.equal(isRetainedFederationEvent('whatsapp.customer_communication','paanagam-website'), true);
  assert.equal(isRetainedFederationEvent('publishing.approved_request','paanagam-campaign'), true);
  assert.equal(isRetainedFederationEvent('publishing.approved_request','paanagam-ai-pos'), false);
});

test('federation discovery and token scopes exclude retired SOP and POS operations', () => {
  assert.equal(isRetainedFederationProject('paanagam-sop'), false);
  assert.equal(isRetainedFederationProject('paanagam-ai-pos'), true);
  assert.equal(isRetainedFederationDataset('approved_recipe_images_mirror'), false);
  assert.equal(isRetainedFederationDataset('reviews_sentiment_summary'), true);
  assert.deepEqual(retainedFederationScopes(['analytics:read','gateway:whatsapp.receipt_request','hub:receive_routed_orders','gateway:meta.publish_request']), ['analytics:read','gateway:meta.publish_request']);
  assert.equal(isRetiredOperationalPath('/restaurants/1/ecosystem/connections/paanagam-sop/test'), true);
  assert.equal(isRetiredOperationalPath('/ecosystem/datasets/approved_recipe_images_mirror/download'), true);
});

test('internal workflow monitor keeps analytics and customer intelligence only', () => {
  for (const workflow of ['bill_to_analytics','purchase_to_loyalty_rewards','inactivity_to_winback','review_to_sentiment_analysis']) assert.equal(isRetainedInternalWorkflow(workflow), true);
  for (const workflow of ['payment_to_whatsapp_receipt','recipe_to_bom_costing','inventory_to_website_availability','inventory_reorder_trigger','website_order_to_pos','pos_confirmation_to_customer_status']) assert.equal(isRetainedInternalWorkflow(workflow), false);
});

test('retained federation does not advertise a shared WhatsApp gateway', () => {
  assert.deepEqual([...RETAINED_FEDERATION_GATEWAY_CHANNELS], ['meta_facebook', 'meta_instagram', 'google_business_profile']);
  assert.equal(isRetainedFederationEvent('whatsapp.receipt_request','paanagam-ai-pos'), false);
  assert.equal(isRetainedFederationEvent('whatsapp.customer_communication','paanagam-ai-pos'), false);
  assert.equal(isRetainedFederationEvent('whatsapp.customer_communication','paanagam-website'), true);
  assert.equal(isRetiredOperationalPath('/restaurants/1/ecosystem/gateway/analyze-whatsapp'), true);
  assert.equal(isRetiredOperationalPath('/webhooks/whatsapp'), false);
});
