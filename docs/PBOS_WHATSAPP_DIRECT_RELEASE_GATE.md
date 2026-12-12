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
- Missing/expired runtime owner session currently yields HTTP 503, not an acknowledgement or fallback tenant. Implement restart-safe service identity and a durable, idempotent event inbox before production. Existing local storage and Firestore best-effort writes are not durable acknowledgement proof.
- Confirm all outbound PBOS paths use only the approved identity and credential vault; manual/campaign paths require separate audit.
- Retired shared forwarding helpers and receipt UI source remain for follow-up cleanup; audit other routing endpoints and remove active cross-app receipt dispatch before declaring complete isolation.
- Test provider callbacks, retry behavior, concurrent duplicate events, restart recovery and direct delivery status correlation without sending real customer messages.

Do not merge or deploy with open mandatory checks or incomplete operational gates.
