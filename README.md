# Paanagam Intelligence

**Tagline:** காபியும் கதையும்  
**Business:** Paanagam Café — Valayapatty, Namakkal, Tamil Nadu  
**Access Model:** Owner only  
**Opening Date:** 27 December 2026 | **Hours:** 05:00–20:00 IST | **Currency:** INR (integer paise)

## Overview
Paanagam Intelligence is a standalone, owner-only business intelligence, operations, digital growth, and AI advisory platform built as a modular monolith.

## Phase 01 Status
Phase 01 establishes the project foundation:
- React + TypeScript (strict) + Vite + Tailwind CSS frontend
- Node.js + Express + TypeScript backend (`/api/v1/health`, `/api/v1/readiness`)
- Shared types, Zod schemas, and business constants
- Scaffolding boundaries for all 15 approved modules
- Unit, integration, and E2E test setup + GitHub Actions CI

## Local Setup
1. Copy `.env.example` to `.env`
2. Run `npm install`
3. Start backend: `npm run dev:server`
4. Start frontend: `npm run dev`
5. Run checks: `npm run typecheck && npm run lint && npm test && npm run build`
