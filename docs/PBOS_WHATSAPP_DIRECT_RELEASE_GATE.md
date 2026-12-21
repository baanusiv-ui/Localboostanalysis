# PBOS direct WhatsApp release gate

The PBOS Express webhook aliases now use one direct Meta handler. This is a release candidate, not a production cutover. POS and website callbacks, credential stores and traffic remain unchanged.

## Deployment configuration (server only)

- WHATSAPP_PHONE_NUMBER_ID: verified PBOS messaging phone ID, not the POS or website identity.
- WHATSAPP_WABA_ID (or existing WHATSAPP_BUSINESS_ACCOUNT_ID): verified PBOS WABA ID.
- PBOS_WHATSAPP_RESTAURANT_ID: approved PBOS restaurant ID, explicitly bound to the organisation and phone.
- WHATSAPP_META_APP_SECRET: dedicated PBOS messaging app secret; never the marketing app secret or POS secret.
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

## Retained Supabase receiver

Disabled by default. The four direct callback paths require PBOS_WHATSAPP_INBOX_ENABLED=1, the dedicated WHATSAPP_WEBHOOK_VERIFY_TOKEN and app secret, phone ID, WABA and restaurant ID above, plus a separately verified enabled server binding. No forwarding or POS reconciliation. The reviewed SQL proposal must be provisioned separately. The inbox holds private message content and requires approved retention, access and deletion procedures before activation. Keep the receiver disabled pending database replay, identity verification and an approved downstream consumer. This change provides ingestion only. Do not change callbacks or send messages during testing.
