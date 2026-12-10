# PBOS Intelligence & Growth — Launch Readiness Report

**Date**: 2026-12-09  
**Branch**: `pbos-phase4-handover`  
**Target Launch**: 27 December 2026 (Paanagam Café, Valayapatty, Namakkal)

## 1. Retained 12-Module Scope
All 12 approved Intelligence & Growth modules are active in navigation (`src/config/navigation.ts`), route registry (`src/config/routeRegistry.ts`), and RBAC (`src/lib/pbos-rbac.ts`):
1. Executive Dashboard
2. Business Intelligence
3. Sales Intelligence (analytics only)
4. Customers & Loyalty
5. Marketing Intelligence
6. Digital Growth Intelligence (all 19 disciplines)
7. Competitor Intelligence
8. AI Business Advisor
9. Website Management
10. Automation Centre
11. Reports & Alerts
12. Settings & Connections

## 2. Validation Summary
- `npm run lint` (`tsc --noEmit`): **Passed**
- `npm run build` (`vite build`): **Passed**
- `npm audit --omit=dev`: **0 vulnerabilities**
- `npm audit` (full): **16 dev vulnerabilities** (`15 moderate, 1 high` — `tar@7.5.24` via `firebase-tools@15.37.0`, dev-only CLI/emulator dependency)
- **Node regression (`run-full-regression.mjs`)**: **498/498 passed** (220s)
- **Vitest**: **49/49 passed** (17s)
- **Retained UI acceptance (`tests/ui/intelligence-growth.test.tsx`)**: **6/6 passed** (7s)
- **Startup smoke**: **3/3 passed** (14s)
- **Firestore emulator (`npm run test:emulator`)**: **6/6 passed** standalone (`127.0.0.1:8085`); timed out inside combined `run-full-regression.mjs` (28s)
- **Historical POS UI (`tests/ui/canonical-pos.test.tsx`)**: **0/13 passed** (reported separately; non-blocking)

## 3. Independently Verified Cloud CI Evidence (Baseline `afed1f7448dacf79c38f82f8f0345bc3625dff69`)
- **GitHub Actions Run**: `48331722001` (Regression Job `148401747363`)
- **Mandatory Intelligence & Growth Acceptance**: **562/562 passed** (0 failed, 0 skipped)
  - Node: **498/498**
  - Vitest: **49/49**
  - Firestore emulator: **6/6** (13s)
  - Retained UI: **6/6**
  - Startup: **3/3**
  - TypeScript, production build, and browser credential scan: **Passed**
  - Production vulnerabilities: **0**
- **Historical POS UI**: **0/13** (separately reported; non-blocking)
- *Historical note*: Earlier Windows combined-runner `firestore` timeout (28s) is preserved as historical local-environment evidence; cloud Linux CI completed Firestore in 13s.

## 4. Final gap closure, 10 December 2026

Development started from `8df5bd726f6d63ed2676ed19a41c2249478d7893`, with `main` at `52468a16feac35578f782eb378880d875e2bce72`. The starting commit passed 509 Node, 49 Vitest, 6 Firestore, 7 retained UI, and 3 startup checks. Its typecheck, build, production audit and browser credential scan also passed. The 13 historical POS UI failures were outside the retained gate. [Exact-SHA baseline CI](https://github.com/baanusiv-ui/Localboostanalysis/actions/runs/48543844647)

- Growth Hub now provides read-only connection information and routes to Google, Meta, PBOS WhatsApp and Make setup. The three existing growth property addresses are edited in Settings & Connections through the outlet-scoped Growth API. Saving addresses does not authorize an account.
- Search Console and Bing return null metrics without provider evidence, including for outlets with legacy authorization flags. A regression exercises all 19 discipline destinations and their recommendations and availability labels. That coverage does not establish live metric attribution or freshness.
- Simultaneous Google token exchanges for the same OAuth grant share the provider request within an API process. Different grants remain isolated. Refresh errors carry bounded classifications without Google response text. The background GBP service retains its transaction check against stale credential writes.
- The two historical and one current-source secret-scan records identify one Firebase Web API key. **Blocked on owner evidence** for its Google Cloud API restrictions and for deployed Firebase Admin permissions to look up users for session revocation. The findings remain active. [Baseline Security CI](https://github.com/baanusiv-ui/Localboostanalysis/actions/runs/48543844605)
- Live Facebook, Instagram, GBP, GA4, Search Console and AIRouter acceptance requires the authorized environment. A read-only Make EU2 inspection found an active PBOS Social Automation scenario with a custom webhook and webhook response, no connection records and no executions returned by run history. The deployment's webhook binding and downstream execution remain unverified. PBOS WhatsApp webhook tests are synthetic. No customer-facing automation was executed. [Make EU2 scenario](https://eu2.make.com/1406750/scenarios/10258030)
- Meta exchange failures retain the original expiry, and known expired credentials are withheld from the persistent connection caller. An explicit system-user credential can still have no scheduled expiry and remains subject to revocation. Existing OAuth account mappings are preserved.
- Growth workspace reads, exports and AI draft generation verify the requested restaurant against the active organisation before using cached provider data. The discipline matrix identifies the source for each discipline and displays an evidence timestamp when one is recorded. It no longer supplies fixed readiness percentages for unaudited disciplines.
- Growth alert acknowledgements use the existing persistence adapter in a transaction. Tests exercise reload, retry and concurrent acknowledgement with separate organisation and outlet scope. The Scheduled Reports route opens the existing periodic analysis and history flow. Report Exports preserves the original download view. Periodic analysis can be run on demand. The server heartbeat does not run reports automatically.
- Open engineering acceptance includes a complete retained-module walkthrough, Tamil and English parity across existing surfaces, automatic report scheduling, and source and freshness checks with real provider records.

The connection-settings commit `dd67d775373f2db38d0b90b79ef3ecd648e0bfd2` passed 511 Node, 49 Vitest, 6 emulator, 8 retained UI and 3 startup checks, plus typecheck, build, browser credential scan and the production audit. [Connection settings CI](https://github.com/baanusiv-ui/Localboostanalysis/actions/runs/48547672971)

Merge and production approval remain open. Use the development tip's push-triggered Emulator and Security workflows for exact-SHA evidence.
