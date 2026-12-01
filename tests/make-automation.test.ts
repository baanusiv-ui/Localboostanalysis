import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import {
  createInMemoryPbosAdapter,
  PBOS_FIRESTORE_COLLECTIONS as C,
  setPbosPersistenceAdapterForTests,
} from '../src/services/pbos-firestore-store.ts';
import { decideGrowthContentQueueItem } from '../src/services/digital-growth-engine.ts';
import {
  DEFAULT_MAKE_SCENARIO_ID,
  DEFAULT_MAKE_WEBHOOK_URL,
  dispatchApprovedContentToMake,
  generateSocialPostWriterPackage,
  getImportableMakeBlueprints,
  getMakeAutomationWorkspace,
  getOrCreateMakeConfig,
  handleMakeAnalyticsCallback,
  handleMakeExecutionCallback,
  MAKE_FREE_PLAN_LIMITS,
  retryMakeJob,
  runDaily6AmIstContentCheck,
  testMakeConnection,
  updateMakeAutomationConfig,
  validateMakeWebhookUrl,
  verifyInboundMakeCallbackAuth,
  verifyMakeWorkflowScope,
  resolveMakeServerCredentials,
} from '../src/services/make-automation-engine.ts';

function createMockPostWriterAi(capturePrompt?: (prompt: string) => void) {
  return {
    models: {
      generateContent: async (args: any) => {
        if (capturePrompt) {
          capturePrompt(String(args?.contents || ''));
        }
        return {
          text: JSON.stringify({
            title: 'Valayapatty 5 AM Brass Davara Filter Coffee',
            hook: 'வளையப்பட்டி திருச்சி சாலையில் காலை 5 மணிக்கு சுடச்சுட பில்டர் காபி தயார்!',
            alternativeHooks: [
              'Long Salem–Trichy highway drive? Pause at 3/15 Trichy Road for fresh Filter Coffee ₹20.',
              'Karupatti Coffee ₹30 — pure palm jaggery warmth brewed fresh in Valayapatty.',
              'அதிகாலை பயணம் இனிதாக இருக்க பானகம் கஃபே பில்டர் காபி ஒரு கப் போதும்!',
            ],
            captionOrBody:
              'வளையப்பட்டி, நாமக்கல் — 3/15 திருச்சி சாலையில் உள்ள பானகம் கஃபேயில் காலை 5:00 முதல் இரவு 8:00 வரை பாரம்பரிய பில்டர் காபி (₹20), கருப்பட்டி காபி (₹30) மற்றும் பானகம் (₹30) கிடைக்கும்.',
            cta: 'Stop by 3/15 Trichy Road, Valayapatty or WhatsApp +91 7871797171.',
            hashtags: [
              '#PaanagamCafe',
              '#Valayapatty',
              '#Namakkal',
              '#TrichyRoad',
              '#FilterCoffee',
              '#பானகம்',
            ],
            imagePrompt:
              'Authentic South Indian brass davara tumbler steaming with frothy filter coffee on a warm wooden cafe counter, soft 6 AM morning light.',
            videoScript:
              '[0-4s] Slow pour from brass davara tumbler. [4-15s] Commuter smiling at Trichy Road cafe counter. VO: காலை 5 மணி பில்டர் காபி — பானகம் கஃபே வளையப்பட்டி.',
          }),
        };
      },
    },
  };
}

test('1. Metricool dependencies removed from digital growth, routes, navigation, and dashboard', () => {
  const checkedFiles = [
    'src/services/digital-growth-engine.ts',
    'src/routes/digital-growth.ts',
    'src/components/growth/DigitalGrowthDashboard.tsx',
    'src/config/navigation.ts',
  ];
  for (const relPath of checkedFiles) {
    const absPath = path.resolve(process.cwd(), relPath);
    const content = fs.readFileSync(absPath, 'utf8');
    assert.equal(
      /metricool/i.test(content),
      false,
      `Found forbidden Metricool reference in ${relPath}`
    );
  }
});

test('2. Make SSRF guard, encrypted config, secret rotation, and Free Plan limits enforcement', async () => {
  delete process.env.PBOS_ALLOW_LOCALHOST_AUDIT_FOR_TESTS;
  assert.equal(validateMakeWebhookUrl('http://127.0.0.1:8080/hook').valid, false);
  assert.equal(validateMakeWebhookUrl('http://169.254.169.254/latest/meta-data').valid, false);
  assert.equal(validateMakeWebhookUrl('http://hook.eu2.make.com/abc').valid, false);
  assert.equal(validateMakeWebhookUrl('https://hook.eu2.make.com/samplewebhook123').valid, true);

  const adapter = createInMemoryPbosAdapter();
  setPbosPersistenceAdapterForTests(adapter);

  try {
    const saveRes = await updateMakeAutomationConfig({
      outletId: 'valayapatty-main',
      actorUid: 'owner_1',
      patch: {
        webhookUrl: 'https://hook.eu2.make.com/paanagam123456',
        webhookAuthToken: 'mk_live_token_secret_99',
        rotateCallbackSecret: true,
        activeScenariosCount: 3, // Exceeds Make Free Plan 2-scenario limit
      },
      adapter,
    });

    assert.equal(saveRes.config.webhookConfigured, true);
    assert.equal(saveRes.config.hasWebhookAuthToken, true);
    assert.equal(saveRes.config.hasCallbackSecret, true);
    assert.ok(saveRes.issuedCallbackSecretOnce?.startsWith('pmk_'));
    assert.ok(saveRes.paidPlanWarning, 'Must report paid-plan requirement when >2 scenarios requested');
    assert.equal(saveRes.config.activeScenariosCount, MAKE_FREE_PLAN_LIMITS.maxActiveScenarios);
    assert.equal(saveRes.config.freeTier.monthlyCreditsLimit, 1000);
  } finally {
    setPbosPersistenceAdapterForTests(null);
  }
});

test('3. Social Media Post Writer generates hook, 3 alternative hooks, CTA, image prompt, and applies collected analytics', async () => {
  const adapter = createInMemoryPbosAdapter();
  setPbosPersistenceAdapterForTests(adapter);

  try {
    // Seed real Make analytics feedback first
    await handleMakeAnalyticsCallback({
      outletId: 'valayapatty-main',
      payload: {
        workflowType: 'analytics_collect',
        metrics: [
          {
            platform: 'instagram',
            externalPostId: 'ig_post_881',
            language: 'bilingual',
            hookUsed: 'காலை 5 மணிக்கு திருச்சி சாலையில் சூடான பில்டர் காபி!',
            topicOrTheme: 'Karupatti Coffee ₹30',
            postedHourIst: 6,
            impressions: 1200,
            reach: 940,
            likes: 85,
            comments: 14,
            shares: 9,
            clicks: 22,
          },
        ],
      },
      adapter,
    });

    let capturedPrompt = '';
    const res = await generateSocialPostWriterPackage({
      outletId: 'valayapatty-main',
      channel: 'make_router',
      language: 'bilingual',
      topic: 'Morning Highway Filter Coffee & Karupatti Coffee',
      actorUid: 'owner_1',
      adapter,
      aiClientOverride: createMockPostWriterAi((p) => {
        capturedPrompt = p;
      }),
    });

    assert.equal(res.insightsUsed.hasObservedData, true);
    assert.equal(res.insightsUsed.totalObservedReach, 940);
    assert.equal(res.insightsUsed.totalObservedEngagements, 130);
    assert.ok(capturedPrompt.includes('Observed 1 synced post(s), 940 reach, 130 engagements'));
    assert.ok(capturedPrompt.includes('Karupatti Coffee'));

    assert.equal(res.item.approvalStatus, 'pending_human_approval');
    assert.equal(res.item.requiresHumanApproval, true);
    assert.ok(res.item.hook && res.item.hook.length > 5);
    assert.equal(res.item.alternativeHooks?.length, 3);
    assert.ok(res.item.cta && res.item.cta.includes('+91 7871797171'));
    assert.ok(res.item.imagePrompt && res.item.imagePrompt.includes('brass davara'));
    assert.ok(res.item.videoScript && res.item.videoScript.length > 10);
  } finally {
    setPbosPersistenceAdapterForTests(null);
  }
});

test('4. Daily 6:00 AM IST scheduler runs once per IST date after 06:00 IST and prevents duplicate batches', async () => {
  const adapter = createInMemoryPbosAdapter();
  setPbosPersistenceAdapterForTests(adapter);

  try {
    await updateMakeAutomationConfig({
      outletId: 'valayapatty-main',
      actorUid: 'owner_1',
      patch: { autoDaily6AmIstEnabled: true },
      adapter,
    });

    // 00:29 UTC = 05:59 IST -> too early
    const before6 = await runDaily6AmIstContentCheck({
      outletId: 'valayapatty-main',
      forceManual: false,
      now: new Date('2026-11-30T00:29:00.000Z'),
      adapter,
      aiClientOverride: createMockPostWriterAi(),
    });
    assert.equal(before6.executed, false);
    assert.equal(before6.skippedReason, 'before_0600_ist');
    assert.equal(before6.istDate, '2026-11-30');

    // 00:31 UTC = 06:01 IST -> executes once
    const at601 = await runDaily6AmIstContentCheck({
      outletId: 'valayapatty-main',
      forceManual: false,
      now: new Date('2026-11-30T00:31:00.000Z'),
      adapter,
      aiClientOverride: createMockPostWriterAi(),
    });
    assert.equal(at601.executed, true);
    assert.equal(at601.istDate, '2026-11-30');
    assert.equal(at601.item?.dailyBatchIstDate, '2026-11-30');
    assert.equal(at601.item?.approvalStatus, 'pending_human_approval');

    // 01:00 UTC = 06:30 IST -> skipped as already generated today
    const secondRun = await runDaily6AmIstContentCheck({
      outletId: 'valayapatty-main',
      forceManual: false,
      now: new Date('2026-11-30T01:00:00.000Z'),
      adapter,
      aiClientOverride: createMockPostWriterAi(),
    });
    assert.equal(secondRun.executed, false);
    assert.equal(secondRun.skippedReason, 'already_generated_today_ist');
  } finally {
    setPbosPersistenceAdapterForTests(null);
  }
});

test('5. Dry-run Make webhook handshake, approval gate, idempotent live dispatch, callbacks, scope guard, and retry cap', async () => {
  const receivedRequests: Array<{ headers: http.IncomingHttpHeaders; body: any; rawBody: string }> = [];
  let forceServerStatus = 200;

  const server = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (chunk) => chunks.push(Buffer.from(chunk)));
    req.on('end', () => {
      const rawBody = Buffer.concat(chunks).toString('utf8');
      let parsed: any = {};
      try {
        parsed = JSON.parse(rawBody);
      } catch {
        parsed = {};
      }
      receivedRequests.push({ headers: req.headers, body: parsed, rawBody });
      res.writeHead(forceServerStatus, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ accepted: forceServerStatus < 400, dryRun: Boolean(parsed?.dryRun) }));
    });
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const addr = server.address();
  const port = typeof addr === 'object' && addr ? addr.port : 0;

  const adapter = createInMemoryPbosAdapter();
  setPbosPersistenceAdapterForTests(adapter);
  process.env.PBOS_ALLOW_LOCALHOST_AUDIT_FOR_TESTS = '1';

  try {
    const hookUrl = `http://127.0.0.1:${port}/make-webhook`;
    const cfgSave = await updateMakeAutomationConfig({
      outletId: 'valayapatty-main',
      actorUid: 'owner_1',
      patch: {
        webhookUrl: hookUrl,
        webhookAuthToken: 'outbound_secret_token_123',
        rotateCallbackSecret: true,
      },
      adapter,
    });
    const callbackSecret = cfgSave.issuedCallbackSecretOnce!;

    // A) Dry-run connection test
    const connTest = await testMakeConnection({
      outletId: 'valayapatty-main',
      actorUid: 'owner_1',
      dryRun: true,
      adapter,
    });
    assert.equal(connTest.ok, true);
    assert.equal(connTest.webhookAccepted, true);
    assert.equal(connTest.dryRun, true);
    assert.equal(connTest.job.status, 'webhook_accepted');
    assert.equal(receivedRequests[0]?.body?.dryRun, true);
    assert.ok(String(receivedRequests[0]?.headers['x-paanagam-signature']).startsWith('sha256='));

    // B) Generate draft -> pending approval MUST block Make dispatch
    const generated = await generateSocialPostWriterPackage({
      outletId: 'valayapatty-main',
      channel: 'make_router',
      language: 'bilingual',
      topic: 'Evening Bun Muska & Coffee',
      actorUid: 'owner_1',
      adapter,
      aiClientOverride: createMockPostWriterAi(),
    });

    await assert.rejects(
      () =>
        dispatchApprovedContentToMake({
          outletId: 'valayapatty-main',
          itemId: generated.item.id,
          dryRun: true,
          actorUid: 'owner_1',
          adapter,
        }),
      (err: any) => err?.code === 'APPROVAL_REQUIRED' && err?.statusCode === 403
    );

    // C) Admin approves draft -> Dry-run dispatch succeeds WITHOUT publishing live post
    await decideGrowthContentQueueItem({
      outletId: 'valayapatty-main',
      itemId: generated.item.id,
      decision: 'approve',
      actorUid: 'owner_1',
      adapter,
    });

    const dryDispatch = await dispatchApprovedContentToMake({
      outletId: 'valayapatty-main',
      itemId: generated.item.id,
      dryRun: true,
      actorUid: 'owner_1',
      callbackBaseUrl: 'https://paanagam.local',
      adapter,
    });
    assert.equal(dryDispatch.ok, true);
    assert.equal(dryDispatch.job.dryRun, true);
    assert.equal(dryDispatch.job.status, 'dry_run_passed');
    assert.equal(dryDispatch.item.approvalStatus, 'approved_ready');
    assert.equal(dryDispatch.item.lastDryRunJobId, dryDispatch.job.jobId);

    // D) Live dispatch (simulated to local test webhook, no real FB/IG API called) + duplicate protection
    const liveDispatch1 = await dispatchApprovedContentToMake({
      outletId: 'valayapatty-main',
      itemId: generated.item.id,
      dryRun: false,
      actorUid: 'owner_1',
      callbackBaseUrl: 'https://paanagam.local',
      adapter,
    });
    assert.equal(liveDispatch1.ok, true);
    assert.equal(liveDispatch1.duplicatePrevented, false);
    assert.equal(liveDispatch1.job.status, 'dispatched');

    const liveDispatch2 = await dispatchApprovedContentToMake({
      outletId: 'valayapatty-main',
      itemId: generated.item.id,
      dryRun: false,
      actorUid: 'owner_1',
      adapter,
    });
    assert.equal(liveDispatch2.duplicatePrevented, true);
    assert.equal(liveDispatch2.job.jobId, liveDispatch1.job.jobId);

    // E) Callback auth & strict POS/Website/SOP scope guard
    const badAuth = await verifyInboundMakeCallbackAuth({
      outletId: 'valayapatty-main',
      headers: { 'x-make-callback-secret': 'wrong_secret' },
      rawBody: '{}',
      adapter,
    });
    assert.equal(badAuth.authorized, false);

    const goodSecretAuth = await verifyInboundMakeCallbackAuth({
      outletId: 'valayapatty-main',
      headers: { 'x-make-callback-secret': callbackSecret },
      rawBody: '{}',
      adapter,
    });
    assert.equal(goodSecretAuth.authorized, true);

    const cbPayload = JSON.stringify({
      jobId: liveDispatch1.job.jobId,
      outletId: 'valayapatty-main',
      status: 'succeeded',
    });
    const hmacSig = crypto.createHmac('sha256', callbackSecret).update(cbPayload).digest('hex');
    const goodHmacAuth = await verifyInboundMakeCallbackAuth({
      outletId: 'valayapatty-main',
      headers: { 'x-paanagam-signature': `sha256=${hmacSig}` },
      rawBody: cbPayload,
      adapter,
    });
    assert.equal(goodHmacAuth.authorized, true);

    assert.equal(verifyMakeWorkflowScope({ workflowType: 'social_publish', targetDomain: 'pbosBills' }).allowed, false);
    assert.equal(verifyMakeWorkflowScope({ workflowType: 'social_publish', targetDomain: 'sop' }).allowed, false);
    assert.equal(verifyMakeWorkflowScope({ workflowType: 'website_overwrite' }).allowed, false);

    await assert.rejects(
      () =>
        handleMakeExecutionCallback({
          outletId: 'valayapatty-main',
          payload: {
            jobId: liveDispatch1.job.jobId,
            targetCollection: 'pbosOrders',
          },
          adapter,
        }),
      (err: any) => err?.code === 'MAKE_SCOPE_VIOLATION' && err?.statusCode === 403
    );

    // F) Valid execution callback records postIds, updates item to published, and deduplicates repeat callbackEventId
    const cbRes1 = await handleMakeExecutionCallback({
      outletId: 'valayapatty-main',
      payload: {
        jobId: liveDispatch1.job.jobId,
        callbackEventId: 'cb_evt_001',
        status: 'succeeded',
        creditsUsed: 6,
        postIds: {
          facebook: 'fb_post_101',
          instagram: 'ig_media_202',
          google_business: 'locations/1/localPosts/303',
        },
      },
      adapter,
    });
    assert.equal(cbRes1.duplicateCallback, false);
    assert.equal(cbRes1.job.status, 'succeeded');
    assert.equal(cbRes1.job.postIds.facebook, 'fb_post_101');
    assert.equal(cbRes1.job.postIds.instagram, 'ig_media_202');

    const cbResDup = await handleMakeExecutionCallback({
      outletId: 'valayapatty-main',
      payload: {
        jobId: liveDispatch1.job.jobId,
        callbackEventId: 'cb_evt_001',
        status: 'succeeded',
      },
      adapter,
    });
    assert.equal(cbResDup.duplicateCallback, true);

    const publishedItem = await adapter.getDoc<any>(C.growthContentQueue, generated.item.id);
    assert.equal(publishedItem?.approvalStatus, 'published');
    assert.equal(publishedItem?.publishedPostIds?.instagram, 'ig_media_202');

    // G) Failed job retry limit (max 3 retries)
    forceServerStatus = 500;
    const gen2 = await generateSocialPostWriterPackage({
      outletId: 'valayapatty-main',
      channel: 'make_router',
      language: 'en',
      topic: 'Sunday Morning Coffee Drive',
      actorUid: 'owner_1',
      adapter,
      aiClientOverride: createMockPostWriterAi(),
    });
    await decideGrowthContentQueueItem({
      outletId: 'valayapatty-main',
      itemId: gen2.item.id,
      decision: 'approve',
      actorUid: 'owner_1',
      adapter,
    });
    const failedDispatch = await dispatchApprovedContentToMake({
      outletId: 'valayapatty-main',
      itemId: gen2.item.id,
      dryRun: false,
      actorUid: 'owner_1',
      adapter,
    });
    assert.equal(failedDispatch.ok, false);
    assert.equal(failedDispatch.job.status, 'failed');

    for (let attempt = 1; attempt <= 3; attempt++) {
      const r = await retryMakeJob({
        outletId: 'valayapatty-main',
        jobId: failedDispatch.job.jobId,
        actorUid: 'owner_1',
        adapter,
      });
      assert.equal(r.job.retryCount, attempt);
    }

    await assert.rejects(
      () =>
        retryMakeJob({
          outletId: 'valayapatty-main',
          jobId: failedDispatch.job.jobId,
          actorUid: 'owner_1',
          adapter,
        }),
      (err: any) => err?.code === 'MAKE_RETRY_LIMIT_REACHED' && err?.statusCode === 429
    );

    // H) Workspace snapshot & Importable blueprints check
    const workspace = await getMakeAutomationWorkspace({
      outletId: 'valayapatty-main',
      appBaseUrl: 'https://paanagam.local',
      adapter,
    });
    assert.equal(workspace.scenarioReadiness.lastDryRunPassed, true);
    assert.equal(workspace.scenarioReadiness.publishedCount, 1);
    assert.ok(workspace.errorLogs.length >= 1);

    const bp = getImportableMakeBlueprints({
      appBaseUrl: 'https://paanagam.local',
      outletId: 'valayapatty-main',
    });
    assert.equal(bp.freePlanDesignNotes.maxActiveScenarios, 2);
    assert.equal(bp.freePlanDesignNotes.monthlyCreditsLimit, 1000);
    const modulesJson = JSON.stringify(bp.blueprints);
    assert.ok(modulesJson.includes('gateway:CustomWebHook'));
    assert.ok(modulesJson.includes('facebook-pages:CreatePost'));
    assert.ok(modulesJson.includes('instagram-business:CreatePhotoPost'));
    assert.ok(modulesJson.includes('google-my-business:createLocalPost'));
    assert.ok(modulesJson.includes('/api/v1/make/callbacks/execution'));
    assert.ok(modulesJson.includes('/api/v1/make/callbacks/analytics'));
  } finally {
    delete process.env.PBOS_ALLOW_LOCALHOST_AUDIT_FOR_TESTS;
    setPbosPersistenceAdapterForTests(null);
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test('6. Uses active default Webhook URL & Scenario ID 10258030, migrates retired config, rejects Scenario ID as token, and logs HTTP 410/200 cleanly', async () => {
  const adapter = createInMemoryPbosAdapter();
  setPbosPersistenceAdapterForTests(adapter);

  try {
    // Default config uses the active Webhook URL and Scenario ID 10258030
    const initialCfg = await getOrCreateMakeConfig({
      outletId: 'valayapatty-main',
      adapter,
    });
    assert.equal(resolveMakeServerCredentials(initialCfg).webhookUrl, DEFAULT_MAKE_WEBHOOK_URL);
    assert.equal(initialCfg.scenarioId, DEFAULT_MAKE_SCENARIO_ID);
    assert.equal(resolveMakeServerCredentials(initialCfg).webhookUrl, 'https://hook.eu2.make.com/u915uzopwskyltid3vk1nsmm5db1y08o');
    assert.equal(initialCfg.scenarioId, '10258030');

    // Persisted deprecated config (vf2z... / 10237607) auto-migrates cleanly to active config
    await adapter.setDoc(C.makeConfig, 'valayapatty-main', {
      ...initialCfg,
      webhookUrl: 'https://hook.eu2.make.com/vf2zmus79yh32z8krhgm8kkh2pjjt0il',
      scenarioId: '10237607',
      scenarioStatus: 'error',
      lastErrorMessage: 'Make webhook returned HTTP 410: Webhook is no longer active.',
    });
    const migratedCfg = await getOrCreateMakeConfig({
      outletId: 'valayapatty-main',
      adapter,
    });
    assert.equal(resolveMakeServerCredentials(migratedCfg).webhookUrl, DEFAULT_MAKE_WEBHOOK_URL);
    assert.equal(migratedCfg.scenarioId, DEFAULT_MAKE_SCENARIO_ID);
    assert.equal(migratedCfg.scenarioStatus, 'draft');
    assert.equal(migratedCfg.lastErrorMessage, null);

    // Reject setting Outbound Webhook Auth Token to Scenario ID (10258030)
    await assert.rejects(
      () =>
        updateMakeAutomationConfig({
          outletId: 'valayapatty-main',
          actorUid: 'owner_1',
          patch: {
            webhookUrl: DEFAULT_MAKE_WEBHOOK_URL,
            scenarioId: DEFAULT_MAKE_SCENARIO_ID,
            webhookAuthToken: DEFAULT_MAKE_SCENARIO_ID,
          },
          adapter,
        }),
      (err: any) => err?.code === 'INVALID_MAKE_AUTH_TOKEN' && err?.statusCode === 400
    );

    // Save valid config with a separate token, then clear it
    const saved = await updateMakeAutomationConfig({
      outletId: 'valayapatty-main',
      actorUid: 'owner_1',
      patch: {
        webhookUrl: DEFAULT_MAKE_WEBHOOK_URL,
        scenarioId: DEFAULT_MAKE_SCENARIO_ID,
        webhookAuthToken: 'separate_make_secret_token',
      },
      adapter,
    });
    assert.equal(saved.config.hasWebhookAuthToken, true);
    assert.equal(saved.config.authTokenMatchesScenarioId, false);

    const configured = await updateMakeAutomationConfig({
      outletId: 'valayapatty-main',
      actorUid: 'owner_1',
      patch: {
        webhookUrl: DEFAULT_MAKE_WEBHOOK_URL,
        scenarioId: DEFAULT_MAKE_SCENARIO_ID,
        webhookAuthToken: 'valid_test_token',
        rotateCallbackSecret: true,
        scenarioStatus: 'active',
      },
      adapter,
    });
    assert.equal(configured.config.hasWebhookAuthToken, true);
    assert.equal(configured.config.hasCallbackSecret, true);

    // Simulate Make.com HTTP 410 "Webhook is no longer active." dry-run response
    const res410 = await testMakeConnection({
      outletId: 'valayapatty-main',
      actorUid: 'owner_1',
      webhookUrlOverride: DEFAULT_MAKE_WEBHOOK_URL,
      dryRun: true,
      adapter,
      fetchImpl: (async () => ({
        status: 410,
        ok: false,
        headers: new Headers(),
        text: async () => 'Webhook is no longer active.',
      })) as any,
    });

    assert.equal(res410.ok, false);
    assert.equal(res410.connected, false);
    assert.equal(res410.dryRun, true);
    assert.equal(res410.httpStatus, 410);
    assert.equal(res410.job.status, 'failed');
    assert.equal(res410.job.creditsEstimated, 0);
    assert.equal(res410.job.creditsReported, null);
    assert.ok(res410.message.includes('HTTP 410'));
    assert.ok(res410.message.includes('10258030'));

    // Simulate HTTP 200 dry-run success on active webhook
    const res200 = await testMakeConnection({
      outletId: 'valayapatty-main',
      actorUid: 'owner_1',
      webhookUrlOverride: DEFAULT_MAKE_WEBHOOK_URL,
      dryRun: true,
      adapter,
      fetchImpl: (async () => ({
        status: 200,
        ok: true,
        headers: new Headers(),
        text: async () => JSON.stringify({ status: 'completed' }),
      })) as any,
    });
    assert.equal(res200.ok, true);
    assert.equal(res200.webhookAccepted, true);
    assert.equal(res200.httpStatus, 200);
    assert.equal(res200.job.status, 'webhook_accepted');

    const ws = await getMakeAutomationWorkspace({
      outletId: 'valayapatty-main',
      appBaseUrl: 'https://paanagam.local',
      adapter,
    });
    assert.equal(ws.executionHistory.length, 2);
    assert.equal(ws.errorLogs.length, 1);
    assert.equal(ws.scenarioReadiness.lastDryRunPassed, true);
    assert.equal(ws.scenarioReadiness.overallReady, true);
    assert.equal(ws.config.webhookUrl, '');
    assert.equal(ws.config.webhookConfigured, true);
    assert.ok(ws.config.webhookUrlMasked && ws.config.webhookUrlMasked.includes('hook.eu2.make.com'));
    assert.equal(ws.config.scenarioId, DEFAULT_MAKE_SCENARIO_ID);
  } finally {
    setPbosPersistenceAdapterForTests(null);
  }
});

