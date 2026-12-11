# Paanagam Business Intelligence / Localboostanalysis — SECURITY AUDIT

> Documentation baseline, 2026-12-09. Inspected main at `fe9c42c38b8cc3f05d6457bed5ba9e25d9397ab6`. Descriptions are repository observations and target rules, not production certification. Unverified implementation details remain open.

## Mandatory coverage (all initially NOT VERIFIED for this baseline)
| Check | Evidence required |
|---|---|
| Exposed DB credentials, .env, hardcoded keys | Secret scan of working tree, build output and Git history; rotate confirmed exposed secrets |
| Weak auth, unprotected admin and debug routes | Negative unauthenticated and role tests |
| Client-only authorization, cross-user access, open database or storage | Server/tenant negative tests and deployed rules/policy review |
| Logs, errors and frontend bundles | Redaction and artifact scan; no stack traces or private tokens |
| SQL/NoSQL injection and missing validation | Parameterization and invalid payload regression |
| Webhooks, uploads, SSRF, replay and rate limits | Negative security and concurrency tests |
| Dependencies and supply chain | Dependency audit and CI review |

Track each finding with severity, file/route, reproduction in authorized test environment, fix, regression, evidence SHA, status and owner. Never label all vulnerabilities sealed without evidence.

`security_spec.md` describes an older single-owner email gate; current Firestore rules include owner claims and organization/restaurant ownership functions. Existing POS/finance routes and services conflict with target boundary; document and test dependencies before any future retirement. Current production parity unverified.

## 2026-12-09 — public artifact security gate
Added a fail-closed scan of browser-published assets after production builds. It checks high-confidence private credential formats and Supabase service-role JWT claims, without logging credential values. Public Firebase configuration and Supabase anon/publishable keys are not rejected by this gate. This supplements, not replaces, source/history scanning and runtime access verification. CI execution and results must be verified on the new commit.

## 2026-12-09 — regression gate correction
Previous CI recorded 485/490 Node, 49/49 Vitest, 5/6 Firestore, 0/13 UI and 3/3 startup tests. The artifact scan was skipped after the regression failure despite a successful build. The workflow now explicitly runs on main and scans a successful build even if earlier tests fail. Limited test-path diagnostics omit assertion values. Failures remain blocking; do not claim clearance until corrected and verified.

## LB-S0 evidence (2026-12-09)
- At `fcbd596`, regression run 48222387473: 548/567 passed; Node 5 failures, Firestore 1, UI 13. Typecheck, production build and public asset credential scan passed. Dependency install reported 26 vulnerabilities (1 critical, 6 high, 19 moderate); production dependency exposure still requires classification.
- Security run 48222385734: tracked-filename check passed; history and current source each reported 12 potential findings, concentrated in test fixtures and Firebase client configuration. Preserve scanning; classify fixture values and verify Firebase API restrictions privately; rotate any real exposed credentials. Do not rewrite history without a coordinated recovery plan.
- Approval engine now rejects approval/rejection when actor UID is blank or role is absent/unauthorized, with regression coverage. Callers must derive identity and role from authenticated server context. API wiring and fresh CI are not certified by this change.
- Release remains blocked until failed suites, secret findings and dependency risks are resolved and fresh CI passes.

## 2026-12-09 — fixture classification and production dependency gate
Six exact synthetic fixture lines were checked against the originating commit and current source before narrowly scoped per-rule exceptions were added. Remaining ambiguous strings and the Firebase client API key are not excluded. Added a blocking production-only npm audit (high/critical severity), reporting counts and affected package metadata rather than raw advisory payloads. Regression and build checks continue even if dependency auditing fails. No dependency upgrades or production deployment are implied by this change.
