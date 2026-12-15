# Owner-only opening policy

PBOS candidate uses verified email/password and TOTP MFA. Server-side membership authorization is restricted to OWNER, aal2, paanagam / branch_valayapatty. Google OAuth and staff onboarding are deferred; existing staff implementation is retained.  No new cloud permissions, database credentials, deployment or production traffic change. Both runtime roles remain NOLOGIN until a least-privilege session resolver boundary, TLS connectivity and application data acceptance are verified. Existing business modules remain gated.
