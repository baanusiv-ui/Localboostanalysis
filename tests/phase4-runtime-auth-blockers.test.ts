import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { adminAuth } from '../src/lib/firebase-admin.ts';
import {
  invalidateWorkspaceAuthCache,
  requireAuth,
  setAuthMemberResolverForTests,
} from '../src/middleware/auth.ts';
import { parseGoogleOAuthError } from '../src/lib/firebase.ts';

function walkSourceFiles(dir: string, acc: string[] = []): string[] {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkSourceFiles(full, acc);
    } else if (/\.(ts|tsx|js|jsx)$/.test(entry.name)) {
      acc.push(full);
    }
  }
  return acc;
}

test('Phase 4 regression: no frontend source file invokes tree-shaken D3 selection .transition()', () => {
  const srcRoot = path.resolve(process.cwd(), 'src');
  const offending: string[] = [];

  for (const file of walkSourceFiles(srcRoot)) {
    const content = fs.readFileSync(file, 'utf8');
    if (/\.\s*transition\s*\(/.test(content)) {
      offending.push(path.relative(process.cwd(), file));
    }
  }

  assert.deepEqual(
    offending,
    [],
    `Found unsafe D3 .transition() calls that crash when Vite 8/Rolldown tree-shakes d3-transition: ${offending.join(', ')}`
  );

  for (const file of [
    'src/components/DailyActivityHeatmap.tsx',
    'src/components/ui/D3KpiSparkline.tsx',
  ]) {
    const content = fs.readFileSync(path.resolve(process.cwd(), file), 'utf8');
    assert.ok(
      !/import\s+\*\s+as\s+d3\s+from\s+['"]d3['"]/.test(content),
      `${file} should use explicit named d3 imports instead of barrel namespace import`
    );
  }
});

test('Phase 4 regression: Firebase browser config matches target project and index.html enforces origin referrer', () => {
  const cfg = JSON.parse(
    fs.readFileSync(path.resolve(process.cwd(), 'firebase-applet-config.json'), 'utf8')
  );
  assert.equal(cfg.projectId, 'gen-lang-client-0958063085');
  assert.equal(cfg.authDomain, 'gen-lang-client-0958063085.firebaseapp.com');
  assert.equal(
    cfg.firestoreDatabaseId,
    'ai-studio-7386f56b-34d5-4005-a1a8-985829db20a7'
  );
  assert.equal(cfg.messagingSenderId, '135557955895');
  assert.equal(cfg.apiKey, '', 'Tracked Firebase config must not contain the deployed browser key');
  const viteConfig = fs.readFileSync(path.resolve(process.cwd(), 'vite.config.ts'), 'utf8');
  assert.match(viteConfig, /command === 'build' && !publicKey/);
  assert.match(viteConfig, /VITE_FIREBASE_API_KEY is required for a browser build/);

  const indexHtml = fs.readFileSync(path.resolve(process.cwd(), 'index.html'), 'utf8');
  assert.match(
    indexHtml,
    /<meta\s+name="referrer"\s+content="strict-origin-when-cross-origin"\s*\/?>/i,
    'index.html must set strict-origin-when-cross-origin referrer policy so Firebase API key Website Referrer restrictions work even under Service Worker caching'
  );
});

test('Phase 4 regression: parseGoogleOAuthError classifies auth/permission-denied-on-the-service without leaking secrets', () => {
  const denied = parseGoogleOAuthError({
    code: 'auth/permission-denied-on-the-service',
    message: 'Firebase: Error (auth/permission-denied-on-the-service).',
  });
  assert.equal(denied.code, 'auth/permission-denied-on-the-service');
  assert.equal(denied.isPopupError, false);
  assert.match(denied.message, /Website Referrer restrictions/i);
  assert.match(denied.message, /Identity Toolkit API/i);
  assert.ok(!/AIza[0-9A-Za-z_-]{10,}/.test(denied.message));

  const refererBlocked = parseGoogleOAuthError({
    code: 'auth/requests-from-referer-https://paanagaminteligence.ai.studio-are-blocked.',
    message: 'Requests from referer https://paanagaminteligence.ai.studio are blocked.',
  });
  assert.match(refererBlocked.message, /Website Referrer restrictions/i);

  const unauthorizedDomain = parseGoogleOAuthError({
    code: 'auth/unauthorized-domain',
    message: 'Firebase: Error (auth/unauthorized-domain).',
  });
  assert.equal(unauthorizedDomain.code, 'auth/unauthorized-domain');
  assert.match(unauthorizedDomain.message, /Authorized domains/i);
});

test('Phase 4 regression: auth middleware removes revocation downgrade and fails closed with 503 on IAM errors', async (t) => {
  const authSource = fs.readFileSync(
    path.resolve(process.cwd(), 'src/middleware/auth.ts'),
    'utf8'
  );
  assert.ok(
    !authSource.includes('verifyIdToken(token, false)'),
    'src/middleware/auth.ts must never fall back to verifyIdToken(token, false)'
  );
  assert.ok(
    !authSource.includes('isRevocationCheckIamError'),
    'src/middleware/auth.ts must not contain silent revocation IAM downgrade helper'
  );

  const calls: Array<boolean | undefined> = [];
  t.mock.method(
    adminAuth,
    'verifyIdToken',
    async (_token: string, checkRevoked?: boolean) => {
      calls.push(checkRevoked);
      const err: any = new Error(
        'Identity Toolkit API has not been used in caller project'
      );
      err.code = 'auth/internal-error';
      throw err;
    }
  );
  setAuthMemberResolverForTests(async () => ({
    organisationId: 101,
    role: 'owner',
    assignedOutletIds: ['outlet-1'],
    authorizedOutletIds: ['outlet-1'],
    status: 'active',
    ownerUid: 'owner-uid',
  }));
  t.after(() => {
    setAuthMemberResolverForTests(null);
    invalidateWorkspaceAuthCache();
  });

  let statusCode = 200;
  let payload: any = null;
  let nextCalled = false;
  const req: any = {
    headers: { authorization: 'Bearer test.revocation.failclosed' },
    path: '/api/v1/auth/me',
    method: 'GET',
  };
  const res: any = {
    status(code: number) {
      statusCode = code;
      return this;
    },
    json(body: any) {
      payload = body;
      return this;
    },
  };

  await requireAuth(req, res, () => {
    nextCalled = true;
  });

  assert.deepEqual(calls, [true], 'verifyIdToken must be called once with checkRevoked=true and zero fallback retries');
  assert.equal(nextCalled, false);
  assert.equal(statusCode, 503);
  assert.deepEqual(payload, {
    error: 'Session verification is temporarily unavailable.',
  });
});

test('Phase 4 regression: firestore.rules binds member create/update organisationId to path orgId', () => {
  const rules = fs.readFileSync(
    path.resolve(process.cwd(), 'firestore.rules'),
    'utf8'
  );
  const matches = rules.match(/&&\s*string\(incoming\(\)\.organisationId\)\s*==\s*orgId/g) || [];
  assert.ok(
    matches.length >= 2,
    `Expected at least 2 organisationId == orgId member rule checks, found ${matches.length}`
  );
});

test('Candidate revision explicitly gates known automatic startup jobs without disabling production defaults', () => {
  const source = fs.readFileSync(path.resolve(process.cwd(), 'server.ts'), 'utf8');
  const startup = source.slice(source.indexOf('async function startServer()'));
  assert.match(startup, /const candidateMode = process\.env\.PBOS_CANDIDATE_MODE === '1'/);
  assert.match(startup, /if \(!candidateMode && configuredProductionUrl\)/);
  const schedulers = startup.match(/if \(!candidateMode && !\(process\.env\.NODE_ENV === 'test' && process\.env\.PBOS_TEST_HARNESS === '1'\)\) \{([\s\S]*?)\n  \}/);
  assert.ok(schedulers);
  for (const call of ['gbpSyncManager.start()', 'geminiDataAnalyst.startSchedulerHeartbeat()', 'startReviewResponderScheduler()', 'startMasterUpgradeScheduler()', 'startComplianceDeadlineScheduler()']) {
    assert.ok(schedulers[1].includes(call), call);
  }
  assert.doesNotMatch(startup, /makeDaily6AmScheduler\s*\.\s*start\s*\(/);
  // POS now owns receipt delivery independently; no PBOS receipt recovery may start.
  assert.doesNotMatch(startup, /startPbosReceiptRecoveryWorker\s*\(/);
  assert.doesNotMatch(source, /import[^\n]*startPbosReceiptRecoveryWorker/);
  assert.match(startup, /const stopWhatsappInboxWorker = !candidateMode &&/);
  assert.match(startup, /const stopWebsiteMonitoring = candidateMode \? async \(\) => \{\} : startConfiguredWebsiteMonitoring\(process.env\)/);
});
