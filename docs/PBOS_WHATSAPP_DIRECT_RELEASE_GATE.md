# PBOS direct and shared-sender WhatsApp release gate

The PBOS Express webhook aliases now use one direct Meta handler. This is a release candidate, not a production cutover. POS and website callbacks, credential stores and traffic remain unchanged.

## Deployment configuration (server only)

- WHATSAPP_PHONE_NUMBER_ID: verified PBOS messaging phone ID. The owner now approves the same Paanagam sender (1538899789298059) for POS receipts and PBOS reports, alerts, QR campaigns and chatbot. This is a shared identity, not shared application data.
- WHATSAPP_WABA_ID (or existing WHATSAPP_BUSINESS_ACCOUNT_ID): verified PBOS WABA ID.
- PBOS_WHATSAPP_RESTAURANT_ID: approved PBOS restaurant ID, explicitly bound to the organisation and phone.
- WHATSAPP_META_APP_SECRET: verified Paanagam Messaging app secret (app 2778182889262054); never the unrelated marketing app secret. Separate application authorization and data stores remain mandatory.
- WHATSAPP_WEBHOOK_VERIFY_TOKEN (or existing WHATSAPP_VERIFY_TOKEN): existing private PBOS challenge token. Production no longer accepts public/default or browser-session-only challenge tokens.

Use existing approved credentials from the server secret store; do not paste values into Git or logs. Missing binding fails closed. Confirm Meta callback subscription and identity before any deployment. Existing configured asset IDs may not be assumed to be verified.

## Verification required

- Exact-SHA typecheck and emulator/full regression; secret scan remains mandatory.
- All four webhook aliases reject unsigned requests, and only accept matching signed PBOS WABA and phone identity.
- Reject mixed/foreign identities and incorrect signatures; verify no query/body tenant override.
- Valid signed event must reach only the configured PBOS tenant; no POS receipt reconciliation.
- Missing/expired runtime owner session currently yields HTTP 503 after durable staging, not an acknowledgement or fallback tenant. The Admin SDK now verifies the restaurant organisation and stages events without browser authentication. Downstream processing is still session-bound; implement a service-authenticated consumer before production. Existing local storage and Firestore best-effort writes are not durable processing proof.
- Confirm all outbound PBOS paths use only the approved identity and credential vault; manual/campaign paths require separate audit.
- Retired shared forwarding helpers and receipt UI source remain for follow-up cleanup; audit other routing endpoints and remove active cross-app receipt dispatch before declaring complete isolation.
- Test provider callbacks, retry behavior, concurrent duplicate events, restart recovery and direct delivery status correlation without sending real customer messages.

Do not merge or deploy with open mandatory checks or incomplete operational gates.

## Durable ingestion candidate

A new private collection, `pbosWhatsappEventInbox`, is used only through the server Admin adapter. No browser rule was added. Verify anonymous and authenticated client denial and the deployed runtime's existing Admin IAM before release; no Firebase IAM or rules changes were made.

Each signed, identity-matched message/status is split and stored transactionally using a tenant + WABA + phone + provider message ID + event type/status digest. Replays and regrouped batches do not overwrite previously saved payloads. Automatic reply callback obtains a permanent transactional claim before invoking the existing dispatch flow; a claim is not proof of provider acceptance, and must not trigger automatic resend after an uncertain failure. Other automations and outbound paths are not yet covered.

The inbox is currently an ingestion journal, not a complete consumer queue. No unattended replay worker is enabled, no processed-state reconciliation or retention policy is implemented. Raw event data may contain customer information; restrict service IAM, define retention/deletion policy, and verify encryption and client denial before deployment. The existing webhook returns 503 if its downstream session is unavailable, allowing provider retry. Verify real Firestore transactions and concurrent claims under emulator and production-like runtime before release.


## Service-authenticated projection worker candidate

An explicitly opt-in worker (`PBOS_WHATSAPP_INBOX_WORKER_ENABLED=1`) consumes the private durable inbox using the existing Firebase Admin identity, without a browser session. With this flag on, webhook acknowledgement follows durable staging and the legacy session-dependent processor is bypassed. The worker projects inbound messages and commits the completion marker in a single transaction. It correlates delivery evidence only within the configured restaurant, owner, recipient and outbound provider message ID, preserves delivered/read against older status updates, and revisits unmatched status evidence. Ambiguous records and changed identity bindings are quarantined. Existing staged events are recoverable; already-projected events are skipped. No POS receipt writes or website forwarding are performed.

**Do not activate in production yet.** Projection now includes transaction-safe CRM linking and local approval-only drafts for new inbound records. Remote AI, automatic replies and real-time push notifications are not integrated. No replayed event sends a message. The legacy path remains the default. The previously staged journal remains recoverable, but earlier legacy side effects cannot be undone; audit previous message records before cutover.

Verify production Admin IAM, exact-SHA typecheck/CI, Firestore query indexes and Cloud Run background CPU availability (scale-to-zero may suspend polling). Verify existing inbox UI rendering and read/approval mutations against projected records. Legacy outbound records lack explicit sending-phone provenance; reconciliation checks signed event identity, owner, restaurant, recipient and unique provider message ID, but historical sending-account provenance must be audited before release. Retention, operational queue visibility, dead-letter review, automated CRM/AI and provider-safe outbound dispatch remain open.

## CRM and approval-draft enrichment candidate

Newly projected inbound records now create or link a CRM customer by normalized phone, atomically with the inbox message, activity and event completion. Ambiguous, inactive, erased or foreign customer records are not linked or reactivated. New communication preferences default to all marketing opt-ins false; existing preferences are never overwritten. Existing historical message records are not enriched again. Local Tamil/English drafts use the existing intent classifier, do not invent menu/pricing, and require human approval; complaints and non-text messages are flagged for review. No remote AI call or automatic customer message is made by this worker. Remote provider access still depends on user-token based orchestration and needs a separate least-privilege service path. Verify manual approval/send behavior, CRM UI, consent/erasure, and exact-SHA CI before activating. The worker remains opt-in.

## Shared sender configuration (disabled by default)

- Owner-approved WABA 1153607770460877, phone ID 1538899789298059, business number +91 94887 13616, app 2778182889262054. Composio account jothifintech@gmail.com, authenticated connection alias Paanagam Shared POS PBOS. Alias is not a deployed API credential.
- Set PBOS_WHATSAPP_SHARED_SENDER_ENABLED=1 only after verified common ingress and scoped routing. The binding now fails closed unless the exact approved identity, distinct marketing secret, explicit messaging secret and projection-only worker are configured. Do not enable in production before worker and routing acceptance. Shared mode does not enable autonomous chatbot responses.
- Preserve the existing Meta callback https://96degree.co.in/api/webhooks/whatsapp and reconcile the provider-reported ngrok override / empty app subscription before any cutover. Do not attach competing callbacks. Only one owner of replies per event; POS owns receipt delivery, PBOS owns non-receipt business messages. Keep receipt and campaign queues independent and never resend uncertain acceptance automatically. Existing website dispatch must be reconciled and disabled for migrated flows before activating any new consumer. No data migration or callback change in this PR.
- The latest provider response reports NOT_VERIFIED for phone verification. Retain the registered active SIM and use official Meta verification and applicable India DoT requirements. No unofficial WhatsApp Web automation. Complete consent, utility/marketing template, confidentiality and retention gates.
- Composio runtime adapter, approved secure API credential provisioning, ingress routing, report/alert scheduling and actual delivery validation remain outstanding. No messages sent or production activation authorized by this PR.

## Composio message routing agent — configuration candidate

Source: `src/config/paanagamComposioRouting.ts`. Unit tests: `tests/paanagam-composio-routing.test.ts`.
The configuration is deliberately disabled and side-effect-free; it is not yet connected to the inbound handler, AI classifier, dispatch worker or SDK runtime.

Use the existing PBOS host and the approved Composio account. In the Composio Platform project, obtain a scoped project API key, actual SDK user ID, and canonical WhatsApp connected-account ID. The ChatGPT alias Paanagam Shared POS PBOS identifies the intended connection but is not a runtime credential. Confirm the Platform project owns that connection. Do not create another WABA or use a different account silently.

Create a saved session policy with WhatsApp only and the three read tools in the source configuration. No connection management, no sandbox. Keep sending/media tools outside the model's classifier session; use a separate server-side dispatcher after authorization, consent, template, durable claim and identity checks. The code prepares the documented SDK create(userId, options) shape. It does not install @composio/core or start a session.

Verified inbound events must be durably staged and deduplicated by provider ID before analysis. Treat message content and model output as untrusted. POS handles billing and receipt intents only after customer ownership checks; PBOS handles customer questions, consent and campaigns, and staff-only reports/alerts. Ambiguous, low-confidence or unauthorized messages go to human review. A route alone cannot authorize a receipt lookup or send. Exact opt-out detection must precede model classification in the future handler. Neither classifier nor SDK connection is allowed to create or modify Meta subscriptions.

Before enabling: reconcile the existing webhook and phone verification, verify actual WhatsApp trigger slug or retain the direct Meta ingress, implement signed internal delivery, atomic routing/deduplication and transport, connect the classifier to verified AI output, and verify runtime scope, sender authorization and real delivery. No customer message sends, paid plan changes, deployment or live data changes in this commit.

SDK documentation: https://docs.composio.dev/docs/sessions/create-and-reuse ; https://docs.composio.dev/docs/sessions/saved-session-policies ; https://docs.composio.dev/toolkits/whatsapp .

### Owner-provided saved session config

ID: `sc_Z6QYDbGh4PMl`. The trailing quotation mark in the copied text was omitted. This is a non-secret policy identifier, not a project key or connected account ID. The SDK must apply it via `experimental.sessionConfigId` without inline `toolkits`, `tools`, or `tags` (these are mutually exclusive). The screenshot showed 51 read tools, not the intended three. Before creating a session, fetch the actual policy from `composio.sessionConfigs.get(id)` with a scoped project key and require `isPaanagamSavedPolicySafe` to pass; after creation validate the resolved session policy and account. Never fall back to unrestricted access. The helper is not yet wired to a runtime SDK or inbound worker. Dashboard permissions, project credentials and delivery are unverified. Keep routing disabled.

Official reference: https://docs.composio.dev/docs/sessions/saved-session-policies .

### Owner-provided connected account reference

Expected project: `pr_DFrGePETUVS4`; Auth Config: `ac_PN-9y4-rnrNk`; Connected Account: `ca_nw1cu2ya1Iy7`. These are supplied identifiers, not independently verified account ownership or live credentials. The candidate session helper now rejects any other connected account. Before enabling, verify the actual connected-account resource belongs to the expected project, auth config and SDK user, is active, and maps to the approved WABA and phone. Do not assume that the ChatGPT connection alias maps to this Platform account. The API key and SDK user ID remain securely provisioned runtime requirements. No live session was created.
