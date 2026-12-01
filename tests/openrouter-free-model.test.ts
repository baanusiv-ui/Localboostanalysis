import assert from 'node:assert/strict';
import {
  AI_TASK_CATALOG,
  AiProviderError,
  DEFAULT_OPENROUTER_FREE_MODEL,
  __setAiProviderAdaptersForTest,
  analyseReviews,
  generateStructuredOutput,
  generateText,
  generateTextStream,
  getActiveAiProviderSummary,
  getAiAdminState,
  getDefaultMaxTokens,
  getDefaultTemperature,
  getEnvDefaultAiConfig,
  getTimeoutMs,
  healthCheck,
  isFreeOpenRouterModel,
  resetAiProviderAdaptersForTest,
  resetRestaurantAiConfig,
  resolveOpenRouterApiKeySync,
  resolveOpenRouterSiteUrl,
  updateRestaurantAiConfig,
} from '../src/services/ai-provider.ts';
import {
  __setPoyoTransportForTest,
  generatePoyoCampaignImage,
  getPoyoProviderStatus,
  resetPoyoTransportForTest,
} from '../src/services/poyo-image-provider.ts';

async function runOpenRouterFreeModelAcceptanceSuite() {
  console.log('=== LOCALBOOST AI — OPENROUTER FREE MODEL ACCEPTANCE SUITE (10 TESTS) ===\n');

  const originalEnv = { ...process.env };
  const originalFetch = globalThis.fetch;

  const restoreAll = () => {
    process.env = { ...originalEnv };
    globalThis.fetch = originalFetch;
    resetAiProviderAdaptersForTest();
    resetPoyoTransportForTest();
  };

  try {
    // Establish baseline env matching Section 1 specification
    process.env.AI_PRIMARY_PROVIDER = 'openrouter';
    delete process.env.AI_FALLBACK_PROVIDER;
    delete process.env.AI_FALLBACK_ENABLED;
    delete process.env.OPENROUTER_DEFAULT_MODEL;
    delete process.env.OPENROUTER_BASE_URL;
    delete process.env.OPENROUTER_SITE_URL;
    delete process.env.APP_URL;
    delete process.env.OPENROUTER_APP_NAME;
    delete process.env.AI_REQUEST_TIMEOUT;
    delete process.env.AI_TEMPERATURE;
    delete process.env.AI_MAX_TOKENS;
    delete process.env.AI_ENVIRONMENT;
    delete process.env.GEMINI_API_KEY;
    delete process.env.OPENAI_API_KEY;
    delete process.env.POYO_API_KEY;

    const RESTAURANT_ID = 9201;
    const OWNER_UID = 'uid-or-free-test';
    const TEST_KEY = 'sk-or-v1-freeacceptancetest1122334455667788';

    // ------------------------------------------------------------------------
    // TEST 1: OpenRouter API key loads successfully from env (never hardcoded or leaked)
    // ------------------------------------------------------------------------
    {
      process.env.OPENROUTER_API_KEY = TEST_KEY;
      process.env.AI_ENVIRONMENT = 'development';
      const resolved = resolveOpenRouterApiKeySync(RESTAURANT_ID);
      assert.equal(resolved.apiKey, TEST_KEY, 'Expected OPENROUTER_API_KEY to load from process.env');
      assert.equal(resolved.source, 'env', 'Expected key source to be env');

      await resetRestaurantAiConfig({
        restaurantId: RESTAURANT_ID,
        ownerUid: OWNER_UID,
        idToken: 'test-token',
      });

      const summary = getActiveAiProviderSummary(RESTAURANT_ID);
      const adminState = await getAiAdminState({
        restaurantId: RESTAURANT_ID,
        ownerUid: OWNER_UID,
        idToken: 'test-token',
      });

      assert.equal(summary.openrouterConfigured, true);
      assert.ok(!JSON.stringify(summary).includes(TEST_KEY), 'Raw key must never leak in summary');
      assert.ok(!JSON.stringify(adminState).includes(TEST_KEY), 'Raw key must never leak in adminState');
      console.log('✓ 1. OpenRouter API key loads securely from env and never leaks to frontend payloads');
    }

    // ------------------------------------------------------------------------
    // TEST 2: Free model (openrouter/free) is selected by default across all tasks
    // ------------------------------------------------------------------------
    {
      const defaults = getEnvDefaultAiConfig();
      assert.equal(defaults.primaryProvider, 'openrouter');
      assert.equal(defaults.alternateProvider, 'none');
      assert.equal(defaults.fallbackEnabled, false);
      assert.equal(defaults.openrouterModel, 'openrouter/free');
      assert.equal(DEFAULT_OPENROUTER_FREE_MODEL, 'openrouter/free');
      assert.equal(isFreeOpenRouterModel('openrouter/free'), true);
      assert.equal(isFreeOpenRouterModel('meta-llama/llama-3.3-70b-instruct:free'), true);
      assert.equal(isFreeOpenRouterModel('openai/gpt-oss-20b'), false);
      assert.equal(getTimeoutMs(), 120_000);
      assert.equal(getDefaultTemperature(), 0.7);
      assert.equal(getDefaultMaxTokens(), 2000);
      assert.equal(resolveOpenRouterSiteUrl(), 'http://localhost');

      assert.equal(AI_TASK_CATALOG.length, 10);
      for (const task of AI_TASK_CATALOG) {
        assert.equal(
          task.defaultModel,
          'openrouter/free',
          `Task ${task.taskId} must default to openrouter/free`
        );
      }

      const summary = getActiveAiProviderSummary(RESTAURANT_ID);
      assert.equal(summary.provider, 'openrouter');
      assert.equal(summary.model, 'openrouter/free');
      assert.equal(summary.isFreeModel, true);
      assert.equal(summary.freeModelStatus.status, 'active');
      assert.equal(summary.freeModelStatus.paidFallbackBlocked, true);
      console.log('✓ 2. Free model (openrouter/free) & defaults selected across all 10 AI tasks');
    }

    // ------------------------------------------------------------------------
    // TEST 3: Test text generation works (non-streaming AND SSE streaming)
    // ------------------------------------------------------------------------
    {
      let capturedUrl = '';
      let capturedHeaders: Record<string, string> = {};
      let capturedBody: any = null;

      globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
        capturedUrl = String(url);
        capturedHeaders = (init?.headers as Record<string, string>) || {};
        capturedBody = init?.body ? JSON.parse(String(init.body)) : null;

        if (capturedBody?.stream) {
          const encoder = new TextEncoder();
          const sse = [
            'data: {"choices":[{"delta":{"content":"Vanakkam "}}]}\n\n',
            'data: {"choices":[{"delta":{"content":"LocalBoost AI!"}}],"usage":{"prompt_tokens":12,"completion_tokens":6,"total_tokens":18}}\n\n',
            'data: [DONE]\n\n',
          ].join('');
          const stream = new ReadableStream({
            start(controller) {
              controller.enqueue(encoder.encode(sse));
              controller.close();
            },
          });
          return new Response(stream, {
            status: 200,
            headers: { 'Content-Type': 'text/event-stream' },
          });
        }

        return new Response(
          JSON.stringify({
            id: 'gen-free-1',
            model: 'openrouter/free',
            choices: [{ message: { content: 'Fresh filter coffee brewed at sunrise.' } }],
            usage: { prompt_tokens: 14, completion_tokens: 8, total_tokens: 22 },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }) as typeof fetch;

      const textRes = await generateText({
        restaurantId: RESTAURANT_ID,
        ownerUid: OWNER_UID,
        idToken: 'test-token',
        moduleId: 'growth_consultant',
        agentName: 'Growth Consultant Probe',
        promptId: 'free_text_probe',
        systemPrompt: 'You are a restaurant growth advisor.',
        userPrompt: 'Write one crisp sentence about morning filter coffee.',
      });

      assert.equal(capturedUrl, 'https://openrouter.ai/api/v1/chat/completions');
      assert.equal(capturedHeaders['Authorization'], `Bearer ${TEST_KEY}`);
      assert.equal(capturedHeaders['Content-Type'], 'application/json');
      assert.equal(capturedHeaders['HTTP-Referer'], 'http://localhost');
      assert.equal(capturedHeaders['X-Title'], 'LocalBoost AI');
      assert.equal(capturedBody.model, 'openrouter/free');
      assert.equal(capturedBody.temperature, 0.7);
      assert.equal(capturedBody.max_tokens, 2000);
      assert.equal(textRes.provider, 'openrouter');
      assert.equal(textRes.model, 'openrouter/free');
      assert.equal(textRes.estimatedCostUsd, 0);
      assert.equal(textRes.response, 'Fresh filter coffee brewed at sunrise.');

      // Verify SSE streaming
      const chunks: string[] = [];
      const streamRes = await generateTextStream({
        restaurantId: RESTAURANT_ID,
        ownerUid: OWNER_UID,
        idToken: 'test-token',
        moduleId: 'growth_consultant',
        agentName: 'Growth Consultant Stream Probe',
        promptId: 'free_stream_probe',
        systemPrompt: 'Greet the owner.',
        userPrompt: 'Say hello.',
        onStreamChunk: (chunk) => chunks.push(chunk),
      });

      assert.equal(capturedBody.stream, true);
      assert.deepEqual(chunks, ['Vanakkam ', 'LocalBoost AI!']);
      assert.equal(streamRes.response, 'Vanakkam LocalBoost AI!');
      assert.equal(streamRes.tokenUsage.totalTokens, 18);
      console.log('✓ 3. Text generation works (non-streaming & SSE streaming on POST /chat/completions)');
    }

    // ------------------------------------------------------------------------
    // TEST 4: Tamil caption generation works through openrouter/free
    // ------------------------------------------------------------------------
    {
      let usedModel = '';
      globalThis.fetch = (async (_url: string | URL | Request, init?: RequestInit) => {
        const body = init?.body ? JSON.parse(String(init.body)) : {};
        usedModel = body.model;
        return new Response(
          JSON.stringify({
            model: body.model,
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    tamilCaption: 'மதுரை மட்டன் கறி தோசை இன்று மாலை சுடச்சுட தயார்! குடும்பத்துடன் சுவைக்க வாருங்கள்.',
                    hashtags: ['#MaduraiKariDosa', '#TamilFood', '#LocalBoost'],
                  }),
                },
              },
            ],
            usage: { prompt_tokens: 35, completion_tokens: 28, total_tokens: 63 },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }) as typeof fetch;

      const res = await generateStructuredOutput<{ tamilCaption: string; hashtags: string[] }>({
        restaurantId: RESTAURANT_ID,
        ownerUid: OWNER_UID,
        idToken: 'test-token',
        moduleId: 'content_studio',
        agentName: 'Tamil Caption Agent',
        promptId: 'cs_tamil_caption',
        taskType: 'caption_generation',
        systemPrompt: 'Write natural Tamil-first restaurant marketing copy.',
        userPrompt: 'Promote Madurai Kari Dosa for dinner.',
        validate: (d: any) => d,
      });

      assert.equal(usedModel, 'openrouter/free');
      assert.equal(res.provider, 'openrouter');
      assert.ok(/[\u0B80-\u0BFF]/.test(res.response.tamilCaption), 'Expected Tamil Unicode script');
      console.log('✓ 4. Tamil caption generation works via openrouter/free');
    }

    // ------------------------------------------------------------------------
    // TEST 5: English translation works through openrouter/free
    // ------------------------------------------------------------------------
    {
      let usedModel = '';
      globalThis.fetch = (async (_url: string | URL | Request, init?: RequestInit) => {
        const body = init?.body ? JSON.parse(String(init.body)) : {};
        usedModel = body.model;
        return new Response(
          JSON.stringify({
            model: body.model,
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    sourceTamil: 'சுடச்சுட செட்டிநாடு மிளகு கோழி வறுவல் இன்று தயார்!',
                    englishTranslation: 'Piping hot Chettinad Pepper Chicken Roast is freshly prepared today!',
                  }),
                },
              },
            ],
            usage: { prompt_tokens: 26, completion_tokens: 22, total_tokens: 48 },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }) as typeof fetch;

      const res = await generateStructuredOutput<{
        sourceTamil: string;
        englishTranslation: string;
      }>({
        restaurantId: RESTAURANT_ID,
        ownerUid: OWNER_UID,
        idToken: 'test-token',
        moduleId: 'content_studio',
        agentName: 'English Translation Agent',
        promptId: 'cs_english_translation',
        taskType: 'tamil_english_content',
        systemPrompt: 'Translate Tamil restaurant marketing copy into crisp natural English.',
        userPrompt: 'Translate: சுடச்சுட செட்டிநாடு மிளகு கோழி வறுவல் இன்று தயார்!',
        validate: (d: any) => d,
      });

      assert.equal(usedModel, 'openrouter/free');
      assert.equal(res.provider, 'openrouter');
      assert.ok(res.response.englishTranslation.includes('Chettinad Pepper Chicken Roast'));
      console.log('✓ 5. English translation works via openrouter/free');
    }

    // ------------------------------------------------------------------------
    // TEST 6: Review analysis works through openrouter/free
    // ------------------------------------------------------------------------
    {
      let usedModel = '';
      globalThis.fetch = (async (_url: string | URL | Request, init?: RequestInit) => {
        const body = init?.body ? JSON.parse(String(init.body)) : {};
        usedModel = body.model;
        return new Response(
          JSON.stringify({
            model: body.model,
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    sentiment: 'mixed',
                    painPoints: ['Slow peak-hour table service'],
                    positiveHighlights: ['Authentic filter coffee aroma'],
                    replyDraft: 'Thank you for appreciating our filter coffee. We are improving evening table turnaround.',
                  }),
                },
              },
            ],
            usage: { prompt_tokens: 44, completion_tokens: 34, total_tokens: 78 },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }) as typeof fetch;

      const res = await analyseReviews<{
        sentiment: string;
        painPoints: string[];
        positiveHighlights: string[];
        replyDraft: string;
      }>({
        restaurantId: RESTAURANT_ID,
        ownerUid: OWNER_UID,
        idToken: 'test-token',
        moduleId: 'reviews_intelligence',
        agentName: 'Review Analysis Agent',
        promptId: 'review_analysis_free',
        taskType: 'review_analysis',
        systemPrompt: 'Extract sentiment, pain points, highlights, and draft reply.',
        userPrompt: '3 stars: Filter coffee was amazing, but dinner wait time took 25 minutes.',
        validate: (d: any) => d,
      });

      assert.equal(usedModel, 'openrouter/free');
      assert.equal(res.response.sentiment, 'mixed');
      assert.equal(res.response.painPoints[0], 'Slow peak-hour table service');
      console.log('✓ 6. Review analysis works via openrouter/free');
    }

    // ------------------------------------------------------------------------
    // TEST 7: Daily random campaign works through openrouter/free
    // ------------------------------------------------------------------------
    {
      let usedModel = '';
      globalThis.fetch = (async (_url: string | URL | Request, init?: RequestInit) => {
        const body = init?.body ? JSON.parse(String(init.body)) : {};
        usedModel = body.model;
        return new Response(
          JSON.stringify({
            model: body.model,
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    headline: 'Weekend Banana-Leaf Virundhu Spotlight',
                    tamilCaption: 'வார இறுதி சிறப்பு வாழை இலை விருந்து இன்று மதியம் தயார்!',
                    englishCaption: 'Traditional weekend banana-leaf feast ready for lunch today!',
                    cta: 'Reserve your family table via WhatsApp.',
                  }),
                },
              },
            ],
            usage: { prompt_tokens: 55, completion_tokens: 40, total_tokens: 95 },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }) as typeof fetch;

      const res = await generateStructuredOutput<{
        headline: string;
        tamilCaption: string;
        englishCaption: string;
        cta: string;
      }>({
        restaurantId: RESTAURANT_ID,
        ownerUid: OWNER_UID,
        idToken: 'test-token',
        moduleId: 'content_studio',
        agentName: 'Daily Campaign & Bilingual Copy Agent',
        promptId: 'cs_daily_campaign_content_agent',
        systemPrompt: 'Create a non-repetitive daily campaign with Tamil-first and English-second copy.',
        userPrompt: 'Generate a weekend banana-leaf lunch campaign.',
        validate: (d: any) => d,
      });

      assert.equal(usedModel, 'openrouter/free');
      assert.equal(res.provider, 'openrouter');
      assert.ok(res.response.headline.includes('Banana-Leaf'));
      assert.ok(/[\u0B80-\u0BFF]/.test(res.response.tamilCaption));
      console.log('✓ 7. Daily random campaign works via openrouter/free');
    }

    // ------------------------------------------------------------------------
    // TEST 8: PoYo image generation remains independent (Nano Banana & FLUX)
    // ------------------------------------------------------------------------
    {
      process.env.POYO_NANO_BANANA_MODEL_ID = 'nano-banana-pro-test';
      process.env.POYO_FLUX_MODEL_ID = 'flux-3-klein-test';

      let openRouterCalledDuringImage = false;
      globalThis.fetch = (async () => {
        openRouterCalledDuringImage = true;
        return new Response(JSON.stringify({ error: { message: 'OpenRouter down' } }), { status: 503 });
      }) as typeof fetch;

      const submittedModels: string[] = [];
      __setPoyoTransportForTest({
        isConfigured: () => true,
        submitTask: async (params) => {
          submittedModels.push(params.modelId);
          return {
            taskId: `poyo-task-${submittedModels.length}`,
            status: 'completed',
            outputUrl: `https://cdn.poyo.ai/generated/${params.modelId}.jpg`,
          };
        },
      });

      const poyoStatus = getPoyoProviderStatus();
      assert.equal(poyoStatus.provider, 'poyo');
      assert.equal(poyoStatus.models.nano_banana.modelId, 'nano-banana-pro-test');
      assert.equal(poyoStatus.models.flux.modelId, 'flux-3-klein-test');

      const nanoImg = await generatePoyoCampaignImage({
        restaurantId: RESTAURANT_ID,
        ownerUid: OWNER_UID,
        prompt: 'Golden crispy masala dosa on a banana leaf with brass filter coffee tumbler',
        selectionMode: 'manual',
        preferredModelFamily: 'nano_banana',
      });
      const fluxImg = await generatePoyoCampaignImage({
        restaurantId: RESTAURANT_ID,
        ownerUid: OWNER_UID,
        prompt: 'Chettinad chicken varuval in handmade terracotta bowl',
        selectionMode: 'manual',
        preferredModelFamily: 'flux',
      });

      assert.equal(openRouterCalledDuringImage, false, 'PoYo image generation must NEVER call OpenRouter');
      assert.equal(nanoImg.provider, 'poyo');
      assert.equal(nanoImg.modelId, 'nano-banana-pro-test');
      assert.equal(nanoImg.status, 'completed');
      assert.equal(fluxImg.provider, 'poyo');
      assert.equal(fluxImg.modelId, 'flux-3-klein-test');
      assert.equal(fluxImg.status, 'completed');
      assert.deepEqual(submittedModels, ['nano-banana-pro-test', 'flux-3-klein-test']);
      resetPoyoTransportForTest();
      console.log('✓ 8. PoYo image generation (Nano Banana & FLUX) remains completely independent of OpenRouter');
    }

    // ------------------------------------------------------------------------
    // TEST 9: Exhausted free-model limits & HTTP 401/402/429/timeout produce clear errors
    //         with bounded retries (no infinite retries) and accurate provider status
    // ------------------------------------------------------------------------
    {
      // 9a: HTTP 429 quota exhausted
      let calls429 = 0;
      globalThis.fetch = (async () => {
        calls429 += 1;
        return new Response(
          JSON.stringify({
            error: { message: 'Free model daily quota exceeded: free-models-per-day limit reached', code: 429 },
          }),
          { status: 429, headers: { 'Content-Type': 'application/json' } }
        );
      }) as typeof fetch;

      let err429: AiProviderError | null = null;
      try {
        await generateText({
          restaurantId: RESTAURANT_ID,
          ownerUid: OWNER_UID,
          idToken: 'test-token',
          moduleId: 'content_studio',
          agentName: 'Quota Limit Probe',
          promptId: 'quota_probe',
          systemPrompt: 'Test',
          userPrompt: 'Test',
        });
      } catch (err: any) {
        err429 = err;
      }

      assert.ok(err429 instanceof AiProviderError);
      assert.equal(err429!.code, 'QUOTA_EXCEEDED');
      assert.equal(err429!.statusCode, 429);
      assert.equal(calls429, 1, 'Quota-exceeded 429 must NOT retry-loop');
      const statusAfterQuota = getActiveAiProviderSummary(RESTAURANT_ID);
      assert.equal(statusAfterQuota.freeModelStatus.status, 'quota_exhausted');

      // 9b: HTTP 429 rate limit
      let callsRate = 0;
      globalThis.fetch = (async () => {
        callsRate += 1;
        return new Response(
          JSON.stringify({ error: { message: 'Too many requests — rate limit exceeded', code: 429 } }),
          { status: 429, headers: { 'Content-Type': 'application/json' } }
        );
      }) as typeof fetch;

      let errRate: AiProviderError | null = null;
      try {
        await generateText({
          restaurantId: RESTAURANT_ID,
          ownerUid: OWNER_UID,
          idToken: 'test-token',
          moduleId: 'content_studio',
          agentName: 'Rate Limit Probe',
          promptId: 'rate_probe',
          systemPrompt: 'Test',
          userPrompt: 'Test',
        });
      } catch (err: any) {
        errRate = err;
      }
      assert.ok(errRate instanceof AiProviderError);
      assert.equal(errRate!.code, 'RATE_LIMIT');
      assert.equal(errRate!.statusCode, 429);
      assert.equal(callsRate, 1, 'Rate-limit 429 must NOT retry-loop');
      assert.equal(getActiveAiProviderSummary(RESTAURANT_ID).freeModelStatus.status, 'rate_limited');

      // 9c: HTTP 402 payment required
      let calls402 = 0;
      globalThis.fetch = (async () => {
        calls402 += 1;
        return new Response(
          JSON.stringify({ error: { message: 'Payment Required: insufficient credits', code: 402 } }),
          { status: 402, headers: { 'Content-Type': 'application/json' } }
        );
      }) as typeof fetch;

      let err402: AiProviderError | null = null;
      try {
        await generateText({
          restaurantId: RESTAURANT_ID,
          ownerUid: OWNER_UID,
          idToken: 'test-token',
          moduleId: 'content_studio',
          agentName: 'Payment Error Probe',
          promptId: 'payment_probe',
          systemPrompt: 'Test',
          userPrompt: 'Test',
        });
      } catch (err: any) {
        err402 = err;
      }
      assert.ok(err402 instanceof AiProviderError);
      assert.equal(err402!.code, 'PAYMENT_REQUIRED');
      assert.equal(err402!.statusCode, 402);
      assert.equal(calls402, 1, 'HTTP 402 must NOT retry-loop');

      // 9d: HTTP 401 auth error
      let calls401 = 0;
      globalThis.fetch = (async () => {
        calls401 += 1;
        return new Response(
          JSON.stringify({ error: { message: 'Invalid credentials', code: 401 } }),
          { status: 401, headers: { 'Content-Type': 'application/json' } }
        );
      }) as typeof fetch;

      let err401: AiProviderError | null = null;
      try {
        await generateText({
          restaurantId: RESTAURANT_ID,
          ownerUid: OWNER_UID,
          idToken: 'test-token',
          moduleId: 'content_studio',
          agentName: 'Auth Error Probe',
          promptId: 'auth_probe',
          systemPrompt: 'Test',
          userPrompt: 'Test',
        });
      } catch (err: any) {
        err401 = err;
      }
      assert.ok(err401 instanceof AiProviderError);
      assert.equal(err401!.code, 'AUTH_ERROR');
      assert.equal(err401!.statusCode, 401);
      assert.equal(calls401, 1, 'HTTP 401 must NOT retry-loop');

      // 9e: Timeout bounded retries (never infinite)
      process.env.AI_MAX_RETRIES = '99'; // Attempt to set absurdly high retries -> must be capped
      let callsTimeout = 0;
      globalThis.fetch = (async () => {
        callsTimeout += 1;
        const abortErr: any = new Error('Request timed out');
        abortErr.name = 'AbortError';
        throw abortErr;
      }) as typeof fetch;

      let errTimeout: AiProviderError | null = null;
      try {
        await generateText({
          restaurantId: RESTAURANT_ID,
          ownerUid: OWNER_UID,
          idToken: 'test-token',
          moduleId: 'content_studio',
          agentName: 'Timeout Probe',
          promptId: 'timeout_probe',
          systemPrompt: 'Test',
          userPrompt: 'Test',
        });
      } catch (err: any) {
        errTimeout = err;
      }
      assert.ok(errTimeout instanceof AiProviderError);
      assert.equal(errTimeout!.code, 'TIMEOUT');
      assert.equal(errTimeout!.statusCode, 504);
      assert.ok(callsTimeout <= 3, `Timeout retries must stay bounded (got ${callsTimeout})`);
      delete process.env.AI_MAX_RETRIES;

      // Health check must report clear non-success error when free model fails
      const hc = await healthCheck('openrouter', RESTAURANT_ID, OWNER_UID, 'test-token');
      assert.equal(hc.results.openrouter.status, 'error');
      assert.equal(hc.results.openrouter.errorCode, 'TIMEOUT');
      console.log('✓ 9. Free-model limits (429 quota/rate, 402 payment, 401 auth, 504 timeout) fail cleanly with bounded retries');
    }

    // ------------------------------------------------------------------------
    // TEST 10: No paid fallback is triggered & paid model selection requires explicit approval
    // ------------------------------------------------------------------------
    {
      // Even when GEMINI_API_KEY and OPENAI_API_KEY exist in env, OpenRouter failure must NOT fall back to them
      process.env.GEMINI_API_KEY = 'fake-gemini-key-should-never-run';
      process.env.OPENAI_API_KEY = 'fake-openai-key-should-never-run';

      let paidProviderInvoked = false;
      __setAiProviderAdaptersForTest({
        gemini: {
          provider: 'gemini',
          defaultModel: 'gemini-3-flash-preview',
          isConfigured: () => true,
          execute: async () => {
            paidProviderInvoked = true;
            return {
              text: 'should not happen',
              model: 'gemini-3-flash-preview',
              inputTokens: 0,
              outputTokens: 0,
              totalTokens: 1,
            };
          },
        },
        openai: {
          provider: 'openai',
          defaultModel: 'gpt-4.1-mini',
          isConfigured: () => true,
          execute: async () => {
            paidProviderInvoked = true;
            return {
              text: 'should not happen',
              model: 'gpt-4.1-mini',
              inputTokens: 0,
              outputTokens: 0,
              totalTokens: 1,
            };
          },
        },
      });

      globalThis.fetch = (async () => {
        return new Response(
          JSON.stringify({
            error: { message: 'Free model temporarily unavailable (503)', code: 503 },
          }),
          { status: 503, headers: { 'Content-Type': 'application/json' } }
        );
      }) as typeof fetch;

      let err503: AiProviderError | null = null;
      try {
        await generateText({
          restaurantId: RESTAURANT_ID,
          ownerUid: OWNER_UID,
          idToken: 'test-token',
          moduleId: 'growth_consultant',
          agentName: 'No Paid Fallback Probe',
          promptId: 'no_paid_fallback',
          systemPrompt: 'Test',
          userPrompt: 'Test',
        });
      } catch (err: any) {
        err503 = err;
      }

      assert.ok(err503 instanceof AiProviderError, 'Must fail cleanly with AiProviderError');
      assert.equal(paidProviderInvoked, false, 'Gemini/OpenAI paid fallback must NEVER be triggered silently');
      assert.equal(err503!.fallbackAttempted, false, 'fallbackAttempted must be false when fallback is disabled');

      // Paid OpenRouter model selection must be blocked unless approvePaidModel: true is explicitly provided
      let paidModelBlocked = false;
      try {
        await updateRestaurantAiConfig({
          restaurantId: RESTAURANT_ID,
          ownerUid: OWNER_UID,
          idToken: 'test-token',
          openrouterModel: 'openai/gpt-oss-20b',
        });
      } catch (err: any) {
        paidModelBlocked = err instanceof AiProviderError && err.code === 'INVALID_INPUT';
      }
      assert.equal(
        paidModelBlocked,
        true,
        'Paid OpenRouter model selection must be blocked without explicit approval'
      );

      // Selecting another free OpenRouter model without paid approval must succeed
      const freeSwap = await updateRestaurantAiConfig({
        restaurantId: RESTAURANT_ID,
        ownerUid: OWNER_UID,
        idToken: 'test-token',
        openrouterModel: 'meta-llama/llama-3.3-70b-instruct:free',
      });
      assert.equal(freeSwap.openrouterModel, 'meta-llama/llama-3.3-70b-instruct:free');
      console.log('✓ 10. No paid fallback triggered & paid OpenRouter models blocked without explicit approval');
    }

    console.log('\nALL 10 OPENROUTER FREE MODEL ACCEPTANCE TESTS PASSED.');
  } finally {
    restoreAll();
  }
}

runOpenRouterFreeModelAcceptanceSuite().catch((err) => {
  console.error('OPENROUTER FREE MODEL ACCEPTANCE SUITE FAILED:', err);
  process.exit(1);
});
