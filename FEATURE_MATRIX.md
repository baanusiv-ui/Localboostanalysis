# Feature Matrix — Paanagam Intelligence

Total Requirements: **62** (5 Foundation + 18 Module Core + 19 Digital Growth Disciplines + 20 AI Capabilities)

| Requirement ID | Module | Feature | Phase | Backend Dependency | Data Dependency | Security Requirement | Acceptance Criteria | Test Requirement | Status | Verification Evidence |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| PI-FND-001 | Foundation | Frontend & Backend Bootstrap | Phase 01 | Express + Vite | None | Security headers | App & API start cleanly | Unit + E2E smoke | IMPLEMENTED | `src/app/App.tsx`, `server/app.ts` |
| PI-FND-002 | Foundation | Health & Readiness Endpoints | Phase 01 | `/api/v1/health`, `/api/v1/readiness` | Env config | No secrets leaked | Valid JSON + 503 when unconfigured | Integration test | IMPLEMENTED | `tests/integration/health.test.ts` |
| PI-FND-003 | Foundation | Env Validation & Structured Logging | Phase 01 | Zod + Logger | `.env` | No secret logging | Invalid env fails fast | Unit test | IMPLEMENTED | `server/config/env.ts` |
| PI-FND-004 | Foundation | Correlation IDs & Error Handling | Phase 01 | Middleware | None | Safe error messages | `x-correlation-id` on all responses | Integration test | IMPLEMENTED | `server/middleware/correlationId.ts` |
| PI-FND-005 | Foundation | Bilingual Shell (EN/TA) & Error Boundary | Phase 01 | None | Static i18n | Owner-only UI | Language toggles cleanly | E2E smoke | IMPLEMENTED | `src/i18n/translations.ts` |
| PI-M01-001 | 1. Executive Dashboard | Daily Owner Pulse & KPI Summary | Phase 02 | `/api/v1/dashboard` | POS & Finance | Owner-only auth | Displays daily revenue & orders | Integration + E2E | NOT STARTED | — |
| PI-M01-002 | 1. Executive Dashboard | Real-time Alert Banner | Phase 02 | `/api/v1/alerts` | Alerts store | Owner-only auth | Critical alerts surface at top | Unit + E2E | NOT STARTED | — |
| PI-M02-001 | 2. Sales Intelligence | Hourly & Daily Sales Trends (05:00–20:00 IST) | Phase 02 | POS Adapter | POS Sales | Owner-only auth | Accurate IST bucketing | Unit + Integration | NOT STARTED | — |
| PI-M02-002 | 2. Sales Intelligence | Item & Category Mix Analysis | Phase 02 | POS Adapter | POS Items | Owner-only auth | Top/bottom items ranked | Unit test | NOT STARTED | — |
| PI-M03-001 | 3. Finance Intelligence | Revenue, COGS & Margin Ledger (Integer Paise) | Phase 03 | Finance Service | POS + Expenses | Owner-only auth | All amounts in integer paise | Unit + Integration | NOT STARTED | — |
| PI-M03-002 | 3. Finance Intelligence | Operating Expense Categorization | Phase 03 | Finance Service | Expense entries | Owner-only auth | Monthly P&L summary | Unit test | NOT STARTED | — |
| PI-M04-001 | 4. Inventory Intelligence | Stock Level & Reorder Thresholds | Phase 03 | Inventory Service | Stock ledger | Owner-only auth | Low-stock alerts triggered | Unit + Integration | NOT STARTED | — |
| PI-M04-002 | 4. Inventory Intelligence | Wastage & Spoilage Tracking | Phase 03 | Inventory Service | Wastage logs | Owner-only auth | Wastage % calculated | Unit test | NOT STARTED | — |
| PI-M05-001 | 5. Recipe & SOP Intelligence | Standardized Recipe & Portion Costing | Phase 03 | SOP Adapter | Recipe DB | Owner-only auth | Cost per serving in paise | Unit test | NOT STARTED | — |
| PI-M05-002 | 5. Recipe & SOP Intelligence | SOP Compliance Checklist Tracking | Phase 03 | SOP Adapter | Daily checklists | Owner-only auth | Compliance score computed | Integration test | NOT STARTED | — |
| PI-M06-001 | 6. Staff & Operations | Shift Attendance & Coverage (05:00–20:00) | Phase 03 | Staff Service | Shift logs | Owner-only auth | Shift gaps highlighted | Unit test | NOT STARTED | — |
| PI-M07-001 | 7. Customer Intelligence | Repeat Visit & Retention Cohorts | Phase 04 | Customer Service | Visit history | PII encrypted | Cohort retention chart | Unit + Integration | NOT STARTED | — |
| PI-M08-001 | 8. Marketing Intelligence | Multilingual Campaign Tracker (TA/EN/HI) | Phase 04 | Marketing Service | Campaign metrics | Owner-only auth | ROI per language tracked | Unit test | NOT STARTED | — |
| PI-M09-001 | 9. Digital Growth Intelligence | D01: Local SEO (Valayapatty / Namakkal) | Phase 04 | Growth Service | Search metrics | Owner-only auth | Local rank & impressions | Integration test | NOT STARTED | — |
| PI-M09-002 | 9. Digital Growth Intelligence | D02: Google Business Profile Optimization | Phase 04 | Growth Service | GBP metrics | Owner-only auth | Profile completeness & views | Integration test | NOT STARTED | — |
| PI-M09-003 | 9. Digital Growth Intelligence | D03: Social Media Organic Growth | Phase 04 | Growth Service | Social metrics | Owner-only auth | Reach & engagement tracked | Unit test | NOT STARTED | — |
| PI-M09-004 | 9. Digital Growth Intelligence | D04: Short-Form Video / Reels Performance | Phase 04 | Growth Service | Video metrics | Owner-only auth | Watch time & shares | Unit test | NOT STARTED | — |
| PI-M09-005 | 9. Digital Growth Intelligence | D05: Content Calendar & Cadence | Phase 04 | Growth Service | Content schedule | Owner-only auth | Planned vs published rate | Unit test | NOT STARTED | — |
| PI-M09-006 | 9. Digital Growth Intelligence | D06: Hyperlocal Paid Ads ROI | Phase 04 | Growth Service | Ad spend (paise) | Owner-only auth | ROAS & CPA in paise | Unit test | NOT STARTED | — |
| PI-M09-007 | 9. Digital Growth Intelligence | D07: Review & Reputation Velocity | Phase 04 | Growth Service | Reviews feed | Owner-only auth | Avg rating & response time | Unit test | NOT STARTED | — |
| PI-M09-008 | 9. Digital Growth Intelligence | D08: Website Traffic & Funnel Analytics | Phase 04 | Website Adapter | Web analytics | Owner-only auth | Conversion funnel rendered | Integration test | NOT STARTED | — |
| PI-M09-009 | 9. Digital Growth Intelligence | D09: WhatsApp Channel Growth | Phase 04 | CRM Service | Opt-in list | Owner-only auth | Subscriber growth rate | Unit test | NOT STARTED | — |
| PI-M09-010 | 9. Digital Growth Intelligence | D10: Email / Newsletter Engagement | Phase 04 | Growth Service | Email metrics | Owner-only auth | Open & click rates | Unit test | NOT STARTED | — |
| PI-M09-011 | 9. Digital Growth Intelligence | D11: Influencer & Community Collaborations | Phase 04 | Growth Service | Collab log | Owner-only auth | Attribution tracked | Unit test | NOT STARTED | — |
| PI-M09-012 | 9. Digital Growth Intelligence | D12: Seasonal & Festival Campaign Lift | Phase 04 | Growth Service | Festival calendar | Owner-only auth | Lift vs baseline computed | Unit test | NOT STARTED | — |
| PI-M09-013 | 9. Digital Growth Intelligence | D13: Referral & Word-of-Mouth Tracking | Phase 04 | Growth Service | Referral codes | Owner-only auth | Redemptions tracked | Unit test | NOT STARTED | — |
| PI-M09-014 | 9. Digital Growth Intelligence | D14: Menu Engineering & Digital Menu CTR | Phase 04 | Website Adapter | Menu clicks | Owner-only auth | Item CTR ranked | Unit test | NOT STARTED | — |
| PI-M09-015 | 9. Digital Growth Intelligence | D15: Loyalty & Repeat-Visit Digital Nudges | Phase 04 | CRM Service | Loyalty events | Owner-only auth | Nudge conversion rate | Unit test | NOT STARTED | — |
| PI-M09-016 | 9. Digital Growth Intelligence | D16: Voice & Vernacular Search Readiness | Phase 04 | Growth Service | Tamil/EN queries | Owner-only auth | Vernacular keyword coverage | Unit test | NOT STARTED | — |
| PI-M09-017 | 9. Digital Growth Intelligence | D17: Conversion Rate Optimization (CRO) | Phase 04 | Website Adapter | Funnel events | Owner-only auth | A/B test lift reported | Unit test | NOT STARTED | — |
| PI-M09-018 | 9. Digital Growth Intelligence | D18: Brand Sentiment & Mention Monitoring | Phase 04 | Growth Service | Social mentions | Owner-only auth | Sentiment polarity scored | Unit test | NOT STARTED | — |
| PI-M09-019 | 9. Digital Growth Intelligence | D19: Digital Growth Composite Score | Phase 04 | Growth Service | All 18 disciplines | Owner-only auth | Weighted 0–100 score | Unit test | NOT STARTED | — |
| PI-M10-001 | 10. WhatsApp & CRM | Owner-Approved Broadcast & Follow-ups | Phase 04 | Make EU2 + CRM | Customer opt-ins | PII encrypted | Opt-in respected | Integration test | NOT STARTED | — |
| PI-M11-001 | 11. Competitor Intelligence | Local Namakkal Café Benchmarking | Phase 04 | Competitor Service | Public listings | Owner-only auth | Price & rating comparison | Unit test | NOT STARTED | — |
| PI-M12-001 | 12. AI Business Advisor | AI01: Daily Executive Briefing | Phase 05 | AIRouter | Daily KPIs | Owner-only auth | Summary generated in EN/TA | Integration test | NOT STARTED | — |
| PI-M12-002 | 12. AI Business Advisor | AI02: Sales Anomaly Detection | Phase 05 | AIRouter | Sales time-series | Owner-only auth | Flags >2σ deviations | Unit test | NOT STARTED | — |
| PI-M12-003 | 12. AI Business Advisor | AI03: Demand Forecasting (Hourly/Daily) | Phase 05 | AIRouter | Historical sales | Owner-only auth | 7-day forecast generated | Unit test | NOT STARTED | — |
| PI-M12-004 | 12. AI Business Advisor | AI04: Menu Margin Optimization | Phase 05 | AIRouter | Recipe + Sales | Owner-only auth | Recommends price/portion | Unit test | NOT STARTED | — |
| PI-M12-005 | 12. AI Business Advisor | AI05: Smart Inventory Reorder Advisor | Phase 05 | AIRouter | Stock + Forecast | Owner-only auth | Suggests reorder quantities | Unit test | NOT STARTED | — |
| PI-M12-006 | 12. AI Business Advisor | AI06: Wastage Root-Cause Analysis | Phase 05 | AIRouter | Wastage logs | Owner-only auth | Identifies top waste drivers | Unit test | NOT STARTED | — |
| PI-M12-007 | 12. AI Business Advisor | AI07: Shift & Staffing Optimization | Phase 05 | AIRouter | Hourly traffic | Owner-only auth | Recommends shift coverage | Unit test | NOT STARTED | — |
| PI-M12-008 | 12. AI Business Advisor | AI08: Customer Churn Risk Scoring | Phase 05 | AIRouter | Visit recency | PII anonymized | Flags at-risk segments | Unit test | NOT STARTED | — |
| PI-M12-009 | 12. AI Business Advisor | AI09: Personalized Offer Drafting (TA/EN/HI) | Phase 05 | AIRouter | Segment + Menu | Owner-only auth | Drafts in 3 languages | Integration test | NOT STARTED | — |
| PI-M12-010 | 12. AI Business Advisor | AI10: Review Response Drafting | Phase 05 | AIRouter | Customer reviews | Owner-only auth | Owner-approved drafts | Unit test | NOT STARTED | — |
| PI-M12-011 | 12. AI Business Advisor | AI11: Competitor Move Summarizer | Phase 05 | AIRouter | Competitor feed | Owner-only auth | Weekly digest generated | Unit test | NOT STARTED | — |
| PI-M12-012 | 12. AI Business Advisor | AI12: Cashflow & Runway Advisor | Phase 05 | AIRouter | Finance ledger | Owner-only auth | 30-day cashflow outlook | Unit test | NOT STARTED | — |
| PI-M12-013 | 12. AI Business Advisor | AI13: Festival & Weather Impact Predictor | Phase 05 | AIRouter | Calendar + Sales | Owner-only auth | Event uplift estimates | Unit test | NOT STARTED | — |
| PI-M12-014 | 12. AI Business Advisor | AI14: SOP Deviation & Quality Coach | Phase 05 | AIRouter | SOP checklists | Owner-only auth | Highlights recurring gaps | Unit test | NOT STARTED | — |
| PI-M12-015 | 12. AI Business Advisor | AI15: Natural Language Business Q&A | Phase 05 | AIRouter | All modules | Owner-only auth | Answers grounded in data | Integration test | NOT STARTED | — |
| PI-M12-016 | 12. AI Business Advisor | AI16: Marketing Copy Generator (TA/EN/HI) | Phase 05 | AIRouter | Brand voice | Owner-only auth | Generates localized copy | Unit test | NOT STARTED | — |
| PI-M12-017 | 12. AI Business Advisor | AI17: Supplier Price Variance Detector | Phase 05 | AIRouter | Purchase history | Owner-only auth | Alerts on price spikes | Unit test | NOT STARTED | — |
| PI-M12-018 | 12. AI Business Advisor | AI18: New Item Launch Simulator | Phase 05 | AIRouter | Recipe + Market | Owner-only auth | Projects margin & demand | Unit test | NOT STARTED | — |
| PI-M12-019 | 12. AI Business Advisor | AI19: Automated Root-Cause Alerting | Phase 05 | AIRouter | System alerts | Owner-only auth | Attaches likely cause | Unit test | NOT STARTED | — |
| PI-M12-020 | 12. AI Business Advisor | AI20: Weekly Strategic Action Plan | Phase 05 | AIRouter | Cross-module KPIs | Owner-only auth | Top 5 prioritized actions | Integration test | NOT STARTED | — |
| PI-M13-001 | 13. Automation Centre | Make EU2 Webhook & Scenario Orchestration | Phase 05 | Make EU2 Adapter | Event triggers | Signed webhooks | Reliable retry & logging | Integration test | NOT STARTED | — |
| PI-M14-001 | 14. Reports & Alerts | Scheduled Owner Digests (IST) | Phase 05 | Reports Service | Cross-module | Owner-only auth | Delivered on IST schedule | Integration test | NOT STARTED | — |
| PI-M15-001 | 15. Settings & Connections | Adapter & Integration Health Console | Phase 02 | Settings Service | Readiness API | Owner-only auth | Shows live adapter status | E2E test | NOT STARTED | — |
