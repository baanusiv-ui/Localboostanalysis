# Architecture — Paanagam Intelligence

## Architectural Style
Clean **Modular Monolith** with strict separation between:
- `src/`: React SPA (Owner-only UI, Tamil & English)
- `server/`: Express API (`/api/v1/*`), middleware, integrations, and module boundaries
- `shared/`: Shared TypeScript types, Zod schemas, API contracts, and business constants

## Key Decisions
1. **Monetary Storage:** All monetary values are stored as **integer paise** (`INR * 100`) to prevent floating-point rounding errors.
2. **Timezone:** `Asia/Kolkata` (IST) across all reporting and scheduling.
3. **API Versioning:** All endpoints are mounted under `/api/v1`.
4. **Observability:** Every request receives an `x-correlation-id` header and structured JSON logs.
5. **External Integrations (Phase 02+):** POS, website, and SOP data will be ingested via isolated adapters in `server/integrations/`. AIRouter and Make EU2 are reserved for Phase 02+.
6. **Strict Exclusions:** POS billing, cashier dashboard, Falooda POS, KOT, credit sales, commercial invoicing, website management/ordering/storefront, Metricool, OpenRouter, and GST development are strictly excluded.
