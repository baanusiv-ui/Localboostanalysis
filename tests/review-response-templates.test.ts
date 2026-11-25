import assert from 'node:assert/strict';
import test from 'node:test';
import {
  checkResponseEditInvalidation,
  renderReviewResponseTemplate,
  validateAndSanitizeReviewTemplateInput,
} from '../src/services/reviews-intelligence.js';
import type { ReviewResponseItem } from '../src/lib/api.js';

test('validateAndSanitizeReviewTemplateInput enforces bounds and sanitizes categories & languages', () => {
  const valid = validateAndSanitizeReviewTemplateInput({
    title: '  Warm Filter Coffee Thank You  ',
    category: 'positive',
    language: 'en',
    body: '  Thank you {{customerName}} for your {{rating}} review of {{restaurantName}}!  ',
  });
  assert.equal(valid.title, 'Warm Filter Coffee Thank You');
  assert.equal(valid.category, 'positive');
  assert.equal(valid.language, 'en');
  assert.equal(
    valid.body,
    'Thank you {{customerName}} for your {{rating}} review of {{restaurantName}}!'
  );

  // Unknown category defaults safely to general; Tamil script auto-detects when language omitted
  const tamilFallback = validateAndSanitizeReviewTemplateInput({
    title: 'தமிழ் நன்றி',
    category: 'not_a_real_category',
    body: 'வணக்கம் {{customerName}}, உங்கள் அன்பான கருத்துக்கு மிக்க நன்றி!',
  });
  assert.equal(tamilFallback.category, 'general');
  assert.equal(tamilFallback.language, 'ta');

  // Rejects empty title or body
  assert.throws(
    () => validateAndSanitizeReviewTemplateInput({ title: '   ', body: 'Hello' }),
    /title is required/i
  );
  assert.throws(
    () => validateAndSanitizeReviewTemplateInput({ title: 'Greeting', body: '   ' }),
    /response text is required/i
  );

  // Enforces blueprint maxLength limits (title <= 120, body <= 2000)
  assert.throws(
    () => validateAndSanitizeReviewTemplateInput({ title: 'a'.repeat(121), body: 'Valid body' }),
    /120 characters/i
  );
  assert.throws(
    () => validateAndSanitizeReviewTemplateInput({ title: 'Valid title', body: 'b'.repeat(2001) }),
    /2000 characters/i
  );
});

test('renderReviewResponseTemplate substitutes placeholders safely with fallbacks', () => {
  const rendered = renderReviewResponseTemplate(
    'Vanakkam {{ customerName }}! Thank you for your {{rating}} feedback at {{restaurantName}}.',
    {
      customerName: 'Meenakshi',
      restaurantName: 'Paanagam (பானகம்)',
      rating: 5,
    }
  );
  assert.equal(
    rendered,
    'Vanakkam Meenakshi! Thank you for your 5/5 feedback at Paanagam (பானகம்).'
  );

  const fallbackRendered = renderReviewResponseTemplate(
    'Hello {{customerName}}, thank you for reviewing {{restaurantName}} {{rating}}.',
    { customerName: '', restaurantName: null, rating: null }
  );
  assert.equal(fallbackRendered, 'Hello Valued Guest, thank you for reviewing our restaurant .');
});

test('applying a response template to an already-approved draft invalidates prior owner approval', () => {
  const approvedResponse: ReviewResponseItem = {
    id: 101,
    restaurantId: 1,
    reviewId: 42,
    language: 'en',
    draftText: 'Thank you for visiting Paanagam!',
    status: 'approved',
    version: 2,
    destinationPlatform: 'Google Business',
    approvedVersion: 2,
    approvedDestination: 'Google Business',
    approvedByUid: 'owner-uid-1',
    approvedByEmail: 'owner@paanagam.in',
    approvedAt: '2026-11-22T10:00:00.000Z',
    publishedAt: null,
    rejectionReason: null,
    providerPublishId: null,
    providerResponse: null,
    updatedAt: '2026-11-22T10:00:00.000Z',
  };

  const templateDraft = renderReviewResponseTemplate(
    'Vanakkam {{customerName}}, thank you for your {{rating}} review of {{restaurantName}}!',
    { customerName: 'Karthik', restaurantName: 'Paanagam', rating: 5 }
  );

  const invalidation = checkResponseEditInvalidation(
    approvedResponse,
    templateDraft,
    'Google Business'
  );

  assert.equal(invalidation.changed, true);
  assert.equal(invalidation.wasPreviouslyApproved, true);
  assert.equal(invalidation.nextVersion, 3);
  assert.equal(invalidation.nextStatus, 'awaiting_approval');
});
