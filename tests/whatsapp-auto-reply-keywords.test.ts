import test from 'node:test';
import assert from 'node:assert/strict';
import {
  GeminiDataAnalystService,
  type GeminiInvokerLike,
} from '../src/services/gemini-data-analyst.ts';

test('suggestAutoReplyKeywords returns deduplicated Tamil and English trigger keywords grounded in reply body', async () => {
  let capturedPrompt = '';
  const mockInvoker: GeminiInvokerLike = {
    async generateJson(params) {
      capturedPrompt = params.prompt;
      return {
        parsed: {
          englishKeywords: [
            'table',
            'book',
            'reserve',
            'Table', // duplicate differing only in case
            'dinner booking',
            'seats',
          ],
          tamilKeywords: [
            'முன்பதிவு',
            'டேபிள்',
            'இருக்கை',
            'இரவு உணவு',
            'முன்பதிவு', // duplicate
          ],
          rationale: 'Covers English and Tamil guest requests for dining table reservations.',
        },
        promptTokens: 180,
        completionTokens: 90,
        totalTokens: 270,
      };
    },
  };

  const analyst = new GeminiDataAnalystService(mockInvoker);
  const res = await analyst.suggestAutoReplyKeywords({
    restaurantName: 'Paanagam Kitchen',
    title: 'Table Reservation',
    category: 'reservations',
    replyBody:
      'Vanakkam {{customerName}}! We would love to reserve a table for you at {{restaurantName}}. Share guest count and preferred dinner time.',
    language: 'bilingual',
    existingKeywords: ['table'],
  });

  assert.ok(capturedPrompt.includes('Paanagam Kitchen'));
  assert.ok(capturedPrompt.includes('reserve a table'));
  assert.deepEqual(res.englishKeywords, ['table', 'book', 'reserve', 'dinner booking', 'seats']);
  assert.deepEqual(res.tamilKeywords, ['முன்பதிவு', 'டேபிள்', 'இருக்கை', 'இரவு உணவு']);
  assert.equal(res.combinedKeywords.length, 9);
  assert.ok(res.combinedKeywords.includes('முன்பதிவு'));
  assert.ok(res.combinedKeywords.includes('reserve'));
  assert.ok(res.rationale.length > 5);
});

test('suggestAutoReplyKeywords validates blank reply body and propagates Gemini errors honestly', async () => {
  const analyst = new GeminiDataAnalystService({
    async generateJson() {
      const err: any = new Error('GEMINI_API_KEY is not configured');
      err.status = 503;
      err.code = 'GEMINI_NOT_CONFIGURED';
      throw err;
    },
  });

  await assert.rejects(
    () =>
      analyst.suggestAutoReplyKeywords({
        restaurantName: 'Paanagam Kitchen',
        replyBody: '   ',
      }),
    (err: any) => err?.status === 400
  );

  await assert.rejects(
    () =>
      analyst.suggestAutoReplyKeywords({
        restaurantName: 'Paanagam Kitchen',
        replyBody: 'We are open daily from 7 AM to 10 PM.',
      }),
    (err: any) => err?.code === 'GEMINI_NOT_CONFIGURED' && err?.status === 503
  );
});
