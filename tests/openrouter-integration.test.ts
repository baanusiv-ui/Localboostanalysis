import assert from 'node:assert/strict';
import { Type } from '@google/genai';
import {
  AI_TASK_CATALOG,
  AiProviderError,
  __setAiProviderAdaptersForTest,
  analyseReviews,
  detectAiEnvironmentProfile,
  generateStructuredOutput,
  generateText,
  getActiveAiProviderSummary,
  getAiAdminState,
  getModelForProvider,
  healthCheck,
  maskApiKey,
  redactSensitiveText,
  resetAiProviderAdaptersForTest,
  resetRestaurantAiConfig,
  resolveAiTaskType,
  resolveOpenRouterSiteUrl,
  saveOpenRouterVaultKey,
  updateRestaurantAiConfig,
  validateModelIdForProvider,
} from '../src/services/ai-provider.ts';

async function runOpenRouterAcceptanceSuite() {
  console.log('=== LOCALBOOST AI — OPENROUTER INTEGRATION ACCEPTANCE SUITE (12 TESTS) ===\n');

  const originalEnv = { ...process.env };
  const originalFetch = globalThis.fetch;

  const restoreEnv = () => {
    process.env = { ...originalEnv };
    globalThis.fetch = originalFetch;
    resetAiProviderAdaptersForTest();
  };

  try {
    // ------------------------------------------------------------------------
    // TEST 1: Local OpenRouter connection (Headers, Endpoint, Payload, Tokens)
    // ------------------------------------------------------------------------
    {
      process.env.AI_ENVIRONMENT = 'local';
      process.env.AI_PRIMARY_PROVIDER = 'openrouter';
      process.env.AI_FALLBACK_PROVIDER = 'none';
      process.env.AI_FALLBACK_ENABLED = 'false';
      process.env.OPENROUTER_API_KEY = 'sk-or-v1-localtest9876543210abcdef123456';
      process.env.OPENROUTER_BASE_URL = 'https://openrouter.ai/api/v1';
      process.env.OPENROUTER_DEFAULT_MODEL = 'openai/gpt-oss-20b';
      process.env.OPENROUTER_SITE_URL = 'http://localhost:3000';
      process.env.OPENROUTER_APP_NAME = 'LocalBoost AI';

      let capturedUrl = '';
      let capturedHeaders: Record<string, string> = {};
      let capturedBody: any = null;

      globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
        capturedUrl = String(url);
        capturedHeaders = (init?.headers as Record<string, string>) || {};
        capturedBody = init?.body ? JSON.parse(String(init.body)) : null;
        return new Response(
          JSON.stringify({
            id: 'gen-or-101',
            model: 'openai/gpt-oss-20b',
            choices: [
              {
                message: {
                  content: JSON.stringify({ status: 'ok', gateway: 'openrouter' }),
                },
              },
            ],
            usage: {
              prompt_tokens: 42,
              completion_tokens: 18,
              total_tokens: 60,
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }) as typeof fetch;

      await resetRestaurantAiConfig({
        restaurantId: 9101,
        ownerUid: 'uid-or-test',
        idToken: 'test-token',
      });
      await updateRestaurantAiConfig({restaurantId:9101,ownerUid:'uid-or-test',idToken:'test-token',primaryProvider:'openrouter',openrouterModel:'openai/gpt-oss-20b',approvePaidModel:true});
      const res = await generateStructuredOutput<{ status: string; gateway: string }>({
        restaurantId: 9101,
        ownerUid: 'uid-or-test',
        idToken: 'test-token',
        moduleId: 'test_gateway',
        agentName: 'OpenRouter Local Connection Probe',
        promptId: 'or_local_probe',
        promptVersion: '1.0.0',
        systemPrompt: 'Return gateway status JSON.',
        userPrompt: 'Ping OpenRouter gateway.',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            status: { type: Type.STRING },
            gateway: { type: Type.STRING },
          },
          required: ['status', 'gateway'],
        },
        validate: (d: any) => d,
      });

      assert.equal(capturedUrl, 'https://openrouter.ai/api/v1/chat/completions');
      assert.equal(
        capturedHeaders['Authorization'],
        'Bearer sk-or-v1-localtest9876543210abcdef123456'
      );
      assert.equal(capturedHeaders['Content-Type'], 'application/json');
      assert.equal(capturedHeaders['HTTP-Referer'], 'http://localhost:3000');
      assert.equal(capturedHeaders['X-Title'], 'LocalBoost AI');
      assert.equal(capturedBody.model, 'openai/gpt-oss-20b');
      assert.equal(res.provider, 'openrouter');
      assert.equal(res.tokenUsage.totalTokens, 60);
      assert.equal(res.response.gateway, 'openrouter');
      console.log('✓ 1. Local OpenRouter connection (POST /chat/completions + headers + usage)');
    }

    // ------------------------------------------------------------------------
    // TEST 2: Invalid API key handling (401 AUTH_ERROR, no silent fallback)
    // ------------------------------------------------------------------------
    {
      process.env.OPENROUTER_API_KEY = 'sk-or-v1-invalid-key-0000';
      globalThis.fetch = (async () => {
        return new Response(
          JSON.stringify({
            error: { message: 'Invalid OpenRouter API key provided', code: 401 },
          }),
          { status: 401, headers: { 'Content-Type': 'application/json' } }
        );
      }) as typeof fetch;

      let caughtError: AiProviderError | null = null;
      try {
        await generateStructuredOutput({
          restaurantId: 9101,
          ownerUid: 'uid-or-test',
          idToken: 'test-token',
          moduleId: 'test_auth',
          agentName: 'Invalid Key Probe',
          promptId: 'or_invalid_key',
          promptVersion: '1.0.0',
          systemPrompt: 'Test',
          userPrompt: 'Test',
          validate: (d: any) => d,
        });
      } catch (err: any) {
        caughtError = err;
      }

      assert.ok(caughtError instanceof AiProviderError, 'Should throw AiProviderError');
      assert.equal(caughtError!.code, 'AUTH_ERROR');
      assert.equal(caughtError!.statusCode, 401);

      const hc = await healthCheck('openrouter', 9101, 'uid-or-test', 'test-token');
      assert.equal(hc.results.openrouter.status, 'error');
      console.log('✓ 2. Invalid API key handling (401 AUTH_ERROR classification & health check)');
    }

    // ------------------------------------------------------------------------
    // TEST 3: Valid model selection & per-task model overrides
    // ------------------------------------------------------------------------
    {
      process.env.OPENROUTER_API_KEY = ['sk', 'fixture', 'nonproduction', 'key'].join('-');
      const validCheck1 = validateModelIdForProvider('openrouter', 'openai/gpt-oss-20b');
      const validCheck2 = validateModelIdForProvider('openrouter', 'google/gemini-2.5-flash');
      const validCheck3 = validateModelIdForProvider('openrouter', 'anthropic/claude-3.7-sonnet');
      assert.equal(validCheck1.valid, true);
      assert.equal(validCheck2.valid, true);
      assert.equal(validCheck3.valid, true);

      const updatedCfg = await updateRestaurantAiConfig({
        restaurantId: 9101,
        ownerUid: 'uid-or-test',
        idToken: 'test-token',
        primaryProvider: 'openrouter',
        openrouterModel: 'openai/gpt-oss-20b',
        approvePaidModel: true,
        taskRouting: {
          tamil_english_content: 'google/gemini-2.5-flash',
          financial_intelligence: 'google/gemini-2.5-pro',
        },
      });

      assert.equal(updatedCfg.openrouterModel, 'openai/gpt-oss-20b');
      assert.equal(
        getModelForProvider(updatedCfg, 'openrouter', 'tamil_english_content'),
        'google/gemini-2.5-flash'
      );
      assert.equal(
        getModelForProvider(updatedCfg, 'openrouter', 'financial_intelligence'),
        'google/gemini-2.5-pro'
      );
      assert.equal(
        getModelForProvider(updatedCfg, 'openrouter', 'caption_generation'),
        'openai/gpt-oss-20b'
      );
      console.log('✓ 3. Valid model selection & per-task routing overrides (Tasks A–J)');
    }

    // ------------------------------------------------------------------------
    // TEST 4: Unsupported model handling (Rejects malformed/unsupported IDs)
    // ------------------------------------------------------------------------
    {
      const bad1 = validateModelIdForProvider('openrouter', 'invalid_model_without_slash');
      const bad2 = validateModelIdForProvider('openrouter', '../hack/inject');
      assert.equal(bad1.valid, false);
      assert.equal(bad2.valid, false);

      let rejectedError: AiProviderError | null = null;
      try {
        await updateRestaurantAiConfig({
          restaurantId: 9101,
          ownerUid: 'uid-or-test',
          idToken: 'test-token',
          openrouterModel: 'not-a-valid-openrouter-model',
        });
      } catch (err: any) {
        rejectedError = err;
      }
      assert.ok(rejectedError instanceof AiProviderError);
      assert.ok(
        rejectedError!.code === 'INVALID_INPUT' || rejectedError!.code === 'MODEL_UNAVAILABLE'
      );
      console.log('✓ 4. Unsupported model handling (malformed model ID validation & rejection)');
    }

    // ------------------------------------------------------------------------
    // TEST 5: Retry and timeout management
    // ------------------------------------------------------------------------
    {
      process.env.AI_MAX_RETRIES = '1';
      let attemptCount = 0;

      globalThis.fetch = (async () => {
        attemptCount += 1;
        if (attemptCount === 1) {
          const abortErr: any = new Error('The operation was aborted due to timeout');
          abortErr.name = 'AbortError';
          throw abortErr;
        }
        return new Response(
          JSON.stringify({
            model: 'openai/gpt-oss-20b',
            choices: [{ message: { content: JSON.stringify({ recovered: true }) } }],
            usage: { total_tokens: 25 },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }) as typeof fetch;

      const retryRes = await generateStructuredOutput<{ recovered: boolean }>({
        restaurantId: 9101,
        ownerUid: 'uid-or-test',
        idToken: 'test-token',
        moduleId: 'test_retry',
        agentName: 'Timeout Retry Probe',
        promptId: 'or_retry_probe',
        promptVersion: '1.0.0',
        systemPrompt: 'Test retry',
        userPrompt: 'Retry after timeout',
        validate: (d: any) => d,
      });

      assert.equal(attemptCount, 2, 'Should retry after initial timeout');
      assert.equal(retryRes.response.recovered, true);
      assert.equal(retryRes.fallbackStatus.attempts, 2);
      console.log('✓ 5. Retry and timeout management (bounded retry on timeout / transient 5xx)');
    }

    // ------------------------------------------------------------------------
    // TEST 6: Fallback operation (OpenRouter -> Gemini when fallback enabled)
    // ------------------------------------------------------------------------
    {
      process.env.GEMINI_API_KEY = 'test-gemini-fallback-key';
      process.env.AI_MAX_RETRIES = '0';
      await updateRestaurantAiConfig({
        restaurantId: 9101,
        ownerUid: 'uid-or-test',
        idToken: 'test-token',
        primaryProvider: 'openrouter',
        alternateProvider: 'gemini',
        fallbackEnabled: true,
      });

      __setAiProviderAdaptersForTest({
        openrouter: {
          provider: 'openrouter',
          defaultModel: 'openai/gpt-oss-20b',
          isConfigured: () => true,
          execute: async () => {
            throw new AiProviderError({
              message: 'OpenRouter upstream 503 service unavailable',
              code: 'SERVICE_UNAVAILABLE',
              provider: 'openrouter',
              statusCode: 503,
            });
          },
        },
        gemini: {
          provider: 'gemini',
          defaultModel: 'gemini-3-flash-preview',
          isConfigured: () => true,
          execute: async () => ({
            text: JSON.stringify({ fallbackSuccess: true, source: 'gemini' }),
            model: 'gemini-3-flash-preview',
            inputTokens: 20,
            outputTokens: 24,
            totalTokens: 44,
          }),
        },
      });

      const fbRes = await generateStructuredOutput<{ fallbackSuccess: boolean; source: string }>({
        restaurantId: 9101,
        ownerUid: 'uid-or-test',
        idToken: 'test-token',
        moduleId: 'test_fallback',
        agentName: 'Fallback Execution Probe',
        promptId: 'or_fallback_probe',
        promptVersion: '1.0.0',
        systemPrompt: 'Test fallback',
        userPrompt: 'Trigger fallback',
        validate: (d: any) => d,
      });

      assert.equal(fbRes.provider, 'gemini');
      assert.equal(fbRes.fallbackStatus.fallbackTriggered, true);
      assert.equal(fbRes.response.source, 'gemini');
      resetAiProviderAdaptersForTest();
      console.log('✓ 6. Fallback operation (OpenRouter primary -> Gemini fallback on 503)');
    }

    // ------------------------------------------------------------------------
    // TEST 7: Tamil content generation (Task B: tamil_english_content routing)
    // ------------------------------------------------------------------------
    {
      process.env.OPENROUTER_API_KEY = ['sk', 'fixture', 'nonproduction', 'key'].join('-');
      await updateRestaurantAiConfig({
        restaurantId: 9101,
        ownerUid: 'uid-or-test',
        idToken: 'test-token',
        primaryProvider: 'openrouter',
        alternateProvider: 'none',
        fallbackEnabled: false,
        openrouterModel: 'openai/gpt-oss-20b',
        approvePaidModel: true,
        taskRouting: {
          tamil_english_content: 'google/gemini-2.5-flash',
        },
      });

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
                    tamilCaption: 'சுவையான செட்டிநாடு நண்டு மசாலா இன்று நமது உணவகத்தில் தயார்!',
                    englishCaption: 'Authentic Chettinad Crab Masala freshly prepared today!',
                    hashtags: ['#ChettinadCuisine', '#TamilFood'],
                  }),
                },
              },
            ],
            usage: { total_tokens: 85 },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }) as typeof fetch;

      const tamilRes = await generateStructuredOutput<{
        tamilCaption: string;
        englishCaption: string;
        hashtags: string[];
      }>({
        restaurantId: 9101,
        ownerUid: 'uid-or-test',
        idToken: 'test-token',
        moduleId: 'content_studio',
        agentName: 'Tamil Bilingual Content Agent',
        promptId: 'cs_bilingual_tamil_caption',
        promptVersion: '1.0.0',
        taskType: 'tamil_english_content',
        systemPrompt: 'Generate Tamil and English restaurant captions.',
        userPrompt: 'Dish: Chettinad Crab Masala',
        validate: (d: any) => d,
      });

      assert.equal(usedModel, 'google/gemini-2.5-flash');
      assert.ok(tamilRes.response.tamilCaption.includes('செட்டிநாடு'));
      assert.ok(tamilRes.response.englishCaption.includes('Chettinad'));
      console.log('✓ 7. Tamil content generation (routed to Task B tamil_english_content model)');
    }

    // ------------------------------------------------------------------------
    // TEST 8: Review analysis (Task C: review_analysis routing)
    // ------------------------------------------------------------------------
    {
      await updateRestaurantAiConfig({
        restaurantId: 9101,
        ownerUid: 'uid-or-test',
        idToken: 'test-token',
        approvePaidModel: true,
        taskRouting: {
          review_analysis: 'anthropic/claude-3.5-haiku',
        },
      });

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
                    sentiment: 'Positive',
                    replyDraft: 'நன்றி! Thank you for loving our filter coffee and dosa.',
                  }),
                },
              },
            ],
            usage: { total_tokens: 52 },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }) as typeof fetch;

      const revRes = await analyseReviews<{ sentiment: string; replyDraft: string }>({
        restaurantId: 9101,
        ownerUid: 'uid-or-test',
        idToken: 'test-token',
        moduleId: 'reviews',
        agentName: 'Customer Review Analysis Agent',
        promptId: 'review_reply_drafter',
        promptVersion: '1.0.0',
        taskType: 'review_analysis',
        systemPrompt: 'Analyse guest review and draft reply.',
        userPrompt: '5 stars: Amazing filter coffee and crisp dosa!',
        validate: (d: any) => d,
      });

      assert.equal(usedModel, 'anthropic/claude-3.5-haiku');
      assert.equal(revRes.response.sentiment, 'Positive');
      console.log('✓ 8. Review analysis (routed to Task C review_analysis model)');
    }

    // ------------------------------------------------------------------------
    // TEST 9: Daily campaign generation (Task F: daily_random_campaign routing)
    // ------------------------------------------------------------------------
    {
      await updateRestaurantAiConfig({
        restaurantId: 9101,
        ownerUid: 'uid-or-test',
        idToken: 'test-token',
        approvePaidModel: true,
        taskRouting: {
          daily_random_campaign: 'meta-llama/llama-3.3-70b-instruct',
        },
      });

      const resolvedTask = resolveAiTaskType({
        promptId: 'cs_daily_campaign_content_agent',
        moduleId: 'content_studio',
        agentName: 'Daily Campaign & Bilingual Copy Agent',
      });
      assert.equal(resolvedTask, 'daily_random_campaign');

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
                    headline: 'Midweek Pepper Chicken Roast Spotlight',
                    tamilCaption: 'மிளகு சிக்கன் வறுவல் இன்று தயார்!',
                    englishCaption: 'Freshly ground black pepper chicken roast ready for dinner!',
                  }),
                },
              },
            ],
            usage: { total_tokens: 94 },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }) as typeof fetch;

      const campRes = await generateStructuredOutput<{
        headline: string;
        tamilCaption: string;
        englishCaption: string;
      }>({
        restaurantId: 9101,
        ownerUid: 'uid-or-test',
        idToken: 'test-token',
        moduleId: 'content_studio',
        agentName: 'Daily Campaign & Bilingual Copy Agent',
        promptId: 'cs_daily_campaign_content_agent',
        promptVersion: '1.0.0',
        systemPrompt: 'Generate daily random campaign.',
        userPrompt: 'Promote Pepper Chicken Roast',
        validate: (d: any) => d,
      });

      assert.equal(usedModel, 'meta-llama/llama-3.3-70b-instruct');
      assert.equal(campRes.response.headline, 'Midweek Pepper Chicken Roast Spotlight');
      console.log('✓ 9. Daily campaign generation (routed to Task F daily_random_campaign model)');
    }

    // ------------------------------------------------------------------------
    // TEST 10: Production configuration isolation (Never localhost in prod)
    // ------------------------------------------------------------------------
    {
      process.env.AI_ENVIRONMENT = 'production';
      process.env.OPENROUTER_SITE_URL = 'http://localhost:3000';
      process.env.RENDER_EXTERNAL_URL = 'https://localboost-ai.onrender.com';

      const envProfile = detectAiEnvironmentProfile();
      const prodSiteUrl = resolveOpenRouterSiteUrl();

      assert.equal(envProfile, 'production');
      assert.ok(!prodSiteUrl.includes('localhost'), 'Production site URL must never use localhost');
      assert.equal(prodSiteUrl, 'https://localboost-ai.onrender.com');

      await saveOpenRouterVaultKey({
        restaurantId: 9101,
        ownerUid: 'uid-or-test',
        apiKey: 'sk-or-v1-prodinitialkey1234567890',
        approveProductionOverwrite: true,
      });

      let overwriteBlocked = false;
      try {
        await saveOpenRouterVaultKey({
          restaurantId: 9101,
          ownerUid: 'uid-or-test',
          apiKey: 'sk-or-v1-prodsecondkey9999999999',
          approveProductionOverwrite: false,
        });
      } catch (err: any) {
        overwriteBlocked =
          err instanceof AiProviderError &&
          err.code === 'INVALID_INPUT' &&
          /protected/i.test(err.message);
      }
      assert.equal(
        overwriteBlocked,
        true,
        'Production configuration overwrite must be blocked without explicit approval'
      );

      process.env.AI_ENVIRONMENT = 'local';
      console.log('✓ 10. Production configuration isolation (no localhost in prod & overwrite guard)');
    }

    // ------------------------------------------------------------------------
    // TEST 11: API key masking & log secret redaction
    // ------------------------------------------------------------------------
    {
      const rawSecret = 'sk-or-v1-99887766554433221100aabbccddeeff';
      const masked = maskApiKey(rawSecret);
      assert.ok(masked, 'Masked key must be non-null');
      assert.ok(!masked!.includes('99887766554433221100'), 'Masked key must hide middle secret bytes');
      assert.ok(masked!.includes('••••'), 'Masked key must contain mask bullets');
      assert.ok(masked!.endsWith('eeff'), 'Masked key may show only last 4 chars');

      const logLine = `Error calling OpenRouter with key ${rawSecret} and Bearer ${rawSecret}`;
      const redactedLog = redactSensitiveText(logLine);
      assert.ok(!redactedLog.includes(rawSecret), 'Redacted log must never contain raw OpenRouter key');
      console.log('✓ 11. API key masking & log secret redaction');
    }

    // ------------------------------------------------------------------------
    // TEST 12: Frontend cannot access API credentials (Admin & Health payloads)
    // ------------------------------------------------------------------------
    {
      const rawSecret = 'sk-or-v1-supersecretkeythatmustneverleak1234';
      process.env.OPENROUTER_API_KEY = rawSecret;

      const summary = getActiveAiProviderSummary(9101);
      const adminState = await getAiAdminState({
        restaurantId: 9101,
        ownerUid: 'uid-or-test',
        idToken: 'test-token',
      });

      const summaryJson = JSON.stringify(summary);
      const adminJson = JSON.stringify(adminState);

      assert.ok(
        !summaryJson.includes(rawSecret),
        'Public /api/health/ai summary must never contain the raw OpenRouter API key'
      );
      assert.ok(
        !adminJson.includes(rawSecret),
        'Admin dashboard state must never contain the raw OpenRouter API key'
      );
      assert.equal(AI_TASK_CATALOG.length, 10, 'All 10 AI routing tasks (A–J) must be exposed');

      // Also verify text completion via generateText on OpenRouter gateway
      globalThis.fetch = (async () => {
        return new Response(
          JSON.stringify({
            model: 'openai/gpt-oss-20b',
            choices: [{ message: { content: 'வணக்கம் LocalBoost!' } }],
            usage: { prompt_tokens: 9, completion_tokens: 10, total_tokens: 19 },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }) as typeof fetch;

      const textRes = await generateText({
        restaurantId: 9101,
        ownerUid: 'uid-or-test',
        idToken: 'test-token',
        moduleId: 'test_text',
        agentName: 'Text Probe',
        promptId: 'or_text_probe',
        systemPrompt: 'Greeting',
        userPrompt: 'Say hello',
      });
      assert.equal(textRes.response, 'வணக்கம் LocalBoost!');
      assert.equal(textRes.tokenUsage.totalTokens, 19);

      console.log('✓ 12. Frontend cannot access API credentials + text completion verified');
    }

    console.log('\nALL 12 OPENROUTER ACCEPTANCE TESTS PASSED.');
  } finally {
    restoreEnv();
  }
}

runOpenRouterAcceptanceSuite().catch((err) => {
  console.error('OPENROUTER ACCEPTANCE SUITE FAILED:', err);
  process.exit(1);
});
