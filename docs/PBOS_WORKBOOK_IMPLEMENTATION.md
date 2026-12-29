# PBOS workbook implementation evidence

Baseline: protected main 3ef03c3. Scope: nine-workspace correction tracker; all live acceptance gates remain outstanding. No new database, paid service, external sends, auth policy changes or POS writes.

## First source tranche — Executive Dashboard and shared period logic

- M1-01/02: selected-period headline, full-width KPI and exception queue, two-column wide layout, single action queue. Responsive browser acceptance still required.
- M1-03: Today, Yesterday, 7 and 30 days using the same IST window for headline, charts and product demand; Today remains provisional. Yesterday participates in equal completed-period comparisons. Shared period logic also benefits M2 and M3.
- M1-06: rank validated POS gross posted product units in the selected period with reported-day coverage; no inferred net units or margin.
- M1-17/18/19/20: prioritized evidence queue, no duplicate candidate recommended-actions list, no stale-data sales-drop alert or claim of AI generation, sales KPI drill-downs, explicit incomplete/stale refresh wording.
- M1-22: regression tests for period windows, demand coverage and candidate UI. Local checks do not replace exact-commit CI or hosted acceptance.

Open after first tranche: range API, verified external data sources, approved finance/recipe/COGS projections and owner browser acceptance. Do not mark any workbook task Passed until its full criteria are verified.

## Second source tranche — M1-05 / M2-05 shared date-range coverage

- Owner AAL2-only read-only GET /api/candidate/pos-exchange/range?start=YYYY-MM-DD&end=YYYY-MM-DD, exact configured organization/outlet, 1–62 inclusive IST days, parameterized select of latest revision per day.
- Reuses daily snapshot validation; exposes only validated sales totals, gross product demand, economics and hours. Missing snapshots, invalid/oversized projections and failed requests remain distinct, never zero. Foreign or duplicate days fail closed. No new schema or auth policy.
- Executive, sales, Business Intelligence, Food Costing and weekly owner-report clients now share one range request per period instead of up to 61 daily requests. No silent fallback. Existing single-day diagnostic remains intact. Candidate data remains non-authoritative; live reconciliation and hosted acceptance are still outstanding.

## Third source tranche — M2-02 / M2-05 / M2-15 Business workspace

- Allowlisted period in Business deep links, shared scoped range between Performance and Sales, no repeated POS query when switching those tabs. Refresh and period/scope changes cancel obsolete requests and hide old results. Competitor/Growth tabs retain the selected period without inventing source evidence.
- Performance KPI drill-downs retain period when opening Sales. Sales daily rows open the selected-date read-only reconciliation; headline KPIs identify the last date in the selected window. No operational POS changes.
- Both views export **current-period daily aggregates** with source revision, publication timestamp, window, coverage and candidate/non-authoritative status. Recorded zeros stay numeric; failed/missing/invalid days stay blank. No credentials or customer information.
- Withhold business trend/anomaly claims on stale or failed exchange, even when dates appear complete. Hosted responsive and financial reconciliation still outstanding; no competitor/target/attribution contract invented.

## Fourth source tranche — M3-06 / M3-07 / M3-14 manual scenario controls

- Scenario food cost ×3 is computed independently of the entered selling price from explicit batch cost and positive sellable servings, rounded upward to integer paise. Empty costs, zero batch cost and zero/non-integer servings withhold the suggestion. It is not an approved POS price.
- Ingredient usage and purchase quantities accept compatible g/kg, ml/l or each; exact fractional input math rounds the combined batch upward once. Incompatible units, missing values and duplicate normalized ingredient names withhold the total.
- Optional prepared-ingredient allocation uses actual usable output after measured loss and compatible usage per serving. Shows whole portions, usable residual (not automatically waste), and allocation cost rounded upward. Final serving must include other ingredients once; no duplicate raw-input costs. The coffee quantity fixture (250 g powder + 1,250 ml water → 800 ml decoction; 30 ml per serving plus 70 ml milk and 5 g sugar) uses artificial test rates only. Its actual BOM, shelf-life, rate and price remain POS-authoritative and unverified here.
- No new ingredient/recipe projection, approved price, server draft or publishing path. Verified current POS recipe cost ×3 and selling prices stay explicitly unavailable pending the approved contract. Session/scope reuse does not expose an earlier owner's unsaved drafts. No actual menu/stock update.

## Fifth source tranche — M4-15 public menu truthfulness

- 26 Dec actual public read: /api/menu returns HTTP 200 application/json while body reports status/source unavailable, empty arrays and null sync time. HTTP reachability alone cannot certify the POS path.
- Fixed bounded, allowlisted storefront read: exact website public menu contract and outlet, capped response size, invalid/foreign/duplicate payloads unavailable, recorded zero only for valid status=ok and reported sync timestamp. Exposes only reported count/timestamp/state, not raw menu records.
- Same owner AAL2, no redirect/credentials forwarded, cache scope and no external writes. UI separates endpoint HTTP availability from semantic menu state and reported timestamp, older contracts explicitly unknown; live POS reconciliation remains outstanding. Website/POS production configuration untouched.

## Sixth source tranche — M4-04 / D10 public crawler evidence

- Manual Search Intelligence SEO check uses four fixed HTTPS paths, no redirects/credential forwarding, bounded UTF-8 reads, one-minute shared cache and the same scoped OWNER AAL2 gate.
- Reports literal named crawler root directives (not effective access), flags both Allow and Disallow root directives, reports supported simple sitemap URL count and two fixed landing paths' membership plus observed HTTP and X-Robots-Tag presence. No arbitrary URLs, raw web content or crawler impersonation.
- Missing, invalid, unsupported or unavailable evidence remains unknown, not zero. Review suggestions are conditional; no automatic policy changes, no claim of indexing, schema, ranking or AI citation verification. Actual hosted acceptance remains outstanding.

## M4-21 Digital Growth Index (partial, proposed advisory model)

Existing Growth Overview now reads fixed scoped OWNER AAL2 candidate source reports for identical adjacent 7-day periods (selected completed end date, default three days before IST today). Exact provider period document IDs for GSC impressions, GA4 sessions and Facebook post engagements; GBP selects the exact 14 scoped daily document IDs for the chosen windows, rather than the latest 30; all 14 unique daily rows are required. No extrapolation from query/page dimensions, incomplete dates, connection counts or sessions into attributed sales. M5 verified review growth contract not available and not fabricated.

Version digital-momentum-v1: five proposed equally weighted 20% components (search impressions, local impressions, Facebook post engagements, website sessions, new verified reviews). Each component = 50 + clamp(100 × (current−previous)/previous, −100, 100)/2, full index = weighted mean rounded to one decimal; previous zero is undefined. No reweighting of unavailable pillars, all five needed, retrieval no older than 14 days, same date periods. No overall score until M5 and actual provider periods are verified; partial comparisons remain visible with reasons and links to owning modules. This is a proposed relative momentum model, not a health score, competitor rank, ROI, or approved business target. No data writes, new provider, deployment or duplicated navigation.

## M4-08 directory citation and NAP observation (partial)

Read-only scoped OWNER AAL2 endpoint for four exact document IDs in existing intelligence_documents. Google reference is the verified outlet location; Apple Maps, Bing Maps and Justdial require separately approved dated manual listing observations, no generic web lookup or scraping. Capped payloads, strict public fields/HTTPS reference domains and scope; no auto-fetch or publishing. Missing/invalid/stale (>30 days) evidence is not a missing listing or zero consistency. Name/address compare only normalized case/spacing; phone compares standard Indian forms. Differences are a human review cue, not proof of incorrect data. No imported observations, paid service, schema or listing edits. Actual directory comparisons remain unverified.

## M4-04 / M4-16 static landing metadata (partial)

The existing fixed public search-readiness check additionally reads a bounded 512 KiB UTF-8 static HTML sample of the two existing landing paths. A non-executing HTML parser observes head canonical/hreflang links and inline JSON-LD script counts/parseability, reporting only allowlisted literal types at top level and one graph level. No raw page content or target URLs, script execution, redirects, new destinations, or credential forwarding. A base href, multiple/malformed references, unsupported/oversized HTML and missing tags stay distinguishable; no arbitrary URL requests. Static evidence is not rendered metadata, effective crawler access, reciprocal hreflang, indexing, structured-data validation or ranking. No website changes or hosted acceptance.

## M5-07 review cohort analytics (partial, D13 and M4-21)

The retained Reputation & Sentiment screen reads only two exact adjacent completed IST seven-day documents via scoped OWNER AAL2 GET /api/candidate/review-evidence. Original creation and stable-ID deduplication attestations, complete coverage, exact GBP location/source/period, post-period retrieval and freshness required; returned-only/empty exports without coverage do not establish zero. Counts reconcile 1–5 star distribution and replies as of each observation (not replies sent within the week). Median first reply delay is calculated only from verified first-reply history, not latest edit dates; zero denominators are undefined. No identities, text, raw reply history, raw source document or external writes are projected. M4-21 now uses the same reviewed cohort contract, not estimates; missing/partial data still blocks score. Actual source export had zero returned rows and did not prove full original-creation/dedup/first-reply history; source contract/import and hosted acceptance remain pending. M5 sentiment themes, review level ingestion/edit history, request tracking and reply posting remain separate blocked tasks.

## M5-15 neutral Google review QR and request evidence (partial, D12)

Owner AAL2 read-only projection of a verified existing GBP review link and a separate exact seven-day consent/dedup-attested request cohort. The public review URI is allowlisted to the independently observed Paanagam place ID; it is not a fallback when the actual import is missing, stale (>30 days), invalid or listing ownership unverified. Local QR preview only after fresh link verification, no contact, publishing, download tracking, incentives or review gating. Request cohort requires approved source, complete period coverage, consent and stable/cross-channel request-ID dedup, explicit three channels/status reconciliation, current observation within 14 days. No inference from a display, scan, click, or completed review, no customer IDs, request creation, send or mutation endpoint. Actual provider link verified separately; no approved request-tracking export, no actual import, no hosted acceptance.

## M5-02/03/04 daily loyalty evidence (partial)

Existing restricted POS daily loyalty exchange now projects the exact positive revision and allows one completed IST day within 90 days (blank retains latest reported day). OWNER AAL2 and fixed outlet scope unchanged; exact parameterized day, no fallback for missing selected day. The UI discloses the revision and single-day numerator/denominator, distinguishes stale latest from historical selection, and withholds rate at zero denominator. No cumulative unique-customer counts, campaigns or redemption rates without a verified eligible population and longitudinal publisher contract. Existing SQL proposal and independent POS publishing remain release gates; no production DDL, customer identities, rewards, messages or import.

Read-only POS source audit: protected backend main 145966eeb67cc8094617015dd8f4bea1afa51895 contains the restricted snapshot rehearsal but no loyalty_daily or returningCustomers/returning_customers publisher references were found. No actual POS loyalty records or publisher acceptance verified. Do not treat the new reader as operational.

## M5-09/M5-11 and M9 connection evidence (partial)

Actual Render public readiness 27 Dec 03:17 IST HTTP 200, WhatsApp inbox disabled. Previous public readiness used different env names from the actual callback and could not demonstrate a bound receiver. Public status now shares the actual isolated callback predicate and reports configuration only; the Connection Centre labels configured (and legacy ready) as Unverified. Customer Intelligence has a separate explicit scoped OWNER AAL2 GET diagnostic for the exact receiver binding, no inbox/message/identity retrieval, no service credentials returned, no write/send, no provider callback, no automatic probe. Binding verification is not proof of receipt, delivery, conversation workflow, consent or retention; the latter remain release gates. Retained SQL proposal is not installed here. Do not enable receiver or change POS/website credentials.

## M6-04/05/06: manual closed downtime intervals and cumulative meter evidence (partial)

Existing scoped append-only observations accept optional versioned exact closed IST minute intervals and manual equipment references, with duration matching the recorded downtime. Repeated and overlapping intervals union by manual reference and across recorded equipment only in the latest 100 observations; legacy durations cannot establish interval boundaries. This is not registered asset evidence or actual outlet outage/availability. Optional cumulative meter reading identity, counter cycle and observed IST minute preserve raw legacy observations; distinct monotonic same-cycle readings calculate observed interval delta, same-timestamp conflicts or counter decreases withhold consumption, no across-meter or cycle total. Actual asset/meter registry, readings, tariff, operating hours and aligned POS denominator not verified; no energy cost or efficiency calculated. No schema, production record or audit mutations, no deployment.

## M6-07/08/15: recorded observation follow-up (partial)

Within each existing facility workspace only, the latest 100 scoped manual open/failed observations produce deterministic review prompts for due/past-due dates and recorded failures, deduped by event ID, with exact record drill-down. Not a persistent task/alert queue or proof of an unresolved incident; distinct observations may refer to the same issue. No all-clear from an empty view, no automatic tasks or closure. Actual recurring schedule/shift/role, unique occurrence identity, append-only correction relationship and verified closure contract remain required.

## M7-01/02/03/06/09: independent evidence-first rule review (partial)

Distinct retained AI Advisor now explicitly reads only the scoped non-authoritative POS 14-day range and existing growth-index comparison, with existing OWNER AAL2 boundary, exact adjacent completed IST dates and strict growth recomputation. POS bill-count review requires all 14 valid daily revisions, publication after each calendar day ended and latest within 24 hours; not proof of shift closure. Provider rules require reported comparable counts (14-day freshness gate). Proposed deterministic decline threshold 15%, prior count at least 10, explicit source/range/count/revisions where supplied, actionable review and navigation; low volume, zero baseline, invalid or missing sources remain evidence checks, not all-clear or causal conclusions. No model invocation, forecast, identity payloads, action persistence, external send or price/stock/finance changes. M2 competitors, M3 authoritative costs, M6 observed operations, model and action lifecycle not evaluated. Actual hosted authenticated acceptance pending.

## M8-01/02/03/05/10/12: manual report library and explicit automation evidence (partial)

Existing retained Reports & Alerts separates report library and alert source directory. Weekly POS report reads only adjacent completed calendar days, excludes pre-day-end publications from metrics, includes per-day candidate source/revision/publication and reported/missing/unverified coverage in CSV, labels partial totals and unavailable independent refunds (not proof of closed shift). Weekly reviews reuse M5 strict cohort parser, exact dates, observed time, aggregate coverage and CSV (blank undefined/missing metrics, no identities). Monthly direct AI-brand report unavailable; no evidence fabricated. Alert directory links owning sources and explicitly does not claim unified persisted queue, deduplication, acknowledgement/closure or zero alerts. Automation Centre separates workflows, schedules, run history and recovery evidence states without fictitious rows, action controls, activation, sends or always-on claim. Existing monitors require actual registry reconciliation. No new retained navigation routes, schema or production writes. Persisted scheduling, alert lifecycle, workflow definitions, run history and hosted acceptance remain gates.

## M9-01/02/03: connection evidence and administration views (partial)

Existing Settings & Connections now distinguishes validated current stored provider reports (within 14 days), stale reports, absent stored evidence, unavailable read and unavailable data contracts. Reuse the existing scoped OWNER AAL2 Search Console/GA4 period parser (no live token probe), correct GA4 to Conversion Intelligence, and include reviewable citation observation, Maps rank, backlinks and real café media boundaries. Google login preview flag is configuration only; current owner AAL2 gate unchanged, no Google login or session binding claim. Reject inconsistent public readiness status/HTTP database flags; do not infer connection from feature enablement or missing imports. Separate Connections, Security, Preferences and existing Facilities backup/access history views; no unsupported profile editing, expanded permissions, backup run or production restore. Actual public Render readiness at 05:15 IST reports process up, database/retained ready, WhatsApp disabled, Google preview ready; no authentication acceptance. No data, DDL, provider or deployment changes.

M9 dependency evidence: npm production audit reported GHSA-fchq-xxfc-3c5m in transitive Hono 4.13.23 and three affected parent packages (four low, zero moderate/high/critical). Exact registry patch 4.13.26 satisfies existing Hono dependency ranges; only scoped override and Hono lock entry changed. Clean npm ci (ignore scripts) installed 4.13.26; production npm audit returned zero findings. This is dependency evidence, not a live penetration test or production deployment.

M9-07/08/10/12/14 source acceptance caveat: 103 local existing scoped API, membership, runtime, Google proof, facility archive and responsive invariant checks, plus 13 focused UI tests pass on installed pinned lock. No live broker/role/grant, authenticated scope, archived-file recovery or section history was read or changed; the facilities backup GET records an audit event and is not an inert readiness probe. Older PRs #112–122 remain open/unmerged. Their topics have overlapping retained source for #114 energy, #115 stored search/GA4, #116 advisory, #117 loyalty, #118 website, #119 text drafts, #120 reports, #121 WhatsApp, #122 facilities backup; #112 CCTV and #113 authoritative POS evidence remain independently gated. No old branch merged, closed or deleted merely because overlapping logic exists; exact equivalence/remaining differences still require review.

## M4-14/D07: exact proposed Google Business Profile campaign evidence (partial)

Actual authorized GA4 property 558347354 field discovery confirms session manual source, medium, campaign name and sessions. 19–25 Dec 2026 exact filter google / organic / gbp_valayapatty returned zero rows at 27 Dec 05:47 IST; returned rows only, sessions non-additive, no verified zero or active link. Actual earlier GBP website URL untagged. Proposed fixed localized URL https://96degree.co.in/ta?utm_source=google&utm_medium=organic&utm_campaign=gbp_valayapatty; read-only HTTP HEAD root returns 307 preserving all query parameters to /ta, /ta returns HTTP 200. Not proof of GA4 receipt, actual listing link or GBP origin. Existing scoped OWNER AAL2 conversion-dimensions route gains independent fixed campaign document schema with exact proposed tag, all other labels rejected, duplicate rejected, one returned aggregate or empty (missing ≠ zero), no identities. Existing Conversion Intelligence displays proposal as non-clickable text and exact stored aggregate status; no provider edit or automatic tracking activation. Owner approval of tag, actual listing URL evidence and consent-aware receipt remain gates. No production import or rollout.

## Source continuation from 5a0ab1f · [PR #159](https://github.com/baanusiv-ui/Localboostanalysis/pull/159)

Read the nine tracker tabs (24 + 16 + 15 + 21 + 15 + 16 + 12 + 13 + 15 = 147 rows). The table records incremental source coverage only. All listed tasks remain partial. Other rows retain their prior status and were not recertified. No hosted acceptance, provider import, deployment or production change.

| Tracker | Existing functionality | Source correction | Remaining evidence or work |
|---|---|---|---|
| M1-04, M1-06 | IST daily sales, dashboard and demand | Reject coerced nulls, reconcile daily POS replacement revisions and withhold tied demand revisions | Check live daily coverage and KPI drill-downs |
| M2-03, M2-15 | Daily CSV and period analysis | Match export revision to KPI deduplication, omit ambiguous provenance | Targets, competitor comparison and authoritative POS reconciliation |
| M3-05, M3-09 | Recorded FIFO, BOM readiness and ×3 scenario | Share latest-day selection across item economics and gross demand | POS recipe versions, ingredient prices and semi-finished yields |
| M4-03, M4-19, M4-20, M4-21 | Validated Search Console aggregates, GBP clicks, citation checks and five-pillar index | Explicit query intent and review filter, matched Maps observations, reviewed link presence and distinct hosts, reject impossible GBP retrieval times | Reviewed snapshots, competitor keyword source, independent authority data, directory verification, crawler coverage, event attribution and monthly AI observations |
| M5-06, M5-12 | Verified original review cohorts | Show unanswered and low-rating counts separately | Verified cohort feed, sentiment, loyalty and inbox acceptance |
| M6-05 | Cumulative same-cycle readings | Show elapsed hours and flag readings over 30 days old | Maintenance, compliance, tariff and SmartConnect evidence |
| M7-02, M7-06 | Rule-based POS advice | Reject non-daily and foreign-provider rows | Model approval, structured action persistence and lifecycle |
| M8-03 | Weekly review CSV | Include outstanding replies and 1–2 star counts with unavailable values blank, add loading feedback | Scheduled runs, alert handling, retries and delivery verification |
| M9-02, M9-03 | Connection diagnostics | Route both manual observation entries to Local Intelligence with unverified status | Independent connection verification, restore tests and audit history |

### Read-only evidence boundary

Source commits [3e6332b](https://github.com/baanusiv-ui/Localboostanalysis/commit/3e6332b5e5ec45acd5190a08f8731c0224af3e31) and [805d956](https://github.com/baanusiv-ui/Localboostanalysis/commit/805d95632f3845efe3efa70150d71688b74e30b3). The existing scoped OWNER AAL2 search router reads only the reviewed-local-observations:v1 document in pbosSeoGeoReports. No writer is included. A trusted reviewer must attest timestamps and public links before ingestion. Comparisons require identical point, device, query, language, competitor and depth. Null rank means outside the observed range. Distinct hosts are descriptive and cannot establish authority. The 30-day historical warning is an advisory display rule.

### Changed paths

- src/components/business/SupabaseUnitEconomics.tsx
- src/components/executive/CandidateReviewReport.tsx
- src/components/intelligence/CandidateGbpPerformance.tsx
- src/components/intelligence/CandidateReviewEvidence.tsx
- src/components/intelligence/EnergyIntelligence.tsx
- src/components/intelligence/LocalObservations.tsx
- src/components/intelligence/SearchDimensionEvidence.tsx
- src/components/settings/ConnectionCentre.tsx
- src/lib/candidateAdvisor.ts
- src/lib/candidateDemand.ts
- src/lib/candidateSalesExport.ts
- src/lib/executiveDashboard.ts
- src/lib/posSummaryDedup.ts
- src/services/candidate-search-router.mjs
- src/services/growth-index-evidence.mjs
- src/services/local-observations.mjs
- src/services/search-dimension-evidence.mjs
- tests/candidate-advisor.test.ts
- tests/candidate-demand.test.ts
- tests/candidate-sales-export.test.ts
- tests/candidate-search-router.test.ts
- tests/local-observations.test.ts
- tests/ui/connection-centre.test.tsx
- docs/PBOS_WORKBOOK_IMPLEMENTATION.md

### Verification

[GitHub regression run 52092193080](https://github.com/baanusiv-ui/Localboostanalysis/actions/runs/52092193080) passed for source 805d956. The recorded phases passed 788 Node, 49 Vitest, 12 Firestore, 185 UI and 3 startup tests, with no skips. TypeScript (repository lint), production build, Firestore rules, dependency gate, heatmap parity and public asset checks passed. Candidate, schema isolation, owner broker, inventory and secret checks passed. Graphify was neutral.

Local checks included 95 focused tests and a subsequent eight-test search router run with overlapping coverage. The candidate build passed after installing the separate runtime lockfile. Root npm audit returned zero advisories. A local Chromium fixture using candidate CSS showed no document overflow in the two changed search and local evidence panels with missing reports at 360×800, 768×1024, 1024×768 and 1440×900. Full signed-in viewport and live provider acceptance remain unverified.

The documentation commit and eventual protected merge have separate SHAs. Check [PR #159 checks](https://github.com/baanusiv-ui/Localboostanalysis/pull/159/checks) and the merge commit's main runs for final status. This report does not certify hosted acceptance.

## [PR #160](https://github.com/baanusiv-ui/Localboostanalysis/pull/160) · search and competitor evidence

Baseline 29cfc7b. Initial audit commit 68d78e0. Source progress only. The sheet and live acceptance remain unchanged.

- M4-04, M4-16 · Extended the two-page static sample to include /ta/menu and /hi/menu. Added literal crawler prefix observations, scoped-header uncertainty and general robots conflict flags. The existing owner AAL2 endpoint, manual redirects, byte limits and cache remain in place. Real rendered-page, performance, accessibility, indexing and reciprocal link checks remain open.
- M4-05 · The AEO view now reports static FAQPage mainEntity findings by ordinal, including missing answers, duplicates and invalid questions. Raw questions and answers stay server-side. Visible text, human clarity and actual answer engine appearances remain unverified.
- M2-09, M2-10, M4-19 · Replaced the competitor placeholder with an on-demand comparison of reviewed Maps rows. The existing v1 document accepts locationId, competitorPlaceId and evidenceRef together. The outlet must match the fixed GBP location. Legacy observations remain separate. References require independent reviewer verification. No listing discovery, live rank lookup or competitor sales inference.
- M4-20 · Existing reviewed link observations now expose public source paths and optional linkType, relevance and evidenceRef. Compare latest presence with the previous check. A first observation cannot establish a gain. Authoritative link coverage and review of the underlying sources remain open.

Changed files under src/services include candidate-landing-evidence.mjs, candidate-search-readiness.mjs, landing-contract.mjs and local-observations.mjs. UI changes cover RetainedSections.tsx and intelligence/{CandidateSearchEvidence,SearchReadinessEvidence,LocalObservations}.tsx. Tests cover candidate-landing-evidence, candidate-storefront, local-observations, UI search-readiness and UI local-observations.

Local verification passed 10 storefront/landing tests and six local observation tests. Focused search and FAQ UI checks passed. Candidate build passed with a chunk-size warning. See the [exact PR checks](https://github.com/baanusiv-ui/Localboostanalysis/pull/160/checks) for final regression and build results. No live imports, migrations, provider writes or hosted acceptance.

Follow-up on d350226 · Preserve general noindex beside parameterized X-Robots-Tag directives while withholding crawler-scoped tokens. Eleven focused backend tests passed after the fix. Five navigation and local evidence UI tests passed. Chromium fixtures for populated search, FAQ and competitor views had no document overflow at 360×800, 768×1024, 1024×768 and 1440×900. These checks did not use hosted pages.

## [PR #161](https://github.com/baanusiv-ui/Localboostanalysis/pull/161) · D15 and blocked source contracts

Started at protected main cd73c10. Initial contract commit [bdcb2ff](https://github.com/baanusiv-ui/Localboostanalysis/commit/bdcb2ff9a5d0f33bca194ca8b6535c345c92f21c). The read-only review of 147 rows found 40 data-contract blocks and 12 release gates. Five overlap prior changes and three concern restricted authentication work. The remaining 44 rows have incremental source work. Partial means a source boundary, projection, calculation or preview is implemented. No provider approval, active writer, hosted acceptance or production data is implied.

### D15 observation contract

The existing OWNER AAL2 search router reads exactly two adjacent IST months via GET /api/candidate/search-evidence/brand-observations?month=YYYY-MM. Source documents are stored under pbosSeoGeoReports with IDs brand-observations:v1:YYYY-MM. An approved upstream reviewer must supply the complete planned set including missing samples. The app validates references and dates, but cannot independently attest approval or completeness. No engine is queried. No automated run is enabled.

Each scoped v1 document records organizationId, outletId, source reviewed_manual_observation, month, setId, approvalRef, approvedAt, reviewedAt and 1–100 samples. Each sample records queryId, query, language, engine, model, version, geography and state. Missing rows have no observations. Blocked and no_result rows require a date and evidence reference without citations. Mentioned and not_mentioned answers require observedAt, evidenceRef and a list of up to ten public HTTPS citations with no query or fragment. Timestamps are canonical UTC ISO strings. The first-party approval and review timestamps bound the observations. See tests/brand-observations.test.ts for exact lowercase states and examples.

Search Intelligence → GEO displays evidence per sample. Reports & Alerts provides the comparison as JSON. Differences sum changes in binary mention status over matched answers only. Matching includes the query text and ID, set, geography, language, engine, model and version. No matches means unavailable. No percentage of global visibility is inferred. Recommendations remain in M7 and schedule previews in M8.

### Other read-only projections

GET /api/candidate/approved-evidence/:kind uses the retained runtime and fixed collection map in src/services/approved-router.mjs. Only the matching OWNER AAL2 scope may read approved:v1:<kind>. Upstream producers must supply schemaVersion 1, organizationId, outletId, kind, source, approvalRef and canonical UTC observedAt with the fields validated in approved-metrics.mjs, approved-operations.mjs or approved-workflows.mjs. Each read is capped at 256 KiB. No general document endpoint or write path is included. Snapshot views have their own dates. Stale rows are withheld after five minutes for footfall, fifteen minutes for inbox and 24 hours otherwise. These are provisional display limits. The existing candidate POS exchange does not become authoritative. Each new source requires independent review of its producer, period coverage and approval evidence.

The disabled scheduler uses Monday for weekly and the first day for monthly previews. The retry proposal is exponential in minutes with up to three retries. It cannot initiate work. The 35-day forecast uses four matching weekdays per prediction, reserving the last week for a separate historical error check. Recipe values use integer paise and round each allocated input to nearest paise. No POS price changes. The facilities rehearsal uses an isolated in-memory map, compares SHA-256 digests and discards the map. Recovery point is limited to the export timestamp. Full database RPO/RTO has not been measured. No restore to an existing store is permitted by this interface.

| Task | Source status / kind | Evidence added or preserved | Remaining dependency |
|---|---|---|---|
| M1-07 | Partial · finance | Gross and margin withheld without complete FIFO | Closed POS period and reconciled post-refund COGS |
| M1-08 | Partial · finance | Signed expense reversals and conditional net result | Full signed POS expense ledger projection |
| M1-15 | Partial · footfall | Hourly entry and exit reconciliation | Private device attestation, no live counts |
| M1-16 | Partial · reputation / inbox | Review themes and conversation state lookups | Reviewed GBP sample and independent PBOS inbox feed |
| M2-06 | Partial · finance | Signed expenses and profit with complete coverage | Cash movement classification and reconciled finance export |
| M2-09 | Prior source | PR 160 competitor identity interface | Approved register |
| M2-10 | Prior source | PR 160 comparable Maps observations | Additional competitive price and keyword evidence |
| M2-12 | Partial · targets | Approved baseline to target change by metric | Approved target versions and period coverage |
| M2-13 | Partial · acquisition | POS matched outcome and spend projection | Deduplicated conversion and campaign joins |
| M2-14 | Partial · forecast | 35 contiguous days and seven-day holdout error | Authoritative closed net sales and seasonal review |
| M3-02 | Partial · recipes | Paise, purchase quantity, dated price and compatible units | POS master extraction and current price sign-off |
| M3-03 | Partial · recipes | Version, approval, yield, missing inputs and cycle checks | Approved recipe snapshots |
| M3-04 | Partial · recipes | Intermediate batch conversion and proportional usage | Measured batch yields |
| M3-08 | Partial · contribution | Net item revenue less COGS and other variable costs | Item-level refund and cost attribution |
| M3-11 | Partial · handoff | Validates concept through SOP and owner decisions | Persistent POS workflow and trial capture |
| M3-12 | Partial · preview | Local tab-separated extraction, conflict and allergen preview | Approved PDF/XLSX extraction and POS ID matching |
| M3-13 | Partial · handoff | Owner transition and POS receipt validation only | Encrypted POS master, separate key and handoff execution |
| M4-06 | Partial · D15 | Matched monthly observations, GEO detail and M8 download | Owner-approved set, reviewed manual evidence and history |
| M4-10 | Partial · instagram | Dated account reach, impressions and interactions | Approved account read and refresh |
| M4-12 | Partial · calendar | Deduplication, approval and publication receipt checks | Approved publishing service disabled |
| M4-13 | Partial · acquisition | Matched session denominator and converting sessions | Event dictionary, consent and funnel source |
| M4-14 | Partial · acquisition | CAC and ROAS only with matched outcomes and spend | Campaign mapping, verified UTM and call/WhatsApp events |
| M4-19 | Prior source | PR 160 location-specific observations | Approved location evidence |
| M4-20 | Prior source | PR 160 reviewed backlink history | Reviewed referring URLs and independent source |
| M5-03 | Partial · cohorts | Returning share with deduplicated period denominator | Privacy-reviewed POS cohorts |
| M5-05 | Partial · cohorts | Frequency threshold, new, returning and opt-in segments | Aggregate approvals, no list delivery |
| M5-06 | Prior source | PR 159 review cohort evidence | Stable provider history and ingestion approval |
| M5-07 | Partial · reputation | Star histogram and reviewed theme/sentiment including uncertain | Human-reviewed classification and sample coverage |
| M5-08 | Partial · reputation | Review reply status and posted receipt checks | Draft editor, owner approval and provider permissions |
| M5-10 | Partial · inbox | Unread, role assignment, consent and delivery receipt display | Independent conversation persistence and permitted replies |
| M5-15 | Partial · requests | Optional consent manifest and cross-channel dedup against totals | Verified link and compliant request records |
| M6-02 | Partial · assets | Unique equipment, zone, model, warranty and service interval | Asset owner register |
| M6-03 | Partial · assets | Service due and overdue calculations | Usage schedules, checklist and work-order history |
| M6-09 | Partial · licences | Expiry warnings and inspection corrective references | Verified inspection and issue records |
| M6-10 | Partial · licences | Opaque references only | Private document access and attachment policy |
| M6-11 | Partial · footfall | Aggregate projection and scoped adapter queue isolation | Private persistence and end-to-end operator approval |
| M6-12 | Partial · footfall | HTTPS, no redirects and exact outlet in adapter | Private network and device-only credentials unverified |
| M6-13 | Partial · footfall | Hourly sums, opening balance, occupancy and camera summary | Five-minute scoped device feed |
| M7-04 | Partial · adapter | Injected zero-budget provider boundary and timeout | No configured or invoked live model |
| M7-05 | Partial · adapter | Allowlisted action, confidence, priority, reason, limitations and known evidence | Approved provider and owner review integration |
| M7-07 | Partial · forecast | Weekday model, assumptions and historical error | Approved history and scenario assumptions |
| M7-08 | Partial · actions | Review, accept/reject, assign, due and completion transition checks | Persistent owner actions and audit writer |
| M8-04 | Partial · workflows | Approved internal schedule projection, preview and last run | Runner, storage and delivery disabled |
| M8-06 | Partial · alerts | Alert state transitions, actor, reason and due escalation | Persistent queue and audited mutations |
| M8-07 | Partial · workflows | Five disabled named definitions with dependencies | Registry persistence and activation policy |
| M8-08 | Partial · workflows | IST slot calculations and elapsed-slot detection | Trusted trigger runner and release approval |
| M8-09 | Partial · workflows | Run outcome validation, bounded retry preview and error omission | Durable run store and idempotent executor |
| M9-04 | Unchanged | Existing Google policy retained | Auth changes excluded, live proof required |
| M9-05 | Unchanged | Existing broker retained | Independent release and role review |
| M9-06 | Unchanged | Existing login and MFA retained | Live owner sign-in acceptance outside scope |
| M9-09 | Partial · outlet | Complete week, IST, INR and hours validation | Approved outlet profile and POS change process |
| M9-11 | Partial · replay | Disposable in-memory facilities replay with count and SHA-256 comparison | Database restore rehearsal, RLS, role grants and measured RPO/RTO |

### Verification and files

Local targeted run passed 32 backend tests including route scope/authorization, D15 sample identity, costing, finance, workflow events, recovery and SmartConnect isolation. The earlier focused UI run passed 13 tests covering monthly reports, navigation, stale and missing evidence. Candidate production build passed with a bundle size warning. Root npm audit reported no vulnerabilities. Chromium fixtures for a populated D15 panel, missing finance snapshot and opened recipe preview showed no horizontal document overflow at 360×800, 768×1024, 1024×768 and 1440×900. These fixture checks are not authenticated hosted acceptance. See [PR checks](https://github.com/baanusiv-ui/Localboostanalysis/pull/161/checks) for exact-head regression, TypeScript and build outcomes. No claim of individual task acceptance.

Changed paths including regression evidence

- docs/PBOS_WORKBOOK_IMPLEMENTATION.md
- server/services/smartConnectAdapter.ts
- src/components/RetainedSections.tsx
- src/components/business/RecipePreview.tsx
- src/components/business/SupabaseUnitEconomics.tsx
- src/components/executive/CandidateReportsWorkspace.tsx
- src/components/intelligence/ApprovedEvidence.tsx
- src/components/intelligence/BrandObservations.tsx
- src/components/intelligence/CandidateSearchEvidence.tsx
- src/components/intelligence/FacilitiesBackup.tsx
- src/lib/facilityArchive.ts
- src/lib/recipePreview.ts
- src/services/approved-metrics.mjs
- src/services/approved-operations.mjs
- src/services/approved-router.mjs
- src/services/approved-workflows.mjs
- src/services/brand-observations.mjs
- src/services/candidate-facilities-router.mjs
- src/services/candidate-search-router.mjs
- src/services/facility-validation.mjs
- src/services/review-request-evidence.mjs
- supabase-runtime/launch.mjs
- tests/approved-evidence.test.ts
- tests/brand-observations.test.ts
- tests/candidate-facilities-router.test.ts
- tests/candidate-review-request.test.ts
- tests/smartconnect-pbos-integration.test.ts
- tests/ui/approved-evidence.test.tsx

### Owner authentication follow-up · [PR #162](https://github.com/baanusiv-ui/Localboostanalysis/pull/162)

Baseline #161 at af49993cd6549fa9b7e01eb6fd04b8c3a2087c21. Implementation 43735bcd0c1356b82f97b11286528798e64a7eec plus the standalone recovery and logout follow-up in the same PR. Reconstructed from the reported Studio behavior. The original Studio diff was unavailable. This supersedes earlier “unchanged” entries for this scope only.

| Tracker | Existing and added source | Status and remaining evidence |
| --- | --- | --- |
| M9-04 | Retained separate Google proof and opening-owner guards. Added setup-only AAL1 evidence checks using verified claims, current user, session and active Google-linked owner membership. | Partial. A linked identity alone does not prove a fresh Google sign-in. Google-only policy activation and live proof remain unverified. |
| M9-05 | Reused the existing broker evidence read. Missing evidence or database failure denies setup. | Interface implemented. Private SQL review, backup/restore, least-privilege execute grant and independent release outstanding. No SQL applied. |
| M9-06 | Pinned root SDK 2.120.0 to match runtime, synchronized npm and Bun locks. Candidate development serves static assets and API on one port. Added first setup, pending verification or explicit fresh QR and verified-factor precedence without unenrollment. | Source implemented. Requires configured candidate runtime, same-origin eligibility API including for standalone setup, approved provider callbacks, TOTP support and real owner browser checks. |
| M9-07 | Preserved server OWNER/AAL2 guard. Session returns organization and outlet. All retained modules stay unmounted until the exact scoped decision succeeds. | Candidate gate implemented. Hosted cross-account and direct API acceptance outstanding. |
| M9-08 | Refresh after challenge, check renewed AAL2 and reauthorize. Invalidate on auth events, expiry and logout. Recheck on focus and every minute. Clear setup state and local session keys on logout. | Source implemented for candidate sessions. Provider-side revocation, recovery links, token rotation, lost verified device and multi-tab live tests outstanding. Local clearing cannot certify remote revocation. |

Changed source includes package.json, package-lock.json, bun.lock, scripts/dev-entry.mjs, src/supabase-candidate.tsx and supabase-runtime/{launch,server,enrollment-eligibility,factor-setup,owner-enrolment}.mjs plus owner-enrolment/index.html. New regressions in tests/owner-setup.test.ts and tests/ui/owner-setup.test.tsx.

Local evidence includes 54 passing backend checks, 6 existing MFA and 9 new UI passes, TypeScript, candidate and standalone builds, both isolation graphs and zero npm audit findings. See [PR checks](https://github.com/baanusiv-ui/Localboostanalysis/pull/162/checks) for final revision regression, production build and security results. No deployment, hosted acceptance, credential changes or workbook edits.

PR #162 review follow-up (M9-05/06/07) adds supabase-runtime/owner-setup-host.mjs and updates docs/OWNER_ENROLMENT.md. A separate same-origin server exposes setup without business routes. A startup privilege probe gates setup independently of verified-owner access. All six focused backend cases passed, including the two additional host and missing-prerequisite checks. Revision a79530c3a86b6519d83f7c182d236ab481cbba3d passed [1,075 regression checks](https://github.com/baanusiv-ui/Localboostanalysis/actions/runs/52122918921) before this follow-up. The new host is unlaunched and the database prerequisite remains deferred.

## Nine-workspace restructure after PR #162

Protected main `b52bd9b1ece1178d443eb2723d17e8242db91dab`, existing branch `claude/pbos-executive-dashboard`. The [master tracker](https://docs.google.com/spreadsheets/d/11PaV0A25eILjcrkGLOT-l8jSEx3pX2IP-BRQkmyvaOc/edit) was read across M1–M9. The 147 rows below describe only this change set. A source mapping means partial work. An unchanged row retains the previous evidence and any outstanding blockers. No spreadsheet status was changed.

### Implementation boundaries

- **Navigation and layout** — `src/services/section-names.mjs` supplies the active collection allowlist and workspace definitions. `src/lib/candidateNavigation.ts` resolves permitted destinations and nested views. `CandidateNavigation`, `RetainedSections`, `CandidateSearchEvidence`, `ConnectionCentre`, `CandidateReportsWorkspace` and `supabase-candidate.css` use the existing candidate shell. Mobile navigation applies through 800 CSS pixels. Growth Overview belongs to Digital Growth. Server authorization still requires the existing authenticated, scoped owner session.
- **Shared POS window and stale reads** — `CandidatePeriodToolbar` wraps the existing DateRangeControl in Executive, Business, Sales and Food Costing. Business and Sales share one range. Food Costing reuses the range hook. Executive polling checks scope, revision, token provider and period. Snapshot, cohort, weekly and manual date contracts retain their own windows. No POS writes or changes to inventory, approved prices or ×3 pricing.
- **Snapshot ownership and expiry** — `ApprovedEvidence` reads on demand from the existing approved route. The registry assigns each of 19 kinds to one destination. The dashboard retains the closed-profit snapshot. Only Business owns targets and forecasts. Reading a stored record does not connect an upstream system.
- **Private footfall projection** — `approved-router.mjs` returns only validated hourly counts alongside sanitized summary lines. The CCTV tab uses ChartCard, a table and meters. After five minutes the counts expire. No device URL, camera credentials, video, private network configuration or device write is added.
- **Append-only observation corrections** — `CandidateFacilities`, `facility-validation.mjs` and `candidate-facilities-router.mjs` use the existing scoped event table. An edit appends a new observation referencing the original. The same parent yields the same successor ID. Identical retries succeed, concurrent different corrections conflict, and foreign or absent parents cannot be corrected. Current summaries exclude superseded rows within the latest 100 returned events. History is bounded and retains prior versions. No schema was applied. Deploy compatible readers before relying on corrected totals.
- **Read-only automation views** — The approved workflow projection separates schedule previews, runs, failed-run review and internal events. No scheduler, automatic retries, provider writes or dispatch was enabled.
- **Local regression only** — Navigation and history, approved evidence UI and router, facilities UI and router tests cover the changes. Remaining acceptance requires owner MFA, real tenant isolation, complete live contracts, private SmartConnect freshness, authorized correction and encrypted restore rehearsals, POS reconciliation and device checks. Legacy Firebase remains isolated.

### Row-level index

| ID | Tracker task | Source coverage in this revision |
| --- | --- | --- |
| M1-01 | Executive homepage | Navigation and layout |
| M1-02 | Responsive visibility | Navigation and layout |
| M1-03 | Date periods | Shared POS window and stale reads |
| M1-04 | Sales reconciliation | Unchanged |
| M1-05 | Range API and refresh | Shared POS window and stale reads |
| M1-06 | Product demand | Unchanged |
| M1-07 | BOM/FIFO and gross profit | Unchanged |
| M1-08 | Expenses and net profit | Snapshot ownership and expiry |
| M1-09 | Customer loyalty | Unchanged |
| M1-10 | Google Business Profile | Unchanged |
| M1-11 | Facebook and Instagram | Unchanged |
| M1-12 | Search and conversion | Unchanged |
| M1-13 | Website availability | Unchanged |
| M1-14 | Equipment and energy | Unchanged |
| M1-15 | Actual footfall | Snapshot ownership and expiry |
| M1-16 | Reputation and WhatsApp | Snapshot ownership and expiry |
| M1-17 | Alerts and actions | Unchanged |
| M1-18 | Health score and AI | Unchanged |
| M1-19 | KPI drill-downs | Navigation and layout |
| M1-20 | Freshness and errors | Shared POS window and stale reads |
| M1-21 | Authority and access | Unchanged |
| M1-22 | Regression tests | Local regression only |
| M1-23 | Live acceptance | Unchanged |
| M1-24 | Main and deploy | Unchanged |
| M2-01 | Workspace layout | Navigation and layout |
| M2-02 | Routes and filters | Navigation and layout · Shared POS window and stale reads |
| M2-03 | Reconcile POS sales | Unchanged |
| M2-04 | Daily and hourly analysis | Unchanged |
| M2-05 | Range queries | Shared POS window and stale reads |
| M2-06 | Profit and expense analysis | Unchanged |
| M2-07 | Product and category mix | Unchanged |
| M2-08 | Anomaly and comparison logic | Unchanged |
| M2-09 | Competitor register | Unchanged |
| M2-10 | Comparison engine | Unchanged |
| M2-11 | Market actions | Unchanged |
| M2-12 | Targets and progress | Snapshot ownership and expiry |
| M2-13 | Growth attribution | Unchanged |
| M2-14 | Forecasting | Snapshot ownership and expiry |
| M2-15 | Drill-down and export | Shared POS window and stale reads |
| M2-16 | Module acceptance | Local regression only |
| M3-01 | Three distinct views | Navigation and layout |
| M3-02 | Ingredient master & price | Unchanged |
| M3-03 | Recipe/BOM versions | Snapshot ownership and expiry |
| M3-04 | Semi-finished products | Unchanged |
| M3-05 | FIFO vs current food cost | Unchanged |
| M3-06 | Suggested price ×3 | Unchanged |
| M3-07 | Yield and wastage | Unchanged |
| M3-08 | Actual product contribution | Snapshot ownership and expiry |
| M3-09 | Demand and menu matrix | Shared POS window and stale reads |
| M3-10 | Menu action proposals | Unchanged |
| M3-11 | Draft workflow | Unchanged |
| M3-12 | Recipe import & validation | Unchanged |
| M3-13 | Approval and handoff | Snapshot ownership and expiry |
| M3-14 | Scenario and access tests | Local regression only |
| M3-15 | Module acceptance | Local regression only |
| M4-01 | Unique workspaces | Navigation and layout |
| M4-02 | Provider provenance | Unchanged |
| M4-03 | Search Console performance | Unchanged |
| M4-04 | Technical SEO audit | Unchanged |
| M4-05 | Answer engine readiness | Unchanged |
| M4-06 | Generative and AI visibility | Unchanged |
| M4-07 | GBP performance | Unchanged |
| M4-08 | Maps/listing quality | Unchanged |
| M4-09 | Facebook analytics | Unchanged |
| M4-10 | Instagram integration | Snapshot ownership and expiry |
| M4-11 | Content Studio | Unchanged |
| M4-12 | Calendar and publication | Snapshot ownership and expiry |
| M4-13 | GA4 traffic and funnel | Unchanged |
| M4-14 | Attribution and CAC | Snapshot ownership and expiry |
| M4-15 | Availability and menu sync | Unchanged |
| M4-16 | Performance and content changes | Unchanged |
| M4-17 | Connection and error handling | Snapshot ownership and expiry |
| M4-18 | Module acceptance | Local regression only |
| M4-19 | Geographic Google Maps ranking tracker | Unchanged |
| M4-20 | Local backlinks and authority | Unchanged |
| M4-21 | Evidence-based Digital Growth Index | Navigation and layout |
| M5-01 | Customer workspace | Navigation and layout |
| M5-02 | POS summary wiring | Unchanged |
| M5-03 | Retention analysis | Snapshot ownership and expiry |
| M5-04 | Rewards performance | Unchanged |
| M5-05 | Customer segmentation | Unchanged |
| M5-06 | Review data ingestion | Unchanged |
| M5-07 | Sentiment and themes | Snapshot ownership and expiry |
| M5-08 | Reply workflow | Unchanged |
| M5-09 | Independent PBOS inbox | Unchanged |
| M5-10 | Conversation workflow | Snapshot ownership and expiry |
| M5-11 | Consent and retention | Unchanged |
| M5-12 | Drill-down and alerts | Unchanged |
| M5-13 | Customer regressions | Local regression only |
| M5-14 | Module acceptance | Local regression only |
| M5-15 | Google review QR and request tracking | Unchanged |
| M6-01 | Operations workspace | Navigation and layout |
| M6-02 | Asset register | Snapshot ownership and expiry |
| M6-03 | Preventive maintenance | Unchanged |
| M6-04 | Breakdown and downtime | Append-only observation corrections |
| M6-05 | Meter entry and analysis | Append-only observation corrections |
| M6-06 | Operating efficiency | Unchanged |
| M6-07 | Opening/closing duties | Append-only observation corrections |
| M6-08 | Corrective actions | Append-only observation corrections |
| M6-09 | Licence and inspections | Snapshot ownership and expiry · Append-only observation corrections |
| M6-10 | Document access | Unchanged |
| M6-11 | SmartConnect recovery | Private footfall projection |
| M6-12 | Secure private connectivity | Private footfall projection |
| M6-13 | Footfall and occupancy | Private footfall projection |
| M6-14 | Entry/edit/history | Append-only observation corrections |
| M6-15 | Operations KPIs and alerts | Append-only observation corrections |
| M6-16 | Module acceptance | Local regression only |
| M7-01 | Independent advisor | Navigation and layout |
| M7-02 | Verified context | Unchanged |
| M7-03 | Rule-based baseline | Unchanged |
| M7-04 | Approved model integration | Unchanged |
| M7-05 | Structured response | Unchanged |
| M7-06 | Business recommendations | Unchanged |
| M7-07 | Forecast and scenario advice | Unchanged |
| M7-08 | Action plan lifecycle | Snapshot ownership and expiry |
| M7-09 | Approval boundary | Unchanged |
| M7-10 | Prompt and output security | Unchanged |
| M7-11 | Feedback and quality | Unchanged |
| M7-12 | Module acceptance | Local regression only |
| M8-01 | Distinct workflow and reporting views | Navigation and layout · Read-only automation views |
| M8-02 | Weekly POS report | Unchanged |
| M8-03 | Report library | Unchanged |
| M8-04 | Scheduled delivery | Unchanged |
| M8-05 | Unified alert queue | Read-only automation views |
| M8-06 | Alert lifecycle | Snapshot ownership and expiry · Read-only automation views |
| M8-07 | Workflow registry | Read-only automation views |
| M8-08 | Scheduler and trigger engine | Read-only automation views |
| M8-09 | Run history and retries | Read-only automation views |
| M8-10 | Approval and mutation gates | Unchanged |
| M8-11 | Existing monitor reconciliation | Unchanged |
| M8-12 | Failure and recovery | Read-only automation views |
| M8-13 | Module acceptance | Local regression only |
| M9-01 | One administration centre | Navigation and layout |
| M9-02 | Connection matrix | Unchanged |
| M9-03 | Diagnostics and actions | Unchanged |
| M9-04 | Google-only policy composition | Unchanged |
| M9-05 | Google broker release | Unchanged |
| M9-06 | Frontend authentication | Unchanged |
| M9-07 | Owner RBAC and scope | Navigation and layout |
| M9-08 | Session and credential lifecycle | Unchanged |
| M9-09 | Outlet settings | Snapshot ownership and expiry |
| M9-10 | Encrypted backup | Unchanged |
| M9-11 | Isolated restore | Unchanged |
| M9-12 | Access and change history | Append-only observation corrections |
| M9-13 | AI Studio/Render consistency | Unchanged |
| M9-14 | Historical PR reconciliation | Unchanged |
| M9-15 | Full system regression | Local regression only |

### Local verification boundaries

For M1-02/22, M6-11/13/16 and M9-07/15 the offline Chromium fixture mounted the retained components with a synthetic owner and intercepted requests. At 360×800, 768×1024, 1024×768 and 1440×900 the navigation matrix exercised nine workspace buttons, 21 destinations, 17 nested views, browser history and 19 unavailable snapshot actions per size. An additional desktop smoke pass clicked 210 eligible button instances. Fifteen button instances were disabled, lacked visible text or were no longer visible. These checks do not cover every control or authenticated success path. A source regression caught the missing responsive table wrapper in hourly traffic. After wrapping the table, the populated 24-hour fixture rendered 48 meters at all four sizes without page overflow.

The local denial matrix covered 40 router paths and 21 section names with five denied identities each (305 checks, zero database queries). It does not certify hosted authentication, every backend route or successful provider responses. The cloud browser occupies port 8085. Full regression uses a disposable copy with local emulator references changed to 18085, including the startup guard. No repository emulator configuration or hosted resource was changed.

## Supabase-only cutover from 3b2191b

- M9-13 and M9-14. PRs 163 and 164 reconcile the development branch and compatible histories. See PBOS_BRANCH_REVIEW_163.md for branch decisions. The legacy server, web and native clients, emulator tooling and deployment recipes are recoverable from Git at 3b2191b. Legacy-only features are retired pending approved equivalents.
- M9-04 through M9-08. Keep the Supabase owner broker, enrolment, MFA and session boundary. Development fails closed without explicit candidate mode. No alternate sign-in path.
- M9-10 and M9-11. Keep encrypted facilities export and verification. The legacy Firestore backup adapter is retired. Full hosted recovery remains unverified.
- M9-15. Use Node 24 and npm. Run npm ci in the root and supabase-runtime, then npm run lint, npm test, npm run build and node scripts/check-supabase-runtime-isolation.mjs. CI retains disposable PostgreSQL replay and broker checks. Earlier emulator and Bun instructions are historical.
- M6-11, M6-13 and M6-16. Keep SmartConnect private. No public ingestion route or polling was added. PBOS WhatsApp retains its independent callback parser and Supabase handling.

No historical SQL migration was edited. Live owner access, provider credentials, private outlet connectivity, production POS feeds, approved writes and recovery drills remain external acceptance work.

## WhatsApp reconciliation after the Supabase cutover

- M5-09 through M5-11. Customer Intelligence exposes a bounded signed inbox sample, masked contact search, human review and bilingual drafts. Changes of scope clear the sample and abort pending requests. Review acknowledgement requires a separate gate and exact evidence. Sending remains disabled. POS receipt coverage is read-only and grants no marketing consent.
- M5-13, M5-14 and M9-07. Fixture tests cover owner MFA, scope, stale reviews and consent boundaries. Hosted acceptance requires the approved binding, signed callback credentials, scoped SQL grants and review ledger. SQL files are proposals only.

- M5-09 through M5-11 and M9-02. Added disabled server configuration defaults and staged WACRM setup guidance in docs/integrations/wacrm-reuse.md. Live credentials, binding and delivery remain unverified.

- M5-09, M5-10, M5-11, M5-13, M9-02 and M9-07. Added dual-signature non-campaign routing with no keyword requirement in the existing PBOS callback. Retained direct mode, scoped binding, immutable event IDs and owner-only inbox. Hosted migration 20261228074004 limits runtime reads to three months. Live routing, physical deletion and delivery acceptance remain open.

## Priority 2 backend integrations

- M9-02, M9-07, M6-11 and M6-13. Administration checks the 19 approved reports in one scoped OWNER AAL2 read at GET /api/candidate/approved-evidence/status. Each result contains only kind, validation state and, for validated reports, observation time. The existing projections enforce freshness and private SmartConnect aggregate checks. Instagram reach evidence is independent of direct API access. Refresh to re-evaluate freshness.
- M5-02 through M5-04 and M5-13. The loyalty and receipt coverage readers distinguish an absent exchange relation from an empty day, disabled gate or failed read. No changes to POS authority or consent.
- Read-only hosted inventory at review time found six rehearsal snapshots, none authoritative or exportable, seven SEO documents and zero approved reports for the scoped outlet. Neither loyalty_daily nor customer_receipt_coverage_daily was installed. Approved publishers, private outlet connectivity, authorized exchange schema and authenticated live acceptance remain open. This change creates no records or grants.

## Priority 3 — owner sign-in and maintenance

- M9-04 through M9-08. The owner approved verified single-factor sign-in for PBOS, superseding the earlier mandatory MFA requirement. Password and OAuth login sessions require Supabase signature and online account verification, an eligible authentication method, an unexpired session and a separate PBOS database decision bound to that owner, session and outlet. This includes access to customer information and backups. Existing AAL2 sessions use the original broker. The application never upgrades an AAL1 claim.
- The shared owner policy applies to the active API, navigation and workspaces. A bare AAL1 claim is insufficient. Existing authenticator enrollment remains optional. POS and private device authentication are unchanged. The database prerequisite is supabase/operations-proposals/pbos-single-factor-owner.sql. Live browser sign-in and revocation checks require the corresponding application release.

## Direct WhatsApp customer service replies

- M5-09, M5-10, M5-11 and M5-13. Customer Intelligence supports composing, editing and explicitly approving a single reply to an eligible reviewed enquiry. A signed inbound timestamp bounds the service window. A review alone grants no sending or marketing permission.
- M9-02 and M9-07. Server credentials, verified owner and binding checks, customer preferences and one durable claim per event gate direct Meta transport. Acceptance by Meta does not establish delivery. Timeout, rejection and uncertain outcomes remain locked. See docs/integrations/wacrm-reuse.md and supabase/operations-proposals/whatsapp-dispatch.sql for release prerequisites.

### Valayapatty reply activation

M5-09, M5-10, M5-11, M5-13, M9-02 and M9-07 cover explicit signed reply permission, opt-out priority, a scoped preference view over the existing inbox, the customer instructions and relay authentication tests. The paired website change is baanusiv-ui/Paanagam-website-v2 PR #53. Live acceptance requires a real opt-in followed by a separate enquiry, owner approval and confirmation of delivery.
