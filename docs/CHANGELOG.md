# Paanagam Business Intelligence / Localboostanalysis — CHANGELOG

> Documentation baseline, 2026-12-09. Inspected main at `fe9c42c38b8cc3f05d6457bed5ba9e25d9397ab6`. Descriptions are repository observations and target rules, not production certification. Unverified implementation details remain open.

## 2026-12-09 — Blueprint baseline
Documentation-only addition based on inspected main and the supplied Vibe Coding Blueprint. Existing docs, application source, workflows, database rules, migrations and secrets preserved. No tests or live deployment verified by this documentation entry. Record future change summaries with commit, validation, and migration/rollback notes.

## 2026-12-09 — GBP profile content writer
Adds owner-only preview and apply endpoints that write the Google Business Profile description and opening hours (`src/services/gbp-profile-updater.ts`, `src/routes/gbp-profile.ts`, mounted in `server.ts`). Writes stay simulated unless `GBP_PROFILE_WRITES_ENABLED=true`. Validation blocks links, offers and the pani puri reveal until 2026-12-27 IST.
Validation: 12 new unit tests pass (`tsx --test tests/gbp-profile-updater.test.ts`); `tsc --noEmit` reports 0 errors. Full `npm test` (Firebase emulators) not run in this environment. No deployment or database migration. Rollback: revert the commit; no data written.

## 2026-12-09 — WhatsApp approval for Google post drafts
Adds owner WhatsApp approval (YES / NO / EDIT) for queued Google Business Profile post drafts, a send-to-WhatsApp endpoint, a shared Google connection helper (`gbp-connection.ts`, now also used by the profile writer), and optional approval fields on queue items. The existing webhook behaves as before unless `GBP_DRAFT_APPROVAL_OWNER_WHATSAPP` is set.
Validation: 38 new and related tests pass (`tsx --test`); `tsc --noEmit` exits 0. `tests/whatsapp-messaging.test.ts` fails its live-server probe identically on the unchanged baseline (needs a running server). Full `npm test` (emulators) not run here. No deployment or migration. Rollback: revert the commit; queue items keep harmless optional fields.
