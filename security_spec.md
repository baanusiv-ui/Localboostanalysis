# LocalBoost Security Specification (Phase 0 TDD)

## 1. Core Data Invariants
1. **Single-Owner Verified Identity Gate**: Every read and write requires `request.auth != null`, `request.auth.token.email_verified == true`, and `request.auth.token.email == 'psivakumar1974@gmail.com'`.
2. **Relational Parent Ownership (`isRestaurantOwner`)**: No subcollection document under `/restaurants/{restaurantId}/...` can be read, created, updated, or deleted unless `/restaurants/{restaurantId}` exists and its `ownerUid == request.auth.uid`.
3. **Strict Schema & Key Whitelisting (`hasAll` + `hasOnly`)**: Every entity validator enforces exact allowed field names (`hasOnly`) and string/list volumetric upper bounds (`.size() <= MAX`), preventing shadow-field injection and Denial-of-Wallet payloads.
4. **Immutable Audit & Sync Ledgers**: `auditLogs`, `approvalEvents`, `aiRuns`, `posSyncLogs`, and `consultantMessages` disallow client-side `update` and `delete` (`allow update, delete: if false;`).
5. **Immutable Tenant Headers on Update**: Every mutable subcollection enforces `incoming().id == existing().id && incoming().restaurantId == existing().restaurantId && incoming().ownerUid == existing().ownerUid` plus `affectedKeys().hasOnly(...)`.
6. **Secure List Queries**: Every `allow list` rule validates `resource.data.ownerUid == request.auth.uid` (or `resource.data.uid == request.auth.uid` for `/users`) with zero `get()` calls inside `list`.

## 2. The "Dirty Dozen" Adversarial Payloads (Must Return `PERMISSION_DENIED`)
1. **Unverified Email Spoof**: `{ auth: { uid: "u1", email: "psivakumar1974@gmail.com", email_verified: false } }` writing to `/restaurants/1/launchPlans/1`.
2. **Unauthorized Account**: `{ auth: { uid: "u2", email: "attacker@example.com", email_verified: true } }` listing `/restaurants/1/growthGoals`.
3. **Cross-Tenant `ownerUid` Spoofing**: Creating `/restaurants/1/launchTasks/10` with `ownerUid: "someone_else"`.
4. **Orphaned Subcollection Write**: Creating `/restaurants/999999/growthGoals/1` where `/restaurants/999999` does not exist.
5. **Shadow Field Injection on LaunchTask**: Creating `/restaurants/1/launchTasks/11` with extra key `"isAdminBypass": true`.
6. **Invalid Enum on GrowthGoal**: Setting `metricType: "fake_metric"` or `horizon: "yearly"` on `/restaurants/1/growthGoals/2`.
7. **ID Poisoning (>128 chars / regex violation)**: Writing `/restaurants/1/posSalesSummaries/bad$id!with/slashes`.
8. **Volumetric String Overflow**: Writing a 25,000-char `content` field to `/restaurants/1/consultantMessages/5` (exceeds `12000` limit).
9. **Immutable Ledger Tampering (`auditLogs` / `posSyncLogs`)**: Attempting `update` or `delete` on `/organisations/1/auditLogs/1` or `/restaurants/1/posSyncLogs/1`.
10. **Tenant Reassignment on Update**: Updating `restaurantId` or `ownerUid` on an existing `/restaurants/1/launchBudgetItems/1` document.
11. **Unbounded Array Injection on ConsultantMessage**: Supplying 50 items in `suggestedTasks` (exceeds `.size() <= 15`).
12. **Blanket Unfiltered List Scrape**: Executing a collection `list` on `/restaurants/1/posSalesSummaries` without `where('ownerUid', '==', request.auth.uid)`.
