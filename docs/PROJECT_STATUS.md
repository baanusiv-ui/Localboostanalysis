# Paanagam Business Intelligence / Localboostanalysis — PROJECT STATUS

> Documentation baseline, 2026-12-09. Inspected main at `fe9c42c38b8cc3f05d6457bed5ba9e25d9397ab6`. Descriptions are repository observations and target rules, not production certification. Unverified implementation details remain open.

## Verified at baseline
- Main tree, package scripts, existing relevant docs, selected routes/rules and CSS inspected.
- Documentation-only rollout; runtime behavior and deployments not certified.

## Open issues
`security_spec.md` describes an older single-owner email gate; current Firestore rules include owner claims and organization/restaurant ownership functions. Existing POS/finance routes and services conflict with target boundary; document and test dependencies before any future retirement. Current production parity unverified.

- Verify current CI after this documentation commit.
- Reconcile actual configured integration endpoints and complete exact schema/API inventories from source as features change.
- Security audit and live verification require separate evidence.

## Existing references
[Security specification](../security_spec.md), [readiness tracker](parity/PBOS_PRODUCTION_READINESS_TRACKER.md), [deployment reference](CLOUD_RUN_PRODUCTION_DEPLOYMENT.md), [POS integration audit](pos_integration_audit.md).


## Phase 3 — Security & Regression Recovery (2026-12-09)
- **Navigation Architecture**: Rectified to the approved 12-section Intelligence & Growth hierarchy (`Executive Dashboard`, `Business Intelligence`, `Sales Intelligence`, `Customers & Loyalty`, `Marketing Intelligence`, `Digital Growth Intelligence`, `Competitor Intelligence`, `AI Business Advisor`, `Website Management`, `Automation Centre`, `Reports & Alerts`, `Settings & Connections`).
- **Dependency Security**:
  - `npm audit --omit=dev`: **0 vulnerabilities** (`critical: 0, high: 0, moderate: 0, low: 0, info: 0`).
  - `npm audit` (full): **16 dev vulnerabilities** (`15 moderate, 1 high` — `tar` in devDependencies).
- **Validation (`npm test` / `run-full-regression.mjs`)**:
  - `npm run lint` (`tsc --noEmit`): **Passed**
  - `npm run build` (`vite build`): **Passed**
  - Node regression: **496/497 passed** (1 failed)
  - Vitest: **49/49 passed**
  - Firestore emulator: **6/6 passed**
  - Startup: **3/3 passed**
  - Legacy POS UI: **0/13 passed** (reported separately from Intelligence & Growth acceptance)
- **Remaining Blockers**: 1 Node regression failure, 13 legacy POS UI failures, `tar` devDependency vulnerability, and `gitleaks` history/source scans require CI/Linux runner verification.

## Phase 4 — Final Security & Integration Acceptance (2026-12-09)
- **Node Regression**: **497/497 passed** (`node: passed` in `run-full-regression.mjs` after reconciling `tests/navigation-route-coverage.test.ts` and `src/config/routeRegistry.ts` to the 12-section Intelligence & Growth contract).
- **Vitest**: **49/49 passed**.
- **Firestore Emulator**: `npm run test:emulator` **6/6 passed** (`127.0.0.1:8085`).
- **Startup**: **3/3 passed**.
- **Build & TypeScript**: `npm run lint` (`tsc --noEmit`) and `npm run build` (`vite build`) **passed**.
- **Legacy POS UI**: **0/13 passed** (reported separately; excluded POS functionality preserved without modification).
- **Dependency Security**: `npm audit --omit=dev` **0 vulnerabilities**; `npm audit` (full) **16 dev vulnerabilities** (`15 moderate, 1 high` — `tar@7.5.24` via `firebase-tools@15.37.0`).
- **Gitleaks (v8.24.2 via `winget`, `--redact=100`)**:
  - **Git history (`--log-opts="--all"`, 232 commits)**: 7 findings (all test fixtures, public Firebase Web API config, or already-removed `src/pos-modules/intelligenceConnection.ts`).
  - **Current tracked source (`git archive HEAD`)**: 8 findings (all `.env.example` placeholders, public `firebase-applet-config.json`, or test fixtures). Zero genuine production credential exposures.

## Phase 5 — Security, Regression & Launch Certification (2026-12-09)
- **Baseline**: Verified `c0c5cb25aa1a35578f782eb378880d875e2bce72` and all 6 migration commits (`747adc7`, `3170eff`, `7778cf8`, `7853327`, `f825f67`, `c62e480`).
- **Phase 5A (Dependency Security)**:
  - `npm audit --omit=dev`: **0 vulnerabilities**.
  - `npm audit` (full): **16 dev vulnerabilities** (`15 moderate, 1 high` — `tar@7.5.24` via `firebase-tools@15.37.0`, dev-only CLI/emulator dependency).
- **Phase 5B (Gitleaks)**:
  - `.gitleaks.toml` (v8.24.2) maintains exact-rule, exact-path, exact-line allowlists for reviewed synthetic fixtures; Firebase API key restrictions remain unverified and unexcluded.
- **Phase 5C (Separated Acceptance Profiles)**:
  - Added [tests/ui/intelligence-growth.test.tsx](file:///E:/Localboostanalysis/tests/ui/intelligence-growth.test.tsx) (3/3 passed) as mandatory retained-scope UI acceptance.
  - Added [tests/regression-profiles.test.ts](file:///E:/Localboostanalysis/tests/regression-profiles.test.ts) (1/1 passed) and updated [scripts/run-full-regression.mjs](file:///E:/Localboostanalysis/scripts/run-full-regression.mjs) so `ui` (retained) is blocking and `ui-historical` (`canonical-pos.test.tsx`) is reported separately (`historicalOnly: true`).
- **Validation**:
  - `npm run lint` (`tsc --noEmit`): **Passed**
  - `npm run build` (`vite build`): **Passed**
  - `ui` (retained): **3/3 passed**
  - `vitest`: **49/49 passed**
  - `startup`: **3/3 passed**
  - `ui-historical` (legacy POS): **0/13 passed** (non-blocking)

## Phase 6 — Security Closure & Integration Acceptance (2026-12-09)
- **Cloud CI Evidence (`afed1f7448dacf79c38f82f8f0345bc3625dff69`)**: GitHub Actions run `48331722001` (job `148401747363`) — **562/562 mandatory tests passed** (Node 498/498, Vitest 49/49, Firestore 6/6 in 13s, Retained UI 6/6, Startup 3/3; 0 failed, 0 skipped; 0 production vulnerabilities; historical POS UI 0/13 separately reported).
- **Security Workflow**: Added `pbos-phase4-handover` to `.github/workflows/security-secrets.yml` (`on.push.branches`, read-only `contents: read`).
- **Retained UI & Integration Acceptance**: Expanded `tests/ui/intelligence-growth.test.tsx` to 8/8 passing tests (covering all 12 modules, all 19 Digital Growth disciplines, owner RBAC, outlet isolation, and HTTP 200/503 readiness contract).


## 2026-12-10 — Settings route restoration

- Restored the existing WhatsApp-only ConnectionsHubView at `settings:whatsapp_setup`; legacy setup routes redirect there. This is a UI route restoration, not certification of independent provider credentials, webhooks or delivery queues.
- Meta and Google setup routes now live under Settings & Connections, with compatibility redirects from their old Marketing and Digital Growth routes. Existing provider components were reused without credential or database changes.
- Updated navigation coverage for the canonical routes and compatibility redirects. Static inspection found 12 primary sections and 39 registered routes, each with an App switch handler. Runtime authorization and mobile UI checks remain pending.
- Baseline CI at bd4a71c: 563/577 tests passed; production dependency audit, typecheck, build and browser artifact scan passed. Secret scans failed; current Firebase public configuration key restrictions remain unverified. Do not merge until required checks pass; no production deployment or Firebase console change authorized.
- Settings changes through 7a0db12 are pending full CI certification.
