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
