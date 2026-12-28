# Branch review following PR #163

At b52bd9b, 101 of 143 other branch tips were ancestors. PR #163 integrated the verified PBOS development branch at 81d0bc5. This review compares the remaining 41 heads against f9fa0e5, the same source tree as that merge. No branches were deleted.

History means a matching prior tree or an empty three-way result. Recovered means earlier feature work already has a current implementation and conflicts were resolved in favor of that implementation. Ported means selected functional changes adapted to the current architecture. Held histories stay separate. An ancestry merge does not imply deployment, schema approval or live acceptance.

| Branch | Reviewed tip | Decision | Resolution |
|---|---|---|---|
| `build/owner-enrolment-1186ba0d8371c16aa7258c99460ab309b74f2be8` | 085bcaa5600b | Held | Generated setup bundle, not source. Superseded by #162. |
| `build/owner-enrolment-77980814a33a261f2c7f41d75c057752f2663206` | ed6f3105c2e1 | Held | Generated setup bundle, not source. Superseded by #162. |
| `build/owner-enrolment-a122665f392d4b4b47538c0b4ec13dff8cb1d968` | 329a3c3b6efd | Held | Generated setup bundle, not source. Superseded by #162. |
| `feat/audit-export` | 0a7fe83124d2 | Recovered | #122. Preserve the encrypted backup and replay validation recovered in #128 and strengthened after it. |
| `feat/automation-preview` | 2e2be1000f58 | Recovered | #118. Keep the visible-only storefront monitor from #128, including teardown and menu evidence. |
| `feat/content-studio` | 8cbfaf88c9ae | Recovered | #119. Keep the Social workspace draft editor recovered in #128. |
| `feat/energy-intelligence` | bf116b83cffc | Recovered | #114. Keep the recovered #132 energy view with later interval and meter validation. |
| `feat/loyalty-aggregates` | c3b12128b768 | Recovered | #117. Keep the scoped exchange recovered in #132–134 and the later returning-customer denominator checks. |
| `feat/owner-advisor` | 02668c57e44e | Recovered | #116. Keep #132 briefing functionality and the newer independent Advisor instead of duplicating the executive dashboard. |
| `feat/pbos-architecture-restructuring` | 72ee295e6b40 | History | Historical tree reproduced at f844e6c6aa4e. Preserve later main edits. |
| `feat/pbos-connection-module-consolidation` | f693a3c36210 | History | Historical tree reproduced at 10be33ead16e. Preserve later main edits. |
| `feat/pbos-final-source-reconciliation` | fb81b107052e | History | Historical tree reproduced at 4221fa2db055. Preserve later main edits. |
| `feat/pbos-pg17-fixtures-loyalty-closure` | c745782488a4 | History | Historical tree reproduced at f2e502501bf7. Preserve later main edits. |
| `feat/pbos-recover-energy-loyalty-advisor` | 69d28a6c5158 | History | Historical tree reproduced at eeaae72652b7. Preserve later main edits. |
| `feat/pbos-remaining-module-closure` | 720275e8ba21 | History | Historical tree reproduced at c3eb661b8fbc. Preserve later main edits. |
| `feat/pbos-sql-release-gate` | 917441544a35 | History | Historical tree reproduced at 710b71f40857. Preserve later main edits. |
| `feat/refresh-pos-economics` | 70fbf3ec244b | Ported | #113. Port visible-only refresh and cancellation to the shared POS range hook. Preserve owner drafts. |
| `feat/reports-alerts` | 6b9ea6cda35d | Recovered | #120. Keep the weekly CSV from #128 and the newer report library and alert views. |
| `feat/reversible-google-owner-policy` | 6191f389c547 | History | Historical tree reproduced at 3ef03c393970. Preserve later main edits. |
| `feat/smartconnect-pbos-integration` | fea177e02226 | Held | Unrelated root with legacy project configuration. Scoped adapter already recovered in #99. |
| `feat/supabase-smartconnect` | a081f5987473 | Ported | #112. Merge bounded device response reads, scope checks and inactive proposal and fixtures. Keep the approved hourly view from #163. No second panel, polling, schema application or router mount. |
| `feat/supabase-wa-inbox` | 85ee5ace675d | Recovered | #121. Keep the isolated handler recovered in #128 and hardened in #135. No shared sender. |
| `feat/website-evidence` | c0b01c79e4c5 | Recovered | #115. Keep the storefront and dedicated Search and Conversion views, including #128 source recovery. |
| `feature/gbp-profile-writer` | 2c2b9a131f21 | Held | External GBP writes and WhatsApp approval conflict with the current independent sender and read-only scope. |
| `feature/pbos-business-intelligence` | fae2a669ccc0 | History | Historical tree reproduced at ffc99cc1f578. Preserve later main edits. |
| `fix/executive-mobile-trial-polish` | b3d64b21d247 | History | Historical tree reproduced at ca898c25d784. Preserve later main edits. |
| `fix/pbos-mfa-factor-discovery` | dcb3923c6641 | History | Historical tree reproduced at 96e201c7d37d. Preserve later main edits. |
| `fix/pbos-mobile-today-peak` | 71c420f80411 | History | Historical tree reproduced at cc174b28b54f. Preserve later main edits. |
| `fix/pbos-wiring-consolidation` | 3dc241cdff55 | Held | Archived wiring includes retired server paths and old identity policy. |
| `migration/supabase-foundation` | 0ca58026520c | Held | Old POS settings policy conflicts with the canonical migration ledger and POS authority. |
| `pbos-aistudio-frontend` | 1431cf35bc5d | History | Historical tree reproduced at ca2a881bf580. Preserve later main edits. |
| `pbos-integration-validation` | 10273931d8ed | Held | Legacy finance, rules and server changes are outside the Supabase app. |
| `pbos-ios-uiux-refinement` | 78d3632c8e87 | Held | Legacy UI and server superseded by the scoped retained shell. |
| `pbos-marketing-evidence-readiness` | c1f6a28bcee3 | History | Three-way merge produces the existing PBOS tree. |
| `pbos-phase4-handover` | 428e1ec877b6 | Held | Old emulator workflows and legacy server would restore retired dependencies. |
| `pbos-pos-export-consumer-rehearsal` | f4dc2a4cc1cd | History | Three-way merge produces the existing PBOS tree. |
| `pbos-pos-signed-export` | e9ff8c025d40 | Held | Legacy signed export and federation wiring. Keep current read-only exchange. |
| `pbos-reconcile-hosted-migration-ledger` | 35d458f1c1cc | History | Historical tree reproduced at 9f5cdd26297c. Preserve later main edits. |
| `pbos-report-make-evidence` | 27c3c544d188 | Held | Would restore a retired automation provider. |
| `pbos-retire-obsolete-whatsapp-phone` | 283f2c87b703 | Held | Conflicts with independent direct PBOS WhatsApp. |
| `pbos-web-v2-launch-campaign` | ea167a91bb7e | Ported | Keep the independent QR campaign handoff in Website Management. Use a no-referrer external link and preserve the stricter frame policy. |
