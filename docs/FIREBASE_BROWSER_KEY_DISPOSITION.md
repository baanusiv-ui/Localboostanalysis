# Historical Firebase browser key disposition — PBOS PR #17

Date: 2026-12-13. Owner authorization: explicit instruction in the project conversation to document and disposition only the two verified historical findings, preserve general scanning, and avoid deployment or production credential changes.

## Evidence and classification

- GitHub Actions security run 49081082202 reported exactly two history findings under gcp-api-key. Current tracked-source and sensitive-filename checks passed.
- Historical source at each reported commit/path/line was independently inspected for matching key patterns without emitting their values. Each line contained one key and the two values were identical.
- The owner supplied read-only Google Cloud Shell evidence for project gen-lang-client-0958063085 (project number 135557955895). A local comparison against the original Firebase browser key resource returned MATCH for both historical source locations without displaying the value.
- Google Cloud identifies the original resource as "Browser key (auto created by Firebase)", resource ID 5f5e3181-c0fd-4c79-a94f-ac699be29c7c. Six HTTP referrer patterns and 25 API targets were reported. The direct Generative Language API was not among those targets; separate Generative Language API keys were reported. This is evidence of the key's identity, not evidence of safe access to every permitted API.
- Firebase documents that client Firebase API keys identify an application/project rather than serving as authorization secrets, subject to restricting them to required services and enforcing independent authorization. The exact historical findings are therefore classified as verified client identifier occurrences with owner-accepted residual restriction risk, not as synthetic credentials or proof of comprehensive security.
- References: https://firebase.google.com/docs/projects/api-keys ; https://firebase.google.com/support/guides/security-checklist ; https://github.com/gitleaks/gitleaks

## Exact authorized disposition

Only these original commit/path/rule/line fingerprints are added to .gitleaksignore:

- 984a2181beb876f40b82e85974de8cf60654155d:tests/ecosystem-federation.test.ts:gcp-api-key:85
- 84a6a3b8d5a46321371b1ede8f5d5e573ff77754:firebase-applet-config.json:gcp-api-key:4

No key value, key hash, wildcard, path-wide exclusion, rule disablement, history rewrite, scanner version change, or CI workflow change is needed. Existing reviewed exceptions are unchanged. New occurrences, including the same key at another commit/path/line, remain subject to detection. Current-source scanning remains active; this is not authorization to restore the original key to source.

## Open residual risk — not cleared by CI

The original key remains active and has a broad API allowlist, including Cloud SQL Admin, Logging, Firebase AI Logic (firebasevertexai), and other APIs beyond the four used by Browser Key V2. Direct Gemini Developer API exclusion does not demonstrate absence of indirect AI usage, quota/billing abuse, or access via misconfigured rules. HTTP referrer controls are not an authorization boundary. Security Rules, IAM, App Check where applicable, auth quotas and API usage must be reviewed independently. No claim is made that all listed APIs are necessary or that production security is fully verified.

Replacement resource 324b8943-23a2-44be-97dc-cf7078b0cb11 (PBOS Browser Key V2) was reported restricted to Identity Toolkit, Secure Token, Firestore and Firebase Installations, with three allowed referrer patterns. Earlier candidate login was user-confirmed, but forced token renewal and complete client migration remain unverified. Existing production traffic and credentials must remain untouched in this change.

Follow-up owner: PBOS owner / release operator. Before retirement, verify V2 refresh and client usage; identify all original-key consumers; assess unused API targets and AI Logic/App Check/quota exposure; plan a separately authorized key restriction or retirement with rollback. Review this disposition before production cutover and on any key restriction or usage change. Do not equate passing secret scan with authorization to deploy.

## Verification

Run the unchanged Security secret checks workflow and full PBOS Emulator CI for this commit. Record actual results in the PR; pending until CI completes. A failure for any other finding must remain blocking.
