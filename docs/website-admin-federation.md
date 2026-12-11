# Website administration federation (staged)
PBOS Website Management uses the official website owner overview instead of its old internal storefront snapshot. The website remains the source of truth. This initial bridge is read-only and is not a production cutover.

## Required configuration
Set server-side only on both deployments:
- PBOS_WEBSITE_ADMIN_BRIDGE_KEY: the same newly generated high-entropy secret, at least 32 characters. Never commit, log, or put it in browser settings.
- PBOS_WEBSITE_ADMIN_FIREBASE_UID: verified PBOS owner UID.
- PBOS_WEBSITE_ADMIN_ORG_ID: verified PBOS organisation ID.
On the website Worker only:
- PBOS_WEBSITE_ADMIN_SUPABASE_UID: existing verified website owner UID from owner_profiles.
Keep existing website Supabase credentials, owner email allowlist, website WhatsApp identity, Meta OAuth, POS and other connections unchanged.

## Release gates
1. Verify the two owner identities and organisation/outlet assignments independently.
2. Review the companion website branch fix/pbos-admin-federation. Deploy only after its checks and PBOS PR #7 checks pass and approval is obtained.
3. Install the secret via protected deployment secret settings; do not pass through chat or source control. Keep the existing admin URL available.
4. Verify denied unmapped owners, unauthenticated access, wrong/expired signatures and browser secret exposure. Compare actual overview counts and provider states against original website admin.
5. Migrate content, offers, menu sync, QR campaigns, website chatbot, crawler settings, website-specific WhatsApp and connection controls using individually authorized, allowlisted server-side write operations with audit logging and durable replay protection. Never forward generic arbitrary requests or reuse PBOS/POS WhatsApp credentials. Do not copy Supabase data or service role key into PBOS.
6. Keep original admin as fallback until parity, independent rollback and owner approval are complete. No DNS or public route changes are part of this stage.
