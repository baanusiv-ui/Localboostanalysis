# WACRM chat widget — retired legacy integration

The former external WACRM proxy and standalone storefront widget instructions are historical, not a supported current PBOS integration. Do not install the separate CRM, add API credentials, expose a lead endpoint, enable automatic templates/replies, provision Redis or change the website using that legacy setup.

Use the retained Supabase PBOS Customers workspace and existing signed WhatsApp ingress contract in [WACRM component reuse](integrations/wacrm-reuse.md). POS remains the authoritative purchase and receipt system. The existing website owns campaign registration and customer consent. PBOS consumes only scoped, signed customer conversation evidence. Provider readiness, durable ownership, consent, and owner review gates must pass before enabling any outbound replies; campaigns and automated messaging remain held.
