import assert from 'node:assert/strict';
import test from 'node:test';
import {
  resolveCompliancePlatforms,
  validateContentCompliance,
} from '../src/services/compliance-validator-agent.ts';

test('ComplianceValidatorAgent passes clean multi-channel post for Facebook, Instagram, and Google Business Profile', () => {
  const report = validateContentCompliance({
    title: 'Weekend Masala Filter Coffee Special',
    platforms: ['facebook', 'instagram', 'google_business'],
    caption:
      'Freshly brewed Mylapore degree filter coffee paired with hot crisp medu vada. Visit Paanagam Café this weekend for warm South Indian hospitality.',
    hashtags: ['#PaanagamCafe', '#FilterCoffee', '#ChennaiEats'],
    cta: 'Order fresh in-store',
    ctaUrl: 'https://paanagam.example.com/menu',
    hasMedia: true,
    mediaType: 'image',
    mediaFormat: 'jpg',
    mediaUrl: 'https://cdn.paanagam.example.com/assets/filter-coffee.jpg',
    aspectRatio: '4:5',
  });

  assert.equal(report.agentName, 'ComplianceValidatorAgent');
  assert.equal(report.status, 'passed');
  assert.equal(report.canEnterApprovalCentre, true);
  assert.equal(report.blockersCount, 0);
  assert.equal(report.warningsCount, 0);
  assert.deepEqual(report.evaluatedPlatforms, ['facebook', 'instagram', 'google_business']);
  assert.equal(report.platformResults.length, 3);
  assert.ok(report.passedChecksCount >= 10);
});

test('ComplianceValidatorAgent blocks Instagram post with missing media, WebP format, >2200 chars, >30 hashtags, and invalid aspect ratio', () => {
  const missingMediaReport = validateContentCompliance({
    platform: 'Instagram',
    caption: 'Crispy golden ghee roast dosa ready on the tawa!',
    hasMedia: false,
  });

  assert.equal(missingMediaReport.status, 'blocked');
  assert.equal(missingMediaReport.canEnterApprovalCentre, false);
  assert.ok(
    missingMediaReport.issues.some(
      (i) => i.code === 'IG_MEDIA_REQUIRED' && i.severity === 'blocker'
    )
  );

  const manyHashtags = Array.from({ length: 32 }, (_, idx) => `#tag${idx + 1}`);
  const manyMentions = Array.from({ length: 22 }, (_, idx) => `@friend${idx + 1}`).join(' ');
  const overloadedCaption = `${'A'.repeat(2210)} ${manyMentions}`;

  const overloadedReport = validateContentCompliance({
    platform: 'instagram',
    postType: 'Post',
    caption: overloadedCaption,
    hashtags: manyHashtags,
    hasMedia: true,
    mediaType: 'image',
    mediaFormat: 'webp',
    aspectRatio: '9:16',
  });

  assert.equal(overloadedReport.status, 'blocked');
  const codes = new Set(overloadedReport.issues.map((i) => i.code));
  assert.ok(codes.has('IG_CAPTION_MAX_LENGTH'));
  assert.ok(codes.has('IG_HASHTAG_LIMIT'));
  assert.ok(codes.has('IG_MENTION_LIMIT'));
  assert.ok(codes.has('IG_IMAGE_FORMAT'));
  assert.ok(codes.has('IG_FEED_ASPECT_RATIO'));
});

test('ComplianceValidatorAgent catches Facebook unsafe URLs, empty posts, truncation, and engagement bait', () => {
  const emptyFb = validateContentCompliance({
    platform: 'Facebook',
    caption: '   ',
    hasMedia: false,
  });
  assert.equal(emptyFb.status, 'blocked');
  assert.ok(emptyFb.issues.some((i) => i.code === 'FB_EMPTY_POST'));

  const unsafeAndBait = validateContentCompliance({
    platform: 'Facebook',
    caption: `${'Fresh Pongal combo available today! '.repeat(20)} Tag 3 friends and like and share to win a free meal! javascript:alert(1)`,
    ctaUrl: 'http://127.0.0.1:8080/internal',
    hasMedia: true,
    mediaType: 'image',
    mediaFormat: 'jpg',
  });

  assert.equal(unsafeAndBait.status, 'blocked');
  const codes = new Set(unsafeAndBait.issues.map((i) => i.code));
  assert.ok(codes.has('FB_UNSAFE_URL_SCHEME'));
  assert.ok(codes.has('FB_INVALID_URL'));
  assert.ok(codes.has('FB_ENGAGEMENT_BAIT'));
  assert.ok(codes.has('FB_TRUNCATION_WARNING'));
});

test('ComplianceValidatorAgent blocks Google Business Profile phone numbers, >1500 char summaries, and unsupported WebP media', () => {
  const gbpReport = validateContentCompliance({
    platform: 'Google Business Profile',
    caption:
      'VISIT US TODAY FOR THE BEST TIFFIN IN TOWN! Call +91 98401 23456 right now or visit https://paanagam.example.com/book ' +
      'FRESH IDLI AND VADA '.repeat(90),
    hashtags: ['#1', '#2', '#3', '#4', '#5', '#6'],
    hasMedia: true,
    mediaType: 'image',
    mediaFormat: 'webp',
  });

  assert.equal(gbpReport.status, 'blocked');
  assert.equal(gbpReport.canEnterApprovalCentre, false);
  const codes = new Set(gbpReport.issues.map((i) => i.code));
  assert.ok(codes.has('GBP_SUMMARY_MAX_LENGTH'));
  assert.ok(codes.has('GBP_PHONE_NUMBER_POLICY'));
  assert.ok(codes.has('GBP_MEDIA_FORMAT'));
  assert.ok(codes.has('GBP_RAW_URL_IN_TEXT'));
  assert.ok(codes.has('GBP_HASHTAG_SPAM'));
  assert.ok(codes.has('GBP_ALL_CAPS_SHOUTING'));
});

test('ComplianceValidatorAgent resolves multi-channel platforms and flags prohibited policy claims', () => {
  assert.deepEqual(resolveCompliancePlatforms('Instagram + Facebook'), ['facebook', 'instagram']);
  assert.deepEqual(resolveCompliancePlatforms('Multi-channel'), [
    'facebook',
    'instagram',
    'google_business',
  ]);
  assert.deepEqual(resolveCompliancePlatforms('GMB'), ['google_business']);

  const policyReport = validateContentCompliance({
    platform: 'Facebook',
    caption: 'Try our herbal drink — guaranteed cure for diabetes!',
    hasMedia: true,
    mediaType: 'image',
    mediaFormat: 'jpg',
  });

  assert.equal(policyReport.status, 'warnings');
  assert.equal(policyReport.canEnterApprovalCentre, true);
  assert.ok(policyReport.issues.some((i) => i.code === 'POLICY_PROHIBITED_CLAIMS'));
});
