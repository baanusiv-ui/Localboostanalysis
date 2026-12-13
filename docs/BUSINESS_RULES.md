# Paanagam Business Intelligence / Localboostanalysis — BUSINESS RULES

> Documentation baseline, 2026-12-09. Inspected main at `fe9c42c38b8cc3f05d6457bed5ba9e25d9397ab6`. Descriptions are repository observations and target rules, not production certification. Unverified implementation details remain open.

## Domain invariants
No AI-invented metrics. Preserve source, timestamp and tenant. Human approval for external marketing actions; no duplicate operational records or independent POS accounting.

Owner intelligence, growth, marketing, CRM, reviews, analytics, AI recommendations, native automations and approved POS/website integration. Target boundary excludes duplicate operational POS, finance, inventory/FIFO, recipe/SOP and staff modules. Legacy implementation remains in this tree; removal is separate scoped work, not part of documentation adoption.

Keep currency, timestamps, source provenance and permissions explicit. Do not invent missing amounts, stock, operational status or performance metrics. Document owner-approved changes and acceptance tests.
