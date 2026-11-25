import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  computeReviewsOverview,
  computeSentimentTrendAnalysis,
  extractCanonicalSentimentTopics,
} from '../src/services/reviews-intelligence.js';
import type { ReviewAnalysisItem, ReviewItem } from '../src/lib/api.js';

function makeReview(overrides: Partial<ReviewItem> & { id: number }): ReviewItem {
  return {
    restaurantId: 1,
    source: 'Google Business',
    authorName: `Guest ${overrides.id}`,
    rating: overrides.rating ?? 5,
    comment: overrides.comment ?? 'Great experience.',
    reviewDate: overrides.reviewDate ?? '2026-05-01',
    sentiment: overrides.sentiment ?? 'Positive',
    topics: [],
    complaintFlag: false,
    replyDraft: '',
    replyStatus: 'none',
    approvedAt: null,
    publishedAt: null,
    createdAt: `${overrides.reviewDate ?? '2026-05-01'}T10:00:00.000Z`,
    ...overrides,
  };
}

function makeAnalysis(
  reviewId: number,
  sentiment: 'Positive' | 'Neutral' | 'Negative',
  mainTopic: ReviewAnalysisItem['mainTopic'],
  secondaryTopics: ReviewAnalysisItem['secondaryTopics'] = []
): ReviewAnalysisItem {
  return {
    id: reviewId * 10,
    restaurantId: 1,
    reviewId,
    sentiment,
    mainTopic,
    secondaryTopics,
    summary: `${sentiment} review about ${mainTopic}`,
    customerComplaint: sentiment === 'Negative' ? `Issue with ${mainTopic}` : null,
    positiveFeedback: sentiment === 'Positive' ? `Loved ${mainTopic}` : null,
    urgency: sentiment === 'Negative' ? 'high' : 'low',
    operationalImprovement: null,
    suggestedOwnerAction: null,
    detectedLanguage: 'en',
    recurringPatternKey: `${mainTopic.toLowerCase()}:${sentiment.toLowerCase()}`,
    modelName: 'test-model',
    analysedAt: '2026-05-20T10:00:00.000Z',
  };
}

describe('Review Intelligence — Customer Sentiment Trend Analysis', () => {
  it('maps stored analysis topics and raw review text into canonical topics (Food Quality, Service Speed, Ambiance)', () => {
    const r1 = makeReview({
      id: 1,
      comment: 'Delicious crispy dosa and fresh filter coffee.',
    });
    const a1 = makeAnalysis(1, 'Positive', 'Taste', ['Food']);
    assert.deepEqual(extractCanonicalSentimentTopics(r1, a1), ['food_quality']);

    const r2 = makeReview({
      id: 2,
      comment: 'We had to wait 35 minutes for our table order, very slow service.',
    });
    const topics2 = extractCanonicalSentimentTopics(r2, undefined);
    assert.ok(topics2.includes('service_speed'));

    const r3 = makeReview({
      id: 3,
      comment: 'Calm lighting, clean AC seating, and pleasant music ambiance.',
    });
    const a3 = makeAnalysis(3, 'Positive', 'Ambience');
    assert.ok(extractCanonicalSentimentTopics(r3, a3).includes('ambiance'));
  });

  it('detects a critical negative sentiment trend in Service Speed while keeping Food Quality and Ambiance healthy', () => {
    const reviews: ReviewItem[] = [
      // Earlier half: positive across Service Speed, Food Quality, Ambiance
      makeReview({ id: 1, rating: 5, sentiment: 'Positive', reviewDate: '2026-05-01', comment: 'Fast service and prompt order delivery.' }),
      makeReview({ id: 2, rating: 5, sentiment: 'Positive', reviewDate: '2026-05-03', comment: 'Quick waiting time, great food quality and taste.' }),
      makeReview({ id: 3, rating: 5, sentiment: 'Positive', reviewDate: '2026-05-05', comment: 'Wonderful warm ambiance and cozy seating.' }),
      makeReview({ id: 4, rating: 5, sentiment: 'Positive', reviewDate: '2026-05-07', comment: 'Authentic flavor, delicious dish and hot coffee.' }),
      // Recent half: sharp negative surge in Service Speed; Food Quality & Ambiance stay positive
      makeReview({ id: 5, rating: 1, sentiment: 'Negative', reviewDate: '2026-05-14', comment: 'Extremely slow service, waited 40 minutes for order.' }),
      makeReview({ id: 6, rating: 2, sentiment: 'Negative', reviewDate: '2026-05-16', comment: 'Long delay and poor waiting time during lunch.' }),
      makeReview({ id: 7, rating: 1, sentiment: 'Negative', reviewDate: '2026-05-18', comment: 'Terrible service speed, queue was not moving.' }),
      makeReview({ id: 8, rating: 5, sentiment: 'Positive', reviewDate: '2026-05-18', comment: 'Still the best fresh taste and great food quality.' }),
      makeReview({ id: 9, rating: 5, sentiment: 'Positive', reviewDate: '2026-05-19', comment: 'Lovely interior lighting and calm ambiance.' }),
    ];

    const analyses: ReviewAnalysisItem[] = [
      makeAnalysis(1, 'Positive', 'Service'),
      makeAnalysis(2, 'Positive', 'Waiting Time', ['Food']),
      makeAnalysis(3, 'Positive', 'Ambience'),
      makeAnalysis(4, 'Positive', 'Taste'),
      makeAnalysis(5, 'Negative', 'Waiting Time'),
      makeAnalysis(6, 'Negative', 'Waiting Time'),
      makeAnalysis(7, 'Negative', 'Service'),
      makeAnalysis(8, 'Positive', 'Food'),
      makeAnalysis(9, 'Positive', 'Ambience'),
    ];

    const report = computeSentimentTrendAnalysis(reviews, analyses, []);

    assert.equal(report.totalAnalysedReviews, 9);
    assert.ok(report.overallTimeline.length >= 2);

    const food = report.topics.find((t) => t.topicKey === 'food_quality');
    const speed = report.topics.find((t) => t.topicKey === 'service_speed');
    const ambiance = report.topics.find((t) => t.topicKey === 'ambiance');

    assert.ok(food && speed && ambiance, 'All three core topics must be present');
    assert.equal(food.negativePct, 0);
    assert.equal(ambiance.negativePct, 0);
    assert.equal(speed.trendDirection, 'declining');
    assert.ok((speed.negativeDeltaPct ?? 0) >= 25);

    const speedAlert = report.negativeTrendAlerts.find((a) => a.topicKey === 'service_speed');
    assert.ok(speedAlert, 'Expected a negative trend alert for Service Speed');
    assert.equal(speedAlert.severity, 'critical');
    assert.equal(speedAlert.recentNegativeCount, 3);
    assert.ok(speedAlert.recommendedAction.length > 10);

    assert.equal(
      report.negativeTrendAlerts.some((a) => a.topicKey === 'food_quality'),
      false,
      'Food Quality should not trigger a negative alert'
    );
    assert.equal(
      report.negativeTrendAlerts.some((a) => a.topicKey === 'ambiance'),
      false,
      'Ambiance should not trigger a negative alert'
    );
  });

  it('attaches sentimentTrends inside computeReviewsOverview with zero alerts when all topics are positive', () => {
    const reviews: ReviewItem[] = [
      makeReview({ id: 10, rating: 5, sentiment: 'Positive', reviewDate: '2026-05-01', comment: 'Delicious food and quick service.' }),
      makeReview({ id: 11, rating: 5, sentiment: 'Positive', reviewDate: '2026-05-10', comment: 'Great ambiance and fresh coffee.' }),
    ];
    const analyses: ReviewAnalysisItem[] = [
      makeAnalysis(10, 'Positive', 'Food', ['Service']),
      makeAnalysis(11, 'Positive', 'Ambience', ['Food']),
    ];

    const overview = computeReviewsOverview(reviews, analyses, []);
    assert.ok(overview.sentimentTrends, 'overview.sentimentTrends should be defined');
    assert.equal(overview.sentimentTrends.negativeTrendAlerts.length, 0);
    assert.equal(overview.sentimentTrends.totalAnalysedReviews, 2);
  });
});
