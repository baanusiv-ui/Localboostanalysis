import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildActivityHeatmapMatrix,
  collectActivityHeatmapEvents,
  extractIstWeekdayAndHour,
  formatHourRangeIst,
  formatHourShort,
  normalizePlatformToHeatmapChannel,
} from '../src/lib/activityHeatmap.ts';

describe('Daily Activity Heatmap (Meta & Google Channels)', () => {
  it('extracts exact Asia/Kolkata weekday and hour from UTC & IST timestamps', () => {
    // 2026-11-27T13:15:00Z = Friday 18:45 IST (dayIndex 4 = Fri, hour 18)
    const friEvening = extractIstWeekdayAndHour('2026-11-27T13:15:00Z');
    assert.ok(friEvening);
    assert.equal(friEvening.dayIndex, 4);
    assert.equal(friEvening.hour, 18);

    // Date-only string anchors to 12:00 IST on the exact weekday (2026-11-23 is Monday)
    const monDateOnly = extractIstWeekdayAndHour('2026-11-23');
    assert.ok(monDateOnly);
    assert.equal(monDateOnly.dayIndex, 0);
    assert.equal(monDateOnly.hour, 12);

    assert.equal(formatHourShort(0), '12a');
    assert.equal(formatHourShort(18), '6p');
    assert.equal(formatHourRangeIst(18), '6:00 PM – 7:00 PM IST');
  });

  it('normalizes Meta (Facebook, Instagram, WhatsApp) and Google Business channel labels cleanly', () => {
    assert.equal(normalizePlatformToHeatmapChannel('facebook'), 'facebook');
    assert.equal(normalizePlatformToHeatmapChannel('Instagram Business'), 'instagram');
    assert.equal(normalizePlatformToHeatmapChannel('whatsapp_cloud'), 'whatsapp');
    assert.equal(normalizePlatformToHeatmapChannel('Google Business Profile'), 'google_business');
    assert.equal(normalizePlatformToHeatmapChannel('pos'), null);
  });

  it('collects, deduplicates, filters by channel/window, and detects peak engagement slots accurately', () => {
    const nowMs = Date.parse('2026-11-28T12:00:00Z');

    const events = collectActivityHeatmapEvents({
      // Review #101 is duplicated in socialComments via sourceReviewId -> must be deduplicated
      reviews: [
        {
          id: 101,
          restaurantId: 1,
          authorName: 'Aravind',
          rating: 5,
          source: 'Google Business',
          comment: 'Best Karupatti coffee!',
          reviewDate: '2026-11-27',
          createdAt: '2026-11-27T13:00:00Z', // Fri 18:30 IST
          sentiment: 'positive',
          topics: ['Taste'],
          complaintFlag: false,
          replyDraft: '',
          replyStatus: 'none',
          approvedAt: null,
          publishedAt: null,
        },
        {
          id: 102,
          restaurantId: 1,
          authorName: 'Meena',
          rating: 5,
          source: 'Facebook',
          comment: 'Great evening vibes',
          reviewDate: '2026-10-01',
          createdAt: '2026-10-01T04:00:00Z', // Outside 30d window (Thu 09:30 IST)
          sentiment: 'positive',
          topics: ['Ambience'],
          complaintFlag: false,
          replyDraft: '',
          replyStatus: 'none',
          approvedAt: null,
          publishedAt: null,
        },
      ],
      socialComments: [
        {
          id: 501,
          platform: 'google_business',
          commentedAt: '2026-11-27T13:00:00Z', // Fri 18:30 IST (duplicate of review 101)
          authorName: 'Aravind',
          sourceReviewId: 101,
          targetType: 'review',
        },
        {
          id: 502,
          platform: 'instagram',
          commentedAt: '2026-11-27T13:20:00Z', // Fri 18:50 IST
          authorName: 'coffee_lover',
          targetType: 'comment',
        },
      ],
      socialPosts: [
        {
          id: 901,
          restaurantId: 1,
          socialAccountId: 1,
          campaignId: null,
          contentItemId: null,
          platform: 'instagram',
          externalPostId: 'ig_p_1',
          postType: 'reel',
          caption: 'Evening Filter Coffee Pour',
          publishedAt: '2026-11-27T13:05:00Z', // Fri 18:35 IST
          latestMetrics: {
            engagement: 42,
            likes: 35,
            comments: 5,
            shares: 2,
          } as any,
        } as any,
      ],
      whatsappMessages: [
        {
          id: 701,
          direction: 'inbound',
          timestamp: '2026-11-27T13:10:00Z', // Fri 18:40 IST
          customerPhone: '919876543210',
        },
      ],
    });

    // Review 101 was deduplicated against socialComment 501 -> 5 unique events total
    assert.equal(events.length, 5);

    // 30-day window excludes the Oct 1 Facebook review -> 4 events all landing in Fri 6 PM IST
    const matrix30d = buildActivityHeatmapMatrix({
      events,
      channelFilter: 'all',
      windowKey: '30d',
      metricMode: 'interactions',
      nowMs,
    });

    assert.equal(matrix30d.cells.length, 168);
    assert.equal(matrix30d.totalInteractions, 4);
    assert.ok(matrix30d.peakCell);
    assert.equal(matrix30d.peakCell.dayLabel, 'Fri');
    assert.equal(matrix30d.peakCell.hour, 18);
    assert.equal(matrix30d.peakCell.interactions, 4);
    assert.equal(matrix30d.peakCell.byChannel.google_business, 1);
    assert.equal(matrix30d.peakCell.byChannel.instagram, 2);
    assert.equal(matrix30d.peakCell.byChannel.whatsapp, 1);
    assert.equal(matrix30d.busiestDay?.fullDayLabel, 'Friday');
    assert.equal(matrix30d.topChannel?.channel, 'instagram');

    // Weighted score mode reflects the Instagram reel's 42 engagement units
    const weighted30d = buildActivityHeatmapMatrix({
      events,
      channelFilter: 'instagram',
      windowKey: '30d',
      metricMode: 'engagement',
      nowMs,
    });
    assert.equal(weighted30d.peakCell?.value, 44); // 42 post engagement + 2 comment weight

    // All-time window brings back the Oct 1 Facebook review
    const allTimeFb = buildActivityHeatmapMatrix({
      events,
      channelFilter: 'facebook',
      windowKey: 'all',
      metricMode: 'interactions',
      nowMs,
    });
    assert.equal(allTimeFb.totalInteractions, 1);
    assert.equal(allTimeFb.peakCell?.dayLabel, 'Thu');
    assert.equal(allTimeFb.peakCell?.hour, 9);
  });
});
