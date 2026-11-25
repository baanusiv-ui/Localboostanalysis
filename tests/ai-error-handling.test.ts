import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { classifyGeminiApiError } from '../src/middleware/ai-error.js';

describe('classifyGeminiApiError', () => {
  it('classifies HTTP 402 depleted prepayment credits from @google/genai ApiError JSON payload', () => {
    const apiErr: any = new Error(
      '{"error":{"code":402,"message":"Your prepayment credits are depleted. Please go to AI Studio at https://ai.studio/projects to manage your project and billing. Learn more at https://ai.google.dev/gemini-api/docs/billing#prepay. ","status":"RESOURCE_EXHAUSTED"}}'
    );
    apiErr.status = 402;

    const classified = classifyGeminiApiError(apiErr, 'Business DNA extraction failed');
    assert.equal(classified.statusCode, 402);
    assert.equal(classified.code, 'GEMINI_CREDITS_DEPLETED');
    assert.equal(classified.billingUrl, 'https://ai.studio/projects');
    assert.equal(classified.isExpectedClientError, true);
    assert.ok(classified.message.includes('Settings > Secrets'));
  });

  it('classifies HTTP 429 RESOURCE_EXHAUSTED quota errors cleanly', () => {
    const apiErr: any = new Error(
      '{"error":{"code":429,"message":"Quota exceeded for model.","status":"RESOURCE_EXHAUSTED"}}'
    );
    apiErr.status = 429;

    const classified = classifyGeminiApiError(apiErr);
    assert.equal(classified.statusCode, 429);
    assert.equal(classified.code, 'GEMINI_QUOTA_EXCEEDED');
    assert.equal(classified.isExpectedClientError, true);
  });

  it('classifies HTTP 403 PERMISSION_DENIED and 404 NOT_FOUND errors cleanly', () => {
    const deniedErr: any = new Error(
      '{"error":{"code":403,"message":"API key not valid","status":"PERMISSION_DENIED"}}'
    );
    const denied = classifyGeminiApiError(deniedErr);
    assert.equal(denied.statusCode, 403);
    assert.equal(denied.code, 'GEMINI_API_KEY_INVALID');

    const notFoundErr: any = new Error(
      '{"error":{"code":404,"message":"Model not found","status":"NOT_FOUND"}}'
    );
    const notFound = classifyGeminiApiError(notFoundErr);
    assert.equal(notFound.statusCode, 404);
    assert.equal(notFound.code, 'GEMINI_MODEL_NOT_FOUND');
  });
});
