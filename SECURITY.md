# Security Policy — Paanagam Intelligence

- **Access Model:** Owner-only. No public registration, no multi-tenant roles, no cashier/POS views.
- **Secrets Management:** Never commit `.env` or real credentials. Use `.env.example` for templates.
- **HTTP Security Headers:** `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy`.
- **Validation:** All environment variables and API contracts are validated with Zod.
- **CI Security:** Least-privilege `contents: read` workflow permissions and `npm audit` checks.
