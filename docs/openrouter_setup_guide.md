# LocalBoost AI — OpenRouter Local-Machine & Render Production Configuration Guide

## 1. Architecture Overview

LocalBoost AI routes all AI workloads through a central server-side AI Gateway:

```text
LocalBoost UI (Web / Android / Windows Client)
   ↓  (Authenticated REST over HTTPS / localhost:3000)
LocalBoost AI Backend (Express + server.ts)
   ↓
AI Provider Manager (src/services/ai-provider.ts)
   ↓  (Per-Task Model Routing A–J + Bounded Retry + Automatic Fallback)
OpenRouter API (POST https://openrouter.ai/api/v1/chat/completions)
   ↓
Selected AI Model (e.g., openai/gpt-oss-20b, google/gemini-2.5-flash, anthropic/claude-3.7-sonnet)
```

- **Zero Client Exposure**: Browser, Android, and Windows clients never communicate directly with OpenRouter and cannot read `OPENROUTER_API_KEY`.
- **Environment Separation**: Local development uses `AI_ENVIRONMENT=local` (`http://localhost:3000`) while Render uses `AI_ENVIRONMENT=production`.

---

## 2. Windows Local Machine Development Setup

### Prerequisites
- Windows 10 or Windows 11 (64-bit)
- Node.js 20 LTS or newer (`node -v`)
- npm 10+ (`npm -v`)
- An OpenRouter API Key (`sk-or-v1-...`) from [https://openrouter.ai/keys](https://openrouter.ai/keys)

### Step 1: Clone & Install Dependencies (PowerShell)
```powershell
git clone <your-repo-url> localboost-ai
cd localboost-ai
npm install
```

### Step 2: Create Local `.env` from `.env.example`
```powershell
Copy-Item .env.example .env
notepad .env
```

Fill in your local `.env` values:
```dotenv
AI_PRIMARY_PROVIDER=openrouter
AI_FALLBACK_PROVIDER=none
AI_FALLBACK_ENABLED=false

OPENROUTER_API_KEY=sk-or-v1-your-real-key-here
OPENROUTER_BASE_URL=https://openrouter.ai/api/v1
OPENROUTER_DEFAULT_MODEL=openai/gpt-oss-20b

OPENROUTER_SITE_URL=http://localhost:3000
OPENROUTER_APP_NAME=LocalBoost AI

AI_MAX_RETRIES=2
AI_REQUEST_TIMEOUT=60000
AI_TEMPERATURE=0.7
AI_MAX_TOKENS=2000

AI_ENVIRONMENT=local
AI_LOG_LEVEL=info
```

> **Security Note**: `.env` is ignored by Git. Never commit `.env` or raw API keys to GitHub.

### Step 3: Start the LocalBoost AI Backend on Windows
```powershell
npm run dev
```
The server starts on `http://localhost:3000`.

### Step 4: Verify Local Backend Health Check
Run in PowerShell:
```powershell
Invoke-RestMethod -Uri "http://localhost:3000/api/health/ai" -Method Get
```
Expected response:
```json
{
  "status": "ok",
  "provider": "openrouter",
  "model": "openai/gpt-oss-20b",
  "alternateProvider": "none",
  "fallbackEnabled": false,
  "environment": "local",
  "connectionStatus": "configured",
  "maskedKey": "sk-or-v1-••••••••xxxx",
  "architecture": "provider-independent"
}
```

### Step 5: Test Live OpenRouter Connection from the Dashboard
1. Open `http://localhost:3000` in your browser.
2. Navigate to **Content Studio → AI Provider Settings — Central OpenRouter Gateway** (or **Dashboard & Profile → Central AI Provider Settings**).
3. Click **Test Connection**.
4. Configure per-task models (Tasks A–J) and click **Save Configuration**.

### Step 6: Local Android / Windows Standalone Client Access
- **Windows Desktop Client** (same machine): Connect to `http://localhost:3000/api/v1`.
- **Android Emulator** (same machine): Connect to `http://10.0.2.2:3000/api/v1`.
- **Physical Android Device on Same LAN**: Connect to `http://<WINDOWS_LAN_IP>:3000/api/v1` while the backend proxies all OpenRouter calls server-side.

---

## 3. Render Production Deployment Setup

### Step 1: Blueprint / Service Creation
The repository includes `render.yaml` pre-configured for Render Web Services (`runtime: node`, `buildCommand: npm install && npm run build`, `startCommand: npm run start`, `healthCheckPath: /api/health`).

### Step 2: Configure Render Environment Variables
In the **Render Dashboard → Your Web Service → Environment**, configure:

| Key | Production Value | Secret? |
|---|---|---|
| `NODE_ENV` | `production` | No |
| `AI_ENVIRONMENT` | `production` | No |
| `AI_PRIMARY_PROVIDER` | `openrouter` | No |
| `AI_FALLBACK_PROVIDER` | `none` (or `gemini` / `openai`) | No |
| `AI_FALLBACK_ENABLED` | `false` (or `true`) | No |
| `OPENROUTER_API_KEY` | `sk-or-v1-...` | **Yes (Secret)** |
| `OPENROUTER_BASE_URL` | `https://openrouter.ai/api/v1` | No |
| `OPENROUTER_DEFAULT_MODEL` | `openai/gpt-oss-20b` | No |
| `OPENROUTER_SITE_URL` | `https://<your-service>.onrender.com` | No |
| `OPENROUTER_APP_NAME` | `LocalBoost AI` | No |
| `AI_MAX_RETRIES` | `2` | No |
| `AI_REQUEST_TIMEOUT` | `60000` | No |
| `AI_TEMPERATURE` | `0.7` | No |
| `AI_MAX_TOKENS` | `2000` | No |
| `AI_LOG_LEVEL` | `info` | No |
| `APP_ENCRYPTION_SECRET` | 32+ char random secret | **Yes (Secret)** |

### Step 3: Production Isolation Guarantees
- When `AI_ENVIRONMENT=production` (or `NODE_ENV=production` / `RENDER=true`), LocalBoost AI automatically blocks `localhost` or `127.0.0.1` from being sent in `HTTP-Referer`, substituting `RENDER_EXTERNAL_URL` or `APP_URL`.
- Stored production vault credentials cannot be overwritten without explicit `approveProductionOverwrite: true` authorization.

---

## 4. AI Task Routing Reference (Tasks A–J)

| Code | Task Key | Description | Recommended Default Model |
|---|---|---|---|
| **A** | `caption_generation` | Social media captions, hooks, hashtags, CTAs | `openai/gpt-oss-20b` |
| **B** | `tamil_english_content` | Bilingual Tamil & English content generation | `google/gemini-2.5-flash` |
| **C** | `review_analysis` | Customer review sentiment & reply drafting | `openai/gpt-oss-20b` |
| **D** | `feedback_intelligence` | Aggregated customer feedback theme intelligence | `google/gemini-2.5-flash` |
| **E** | `pain_point_identification` | Customer pain-point & blocked claim detection | `openai/gpt-oss-20b` |
| **F** | `daily_random_campaign` | Daily random dish campaign & bilingual copy | `google/gemini-2.5-flash` |
| **G** | `menu_campaign_generation` | Menu engineering & combo campaign generation | `openai/gpt-oss-20b` |
| **H** | `competitor_analysis` | Local competitor benchmarking | `openai/gpt-oss-20b` |
| **I** | `business_intelligence` | Executive growth & SEO business intelligence | `google/gemini-2.5-pro` |
| **J** | `financial_intelligence` | Prime cost, BOM variance & financial intelligence | `google/gemini-2.5-pro` |
