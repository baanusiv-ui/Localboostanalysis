# LocalBoost AI — Windows PC Local Development & AI Gateway Guide

Welcome to LocalBoost AI Studio. This guide outlines how to configure and run LocalBoost AI on Windows 10 / 11 using PowerShell, OpenRouter Free Models, Google Gemini direct fallback, and PoYo image generation.

---

## 1. Prerequisites
- **Node.js**: v18.0.0 or higher (`node --version`)
- **npm**: v9.0.0 or higher (`npm --version`)
- **PowerShell**: v5.1 or PowerShell 7+

---

## 2. Automated Setup via PowerShell
Open PowerShell in the project root and run:

```powershell
.\scripts\windows\setup-localboost-ai.ps1 -OpenRouterApiKey "your_openrouter_api_key_here"
```

This script will:
1. Verify Node.js presence.
2. Initialize `.env` from `.env.example`.
3. Inject your `OPENROUTER_API_KEY`.
4. Run `npm install` to populate dependencies.

---

## 3. Running Connection & Model Diagnostics
Test your OpenRouter API connectivity and explore available free models using the CLI scripts:

```powershell
# Test API connection & authentication
node scripts/ai/test-connection.mjs

# Discover available free and multimodal models
node scripts/ai/discover-models.mjs

# Test text generation
node scripts/ai/test-text.mjs

# Test GPT Image 2.6 Sunburst generation
node scripts/ai/test-image.mjs
```

---

## 4. Starting the Development Server
To launch the full-stack application (Vite frontend + Express backend on port 3000):

```powershell
npm run dev
```

Open your browser at `http://localhost:3000`.
