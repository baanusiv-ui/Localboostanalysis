# Candidate Search Intelligence import contract

The active Supabase candidate uses GET /api/candidate/search-evidence, restricted to the approved owner with MFA and the fixed Paanagam outlet. It reads existing private pbos.intelligence_documents records in pbosSeoGeoReports, no schema changes or legacy Firebase dependency.

A trusted import process must write only approved scoped, provider-aggregated periods. This PR does not grant write privileges, provision a credential, schedule exports or populate the hosted database. Do not use browser credentials or shared tokens. No customer-level events, queries, user IDs or secrets.

Both record types use schemaVersion 1, source windsor_ai_verified_read, syncMode manual_import, aggregation provider_period_total, startDate/endDate (ISO calendar dates), retrievedAt (ISO timestamp). Search Console uses provider searchconsole, accountId sc-domain:96degree.co.in, documentId gsc:96degree.co.in:<startDate>:<endDate>, integer clicks/impressions, positive numeric position when impressions exist or null when absent. GA4 uses provider googleanalytics4, accountId 558347354, documentId ga4:558347354:<startDate>:<endDate>, integer sessions/pageViews. Use totals returned without daily dimensions; do not sum unique/non-additive metrics or equate clicks to sessions. Latest imported period per provider displayed independently. Absent rows remain null.

AEO/GEO/AIO need separate directly observed evidence and are intentionally unavailable. No AI citations, visibility scores, scheduled job or live OAuth connection inferred.
