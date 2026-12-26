# Reversible Google-authenticated owner policy — design gate

This source-only component is NOT live authorization. The hosted Google preview and existing MFA gates remain unchanged.

Evidence on 22 December 2026: owner Google identity is linked, and the latest observed OAuth session has AAL1 and generic oauth AMR. A password session for the same linked user also exists. Neither a linked identity, email, app_metadata.provider nor generic oauth AMR alone establishes that a current session was authenticated by Google.

Proposed implementation: use Google Identity Services with an app-origin, server-issued, browser-bound one-time nonce; verify the signed ID token using a pinned Google library (issuer, audience, signature, nonce, expiration, subject and verified email). Exchange with Supabase using signInWithIdToken and the documented nonce handling. Independently verify Supabase JWT and online user, live database session, exact Google subject from auth.identities and existing scoped membership. Atomically consume the challenge and save an app-specific, short-lived binding for the exact Supabase session in a private scoped database broker. Do not accept browser-provided claims or challenge records. Use strict/default-required mode; opt-in google_optional accepts the verified binding, never changes AAL, never removes TOTP factors. A return to required mode immediately denies optional-path requests. Keep separate per-app grants and keys. No global settings, user grants or cross-app schema access. Google GIS CSP, cookie/CSRF, nonce storage/atomic replay protection, expiry, renewal and signout need full integration and hosted tests. No real token or secret in source or logs.

Next: implement trusted verifier/challenge storage/broker, scope owner route guards using an explicit verified policy result (not fake aal2), validate all staff/manager and offline/PWA entry points independently, then review migration and exact release with owner. Existing POS commercial billing restrictions are independent and unchanged. No production DDL or deployment in this PR.

Reference: https://supabase.com/docs/guides/auth/social-sign-in/auth-google and https://developers.google.com/identity/gsi/web/guides/verify-google-id-token.

## Database broker proposal (not applied)

`supabase/operations-proposals/google-owner-broker.sql` proposes separate app challenge/binding tables, private evidence, HMAC-protected finish and current-session lookup, with no direct grant to auth tables. `google-owner-store.mjs` supplies the parameterized adapter. Atomic reservation and finish must be exercised on a disposable PostgreSQL/Supabase fixture with concurrent claims, rollback, expired/revoked session, wrong identity and cross-app privilege tests; adapter mocks alone do not prove SQL correctness. Confirm forced RLS and broker owner permissions; bound challenge creation rate and retention, prune expired bindings with reviewed maintenance. No migration or hosted database changes authorized by this proposal. Remaining: real pinned Google verifier and GIS UI, routes/CSP/CSRF/rate limiting, explicit policy-aware route guards, staff/expenses/desktop review and owner-approved database/release acceptance. Required MFA remains the default.

## Session-bound HTTP boundary (source only)

`google-proof-http.mjs` introduces same-origin JSON POST handlers with a secure host-only challenge cookie, bounded process-wide issuance, generic errors and no-store responses. Use the trusted `createGoogleProofExchange` adapter for the exchange; do not mount the older tokeninfo-based handler for production sign-in. Before mounting, verify a pinned signature-verifying Google library and lockfile, HTTPS origin and ingress rate limiting, JSON body limit, database grants and the explicit owner policy across every retained route. Browser integration and hosted acceptance remain separate release gates. No existing MFA settings changed.

## Official signature verifier (source only)

`google-signature-verifier.mjs` uses the already locked Google Auth Library 10.9.1, pinned as an explicit root dependency. It validates Google's signature and expected audience, issuer, owner email, expiry and nonce format. The proof exchange still validates the exact challenge nonce and session binding against the database. The offline RSA fixture replaces only certificate retrieval. No live credentials, authentication policy, or runtime routes changed. Connect this verifier to the session-bound exchange only after complete route and broker acceptance.

## Disabled candidate proof rehearsal composition

The isolated launcher now composes the signature verifier, proof exchange, store and HTTP routes only with explicit PBOS_GOOGLE_PROOF_REHEARSAL=1, Google preview enabled, exact approved Render origin and broker preflight. It remains disabled in hosted configuration. Strict business authorization is unchanged; this is not the Google-only cutover. Require real browser proof, ingress rate limiting and policy-aware API/UI acceptance before enabling any optional-owner business access.

## Browser proof rehearsal (disabled by default)

The candidate config exposes only a boolean when the server proof runtime passes its opt-in preflight. The browser requests a same-origin public challenge, renders the official Google button with the hashed nonce, exchanges the credential with the server, and installs only the returned Supabase session. It does not change the dashboard's AAL2 gate or grant API privileges. Google popup CSP/COOP allowances are scoped to the proof rehearsal; the existing PKCE and password/MFA recovery remain available. Hosted browser acceptance and full policy-aware route integration remain required.
