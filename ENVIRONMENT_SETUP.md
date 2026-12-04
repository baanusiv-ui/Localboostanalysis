# Environment Setup

## Prerequisites
- Node.js >= 20.0.0
- npm >= 10.0.0

## Steps
1. Copy `.env.example` to `.env`.
2. Install dependencies: `npm install`
3. Run backend dev server: `npm run dev:server` (port `4000`)
4. Run frontend dev server: `npm run dev` (port `5173`, proxies `/api` to `4000`)
5. Verify health: `GET http://localhost:4000/api/v1/health`
6. Verify readiness: `GET http://localhost:4000/api/v1/readiness` (returns `503 degraded` until Firebase Admin, AIRouter, and Make EU2 are configured in Phase 02+).
