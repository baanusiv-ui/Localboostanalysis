-- UNAPPLIED PROPOSAL: preserved for review; not part of canonical migration replay.
-- Proposed narrow policy for the POS menu-display settings document only.
-- Register through the canonical PBOS migration ledger before hosted activation.
-- The existing runtime is OWNER/AAL2-only; this policy does not expose public or staff access.
create policy cashier_menu_display_insert on pos.checkout_candidate_documents
for insert to paanagam_pos_runtime
with check (organization_id='paanagam' and outlet_id='branch_valayapatty'
 and collection_path='posInventory/branch_valayapatty/settings' and document_id='display_menu'
 and jsonb_typeof(body->'hiddenProductIds')='array' and jsonb_typeof(body->'version')='number'
 and jsonb_typeof(body->'orderedProductIds')='array');
create policy cashier_menu_display_update on pos.checkout_candidate_documents
for update to paanagam_pos_runtime
using (organization_id='paanagam' and outlet_id='branch_valayapatty'
 and collection_path='posInventory/branch_valayapatty/settings' and document_id='display_menu')
with check (organization_id='paanagam' and outlet_id='branch_valayapatty'
 and collection_path='posInventory/branch_valayapatty/settings' and document_id='display_menu'
 and jsonb_typeof(body->'hiddenProductIds')='array' and jsonb_typeof(body->'version')='number'
 and jsonb_typeof(body->'orderedProductIds')='array');

create policy cashier_receipt_delivery on pos.checkout_candidate_documents for insert to paanagam_pos_runtime
with check (organization_id='paanagam' and outlet_id='branch_valayapatty'
 and collection_path='posInventory/branch_valayapatty/receiptDelivery'
 and document_id=body->>'id' and body->>'state' in ('sent','delivered','read','failed')
 and jsonb_typeof(body->'saleId')='string' and jsonb_typeof(body->'timestamp')='number'
 and body - array['id','state','saleId','timestamp']::text[] = '{}'::jsonb);

-- Only the authenticated owner server can edit the versioned opening catalogue.
create policy cashier_opening_catalog_insert on pos.checkout_candidate_documents for insert to paanagam_pos_runtime
with check (organization_id='paanagam' and outlet_id='branch_valayapatty'
 and collection_path='posInventory/branch_valayapatty/settings' and document_id='opening_catalog'
 and body->>'organization'=organization_id and body->>'outlet'=outlet_id and body->>'tab'='HOT_BEVERAGES'
 and body->>'digest'='8c0d41ee9dca3b7e1a186c9d8e6bee81f58c8b572deaa33cb1b1eca7d228d5a9'
 and body->>'gst'='UNREGISTERED' and body->>'openingInventoryPaise'='0' and body->>'openingBalancePaise'='0'
 and jsonb_array_length(body->'recipes')=10 and jsonb_typeof(body->'version')='number');
create policy cashier_opening_catalog_update on pos.checkout_candidate_documents for update to paanagam_pos_runtime
using (organization_id='paanagam' and outlet_id='branch_valayapatty'
 and collection_path='posInventory/branch_valayapatty/settings' and document_id='opening_catalog')
with check (organization_id='paanagam' and outlet_id='branch_valayapatty'
 and collection_path='posInventory/branch_valayapatty/settings' and document_id='opening_catalog'
 and body->>'organization'=organization_id and body->>'outlet'=outlet_id and body->>'tab'='HOT_BEVERAGES'
 and body->>'digest'='8c0d41ee9dca3b7e1a186c9d8e6bee81f58c8b572deaa33cb1b1eca7d228d5a9'
 and body->>'gst'='UNREGISTERED' and body->>'openingInventoryPaise'='0' and body->>'openingBalancePaise'='0'
 and jsonb_array_length(body->'recipes')=10 and jsonb_typeof(body->'version')='number');
