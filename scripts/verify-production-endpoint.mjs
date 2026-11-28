#!/usr/bin/env node
/**
 * Independent Backend-to-Backend Production Endpoint Verifier (Zero Browser Cookies).
 *
 * Usage:
 *   node scripts/verify-production-endpoint.mjs <BASE_URL>
 *
 * Optional authenticated checks (supply via env vars, NEVER hardcode):
 *   VERIFY_APP_KEY=pos
 *   VERIFY_SIGNING_KEY=<PAANAGAM_POS_SIGNING_KEY>
 *   VERIFY_REGISTER_URL=https://pos.96degree.co.in
 */
import crypto from 'node:crypto';

const baseUrl = String(process.argv[2] || '').trim().replace(/\/+$/, '');
if (!baseUrl) {
  console.error('Usage: node scripts/verify-production-endpoint.mjs <BASE_URL>');
  process.exit(1);
}

const results = [];
function record(name, status, detail) {
  results.push({ name, status, detail });
  console.log(`[${status}] ${name}: ${detail}`);
}

async function fetchNoRedirect(url, options = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);
  try {
    return await fetch(url, { ...options, redirect: 'manual', signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

function signRequest({ appKey, secret, method, path, body }) {
  const timestamp = new Date().toISOString();
  const nonce = crypto.randomBytes(16).toString('hex');
  const bodyStr = body === undefined || body === null ? '' : typeof body === 'string' ? body : JSON.stringify(body);
  const bodyHash = crypto.createHash('sha256').update(bodyStr).digest('hex');
  const canonical = `${appKey}|${method.toUpperCase()}|${path}|${timestamp}|${nonce}|${bodyHash}`;
  const signature = crypto.createHmac('sha256', secret).update(canonical).digest('hex');
  return {
    'x-paanagam-app': appKey,
    'x-paanagam-timestamp': timestamp,
    'x-paanagam-nonce': nonce,
    'x-paanagam-signature': signature,
  };
}

let hasFailure = false;

try {
  // 1. GET /api/health without browser cookies
  const healthRes = await fetchNoRedirect(`${baseUrl}/api/health`);
  const healthLoc = healthRes.headers.get('location') || '';
  if (healthRes.status >= 300 && healthRes.status < 400 && /__cookie_check\.html/i.test(healthLoc)) {
    record('GET /api/health (no cookie gate)', 'FAIL', `HTTP ${healthRes.status} redirected to ${healthLoc}`);
    hasFailure = true;
  } else if (healthRes.status !== 200) {
    record('GET /api/health (no cookie gate)', 'FAIL', `Expected HTTP 200, received HTTP ${healthRes.status}`);
    hasFailure = true;
  } else {
    const healthJson = await healthRes.json().catch(() => null);
    if (healthJson && healthJson.status === 'ok') {
      record(
        'GET /api/health (no cookie gate)',
        'PASS',
        `HTTP 200 JSON (project=${healthJson.firebaseProjectId || 'n/a'}, db=${healthJson.firestoreDatabaseId || 'n/a'}, standalone=${healthJson.standaloneProductionMode})`
      );
    } else {
      record('GET /api/health (no cookie gate)', 'FAIL', 'Returned HTTP 200 but body was not valid ok JSON');
      hasFailure = true;
    }
  }

  // 2. GET /api/integration/v1/manifest (public-safe contract, zero secrets)
  const manifestRes = await fetchNoRedirect(`${baseUrl}/api/integration/v1/manifest`);
  if (manifestRes.status === 200) {
    const manifestJson = await manifestRes.json().catch(() => null);
    if (
      manifestJson?.ok === true &&
      Array.isArray(manifestJson?.applications) &&
      manifestJson.applications.length === 4 &&
      manifestJson?.authentication?.secretsExposedInManifest === false
    ) {
      record(
        'GET /api/integration/v1/manifest',
        'PASS',
        `HTTP 200 (apps=${manifestJson.applications.length}, canonicalEvents=${manifestJson.events?.canonical?.length})`
      );
    } else {
      record('GET /api/integration/v1/manifest', 'FAIL', 'Manifest missing expected 4-app or 13-event schema');
      hasFailure = true;
    }
  } else {
    record('GET /api/integration/v1/manifest', 'FAIL', `HTTP ${manifestRes.status}`);
    hasFailure = true;
  }

  // 3. Protected unauthenticated routes MUST be rejected (401)
  const unauthReg = await fetchNoRedirect(`${baseUrl}/api/intelligence/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ deploymentUrl: 'https://unauthenticated.example.com' }),
  });
  if (unauthReg.status === 401) {
    record('Unauthenticated POST /api/intelligence/register rejected', 'PASS', 'HTTP 401');
  } else {
    record('Unauthenticated POST /api/intelligence/register rejected', 'FAIL', `Expected 401, received HTTP ${unauthReg.status}`);
    hasFailure = true;
  }

  const unauthAuthMe = await fetchNoRedirect(`${baseUrl}/api/v1/auth/me`);
  if (unauthAuthMe.status === 401) {
    record('Unauthenticated GET /api/v1/auth/me rejected', 'PASS', 'HTTP 401');
  } else {
    record('Unauthenticated GET /api/v1/auth/me rejected', 'FAIL', `Expected 401, received HTTP ${unauthAuthMe.status}`);
    hasFailure = true;
  }

  // 4. Optional authenticated registration, heartbeat, and synthetic ack check
  const verifyAppKey = (process.env.VERIFY_APP_KEY || '').trim();
  const verifySecret = (process.env.VERIFY_SIGNING_KEY || '').trim();
  const verifyRegisterUrl = (process.env.VERIFY_REGISTER_URL || '').trim();

  if (verifyAppKey && verifySecret) {
    const regBody = {
      deploymentUrl: verifyRegisterUrl || baseUrl,
      capabilities: ['verification_probe'],
      schemaVersion: '2.0',
    };
    const regHeaders = signRequest({
      appKey: verifyAppKey,
      secret: verifySecret,
      method: 'POST',
      path: '/api/intelligence/register',
      body: regBody,
    });
    const regRes = await fetchNoRedirect(`${baseUrl}/api/intelligence/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...regHeaders },
      body: JSON.stringify(regBody),
    });
    if (regRes.status === 200) {
      record('Authenticated POST /api/intelligence/register', 'PASS', 'HTTP 200');
    } else {
      record('Authenticated POST /api/intelligence/register', 'FAIL', `HTTP ${regRes.status}`);
      hasFailure = true;
    }

    const hbBody = { schemaVersion: '2.0' };
    const hbHeaders = signRequest({
      appKey: verifyAppKey,
      secret: verifySecret,
      method: 'POST',
      path: '/api/intelligence/heartbeat',
      body: hbBody,
    });
    const hbRes = await fetchNoRedirect(`${baseUrl}/api/intelligence/heartbeat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...hbHeaders },
      body: JSON.stringify(hbBody),
    });
    if (hbRes.status === 200) {
      record('Authenticated POST /api/intelligence/heartbeat', 'PASS', 'HTTP 200');
    } else {
      record('Authenticated POST /api/intelligence/heartbeat', 'FAIL', `HTTP ${hbRes.status}`);
      hasFailure = true;
    }

    const ackBody = {
      eventId: `evt_verify_${Date.now()}`,
      status: 'acknowledged',
      destinationAckId: `ack_verify_${Date.now()}`,
    };
    const ackHeaders = signRequest({
      appKey: verifyAppKey,
      secret: verifySecret,
      method: 'POST',
      path: '/api/intelligence/events/acknowledge',
      body: ackBody,
    });
    const ackRes = await fetchNoRedirect(`${baseUrl}/api/intelligence/events/acknowledge`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...ackHeaders },
      body: JSON.stringify(ackBody),
    });
    if (ackRes.status === 200) {
      record('Authenticated POST /api/intelligence/events/acknowledge', 'PASS', 'HTTP 200');
    } else {
      record('Authenticated POST /api/intelligence/events/acknowledge', 'FAIL', `HTTP ${ackRes.status}`);
      hasFailure = true;
    }
  } else {
    record(
      'Authenticated register/heartbeat/ack probe',
      'SKIPPED',
      'Set VERIFY_APP_KEY and VERIFY_SIGNING_KEY env vars to run signed write probes.'
    );
  }
} catch (err) {
  record('Endpoint reachability', 'FAIL', err?.message || String(err));
  hasFailure = true;
}

process.exit(hasFailure ? 1 : 0);
