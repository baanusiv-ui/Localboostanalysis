# Paanagam Business Intelligence / Localboostanalysis — DEPLOYMENT

> Documentation baseline, 2026-12-09. Inspected main at `fe9c42c38b8cc3f05d6457bed5ba9e25d9397ab6`. Descriptions are repository observations and target rules, not production certification. Unverified implementation details remain open.

## Existing release process
`docs/CLOUD_RUN_PRODUCTION_DEPLOYMENT.md` is a legacy reference with readiness constraints; inspect actual active hosting and CI workflows before deployment. Existing `.github/workflows/pbos-validation.yml`, `pbos-emulator-ci.yml`, and `security-secrets.yml` remain unchanged.

## Gates
Use current-head CI/security evidence, configuration validation and reversible release plan. Preserve DNS, account ownership and secret values. Do not enable paid plans or change live credentials without explicit approval. Verify live health and critical read-only routes after approved releases; record SHA, revision, timestamps and rollback target. Never infer a live deployment from a repository commit.

## Firebase verification before release

- Use project `gen-lang-client-0958063085` and Firestore database `ai-studio-7386f56b-34d5-4005-a1a8-985829db20a7`. Compare the live composite and field indexes and the named database's rules release with the repository before proposing any deployment. Run `npm test` with the existing demo project and loopback Auth and Firestore emulators.
- Use an approved read-only audit identity for database metadata, index inventory, rules, Auth configuration, and API-key restriction metadata. Use a separate runtime identity for the Admin SDK. Where supported, scope document access to the named database. Verify ADC from the actual server environment by acquiring a token and running an authorized read against the named database. Record status only. Keep service-account private keys out of local files and Git.
- Confirm the exact production browser origin from the active deployment. Verify Firebase Auth authorized domains and key application and API restrictions separately for that origin and `https://paanagaminteligence.ai.studio/*` if approved. Verify the existing deployment can build with its managed `VITE_FIREBASE_API_KEY` and prove sign-in, token refresh, authorized Firestore reads, and cross-tenant denial before removing the JSON fallback.
- The historical matches in the Firebase app config and the federation fixture contain the same browser key as the current app config. Removing the fallback addresses the source match. Retained Git history requires its own authorized remediation. Keep current-source and historical scanning enabled.
- The public bundle served at `https://paanagaminteligence.ai.studio/` on 2026-12-11 contained that same browser key and the expected project and database IDs. The Firebase Auth project configuration request returned HTTP 403 (`ACCESS_DENIED`) with the production referrer, an unrelated referrer, and no referrer. Verify the actual release, authorized domains, and key restriction metadata with an authorized identity before making a cutover or accepting a historical exception.
- Compare the deployed key's website allowlist and API targets against the browser's observed traffic. Check Identity Toolkit (`identitytoolkit.googleapis.com`), Secure Token (`securetoken.googleapis.com`), and Cloud Firestore (`firestore.googleapis.com`). Review each additional target against a verified dependency on this same key. If the exposed key was unrestricted, had unnecessary API access, or its restriction history cannot be established, stage an appropriately restricted replacement in the deployment, verify authenticated flows, then retire the exposed key with administrator approval.

Run the named-database rules smoke test separately with the demo project. The Firebase CLI emulator cannot load rules from a configuration that lists both databases.

```sh
npx firebase emulators:exec --config firebase.named-emulator.json --project demo-pbos-parity --only firestore "node --import tsx --test tests/firebase-named-database.emulator.ts"
```
