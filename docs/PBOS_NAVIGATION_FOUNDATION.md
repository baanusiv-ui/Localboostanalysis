# PBOS navigation foundation

The retained Supabase shell now uses six groups from src/lib/candidateNavigation.ts, filtered against the server section allowlist. The existing mobile Home/Growth/Advisor/Alerts/More shortcuts remain. Desktop uses a collapsible sidebar; search includes aliases and the three real costing views.

Deep links use the current candidate HTML path with ?pbos=food-costing&view=engineering (other examples: ?pbos=compliance and ?pbos=sales). Unknown sections fall back to Home; invalid views fall back to Unit Economics. Authentication URL cleanup retains only validated navigation fields. Navigation does not grant access or change server-side MFA checks.

Business Intelligence links to the dedicated costing workspace rather than creating a second scenario editor. The costing workspace remains mounted within the authenticated scope after its first visit; hidden workspace requests are cancelled, and local drafts are cleared by unmount/auth scope change. Refresh/sign-out still discard unsaved state; explicit local plan export is retained. Existing exported plans do not include worksheet lines.

Only implemented destinations are linked. BOM readiness and historical FIFO are in Menu Engineering; the manual recipe worksheet is in Unit Economics; New Menu Lab is an unsaved concept editor. Separate automatic ingredient pricing, full saved recipe trials, licence registry, scheduled reports and other unavailable subviews must wait for their functional PRs. Other modules retain existing state behavior. No production migration or permission changes.

Integration: rebase pending PRs #112–#122 onto the reviewed navigation foundation; preserve their functional changes, add new registered destinations via the registry, and re-run exact-head CI. PR #113's periodic refresh must be conditional on active/authorized workspace; PR #112's CCTV section is already recognized when present in the server allowlist. Do not merge draft integration PRs or activate disabled adapters merely to expose navigation.
