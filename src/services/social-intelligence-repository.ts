import fs from 'node:fs';
import path from 'node:path';
import {
  computeContentHash,
  type AiReplyDraftRecord,
  type AnalyticsSyncLogRecord,
  type CampaignInsightRecord,
  type CampaignPerformanceRecord,
  type GrowthInsightRecord,
  type ReplyPublicationLogRecord,
  type SentimentAnalysisRecord,
  type SocialAccountRecord,
  type SocialCommentRecord,
  type SocialPlatform,
  type SocialPostMetricSnapshot,
  type SocialPostRecord,
} from './social-intelligence-types.ts';

interface RestaurantSocialStore {
  nextId: number;
  accounts: SocialAccountRecord[];
  posts: SocialPostRecord[];
  postMetrics: SocialPostMetricSnapshot[];
  comments: SocialCommentRecord[];
  sentiments: SentimentAnalysisRecord[];
  replyDrafts: AiReplyDraftRecord[];
  replyPublicationLogs: ReplyPublicationLogRecord[];
  growthInsights: GrowthInsightRecord[];
  campaignInsights: CampaignInsightRecord[];
  campaignPerformance: CampaignPerformanceRecord[];
  syncLogs: AnalyticsSyncLogRecord[];
}

interface RootSocialStoreFile {
  version: number;
  restaurants: Record<string, RestaurantSocialStore>;
}

const DEFAULT_STORE_PATH = path.resolve(process.cwd(), 'data', 'social-intelligence-store.json');

function createEmptyRestaurantStore(): RestaurantSocialStore {
  return {
    nextId: 1000,
    accounts: [],
    posts: [],
    postMetrics: [],
    comments: [],
    sentiments: [],
    replyDrafts: [],
    replyPublicationLogs: [],
    growthInsights: [],
    campaignInsights: [],
    campaignPerformance: [],
    syncLogs: [],
  };
}

export class SocialIntelligenceRepository {
  private storePath: string;
  private cache: RootSocialStoreFile | null = null;

  constructor(storePath?: string) {
    this.storePath = storePath || DEFAULT_STORE_PATH;
  }

  private loadRoot(): RootSocialStoreFile {
    if (this.cache) return this.cache;
    try {
      if (fs.existsSync(this.storePath)) {
        const raw = fs.readFileSync(this.storePath, 'utf8');
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object' && parsed.restaurants) {
          this.cache = parsed as RootSocialStoreFile;
          return this.cache;
        }
      }
    } catch (err: any) {
      console.warn('[SocialIntelRepo] Failed to read store file, initializing fresh store:', err?.message || err);
    }
    this.cache = { version: 1, restaurants: {} };
    return this.cache;
  }

  private persist(): void {
    if (!this.cache) return;
    try {
      const dir = path.dirname(this.storePath);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
      const tmp = `${this.storePath}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(this.cache, null, 2), 'utf8');
      fs.renameSync(tmp, this.storePath);
    } catch (err: any) {
      console.warn('[SocialIntelRepo] Failed to persist store:', err?.message || err);
    }
  }

  private getBucket(restaurantId: number): RestaurantSocialStore {
    const root = this.loadRoot();
    const key = String(restaurantId);
    if (!root.restaurants[key]) {
      root.restaurants[key] = createEmptyRestaurantStore();
    }
    return root.restaurants[key];
  }

  private allocId(bucket: RestaurantSocialStore): number {
    bucket.nextId += 1;
    return bucket.nextId;
  }

  public getTenantSnapshot(restaurantId: number, ownerUid: string) {
    const b = this.getBucket(restaurantId);
    const owns = (r: { ownerUid?: string; restaurantId: number }) =>
      r.restaurantId === restaurantId && (!ownerUid || !r.ownerUid || r.ownerUid === ownerUid);

    return {
      accounts: b.accounts.filter(owns),
      posts: b.posts.filter(owns),
      postMetrics: b.postMetrics.filter((m) => m.restaurantId === restaurantId),
      comments: b.comments.filter(owns),
      sentiments: b.sentiments.filter(owns),
      replyDrafts: b.replyDrafts.filter(owns),
      replyPublicationLogs: b.replyPublicationLogs.filter(owns),
      growthInsights: b.growthInsights.filter(owns),
      campaignInsights: b.campaignInsights.filter(owns),
      campaignPerformance: b.campaignPerformance.filter(owns),
      syncLogs: b.syncLogs.filter(owns),
    };
  }

  // 1. Social Accounts (idempotent upsert by restaurantId + platform + externalAccountId)
  public upsertAccount(
    input: Omit<SocialAccountRecord, 'id' | 'updatedAt'>
  ): SocialAccountRecord {
    const b = this.getBucket(input.restaurantId);
    const now = new Date().toISOString();
    const existing = b.accounts.find(
      (a) =>
        a.restaurantId === input.restaurantId &&
        a.platform === input.platform &&
        a.externalAccountId === input.externalAccountId
    );
    if (existing) {
      Object.assign(existing, {
        ...input,
        id: existing.id,
        updatedAt: now,
      });
      this.persist();
      return existing;
    }
    const created: SocialAccountRecord = {
      ...input,
      id: this.allocId(b),
      updatedAt: now,
    };
    b.accounts.push(created);
    this.persist();
    return created;
  }

  // 2. Social Posts (idempotent upsert by restaurantId + platform + externalPostId; NEVER destroys history)
  public upsertPost(
    input: Omit<SocialPostRecord, 'id' | 'updatedAt'>
  ): { post: SocialPostRecord; created: boolean } {
    const b = this.getBucket(input.restaurantId);
    const now = new Date().toISOString();
    const existing = b.posts.find(
      (p) =>
        p.restaurantId === input.restaurantId &&
        p.platform === input.platform &&
        p.externalPostId === input.externalPostId
    );
    if (existing) {
      existing.accountName = input.accountName || existing.accountName;
      existing.socialAccountId = input.socialAccountId ?? existing.socialAccountId;
      existing.postType = input.postType || existing.postType;
      existing.caption = input.caption || existing.caption;
      existing.mediaUrl = input.mediaUrl ?? existing.mediaUrl;
      existing.thumbnailUrl = input.thumbnailUrl ?? existing.thumbnailUrl;
      existing.permalinkUrl = input.permalinkUrl ?? existing.permalinkUrl;
      existing.publishingStatus = input.publishingStatus || existing.publishingStatus;
      existing.publishedAt = input.publishedAt || existing.publishedAt;
      existing.lastSyncedAt = input.lastSyncedAt || now;
      existing.campaignId = input.campaignId ?? existing.campaignId;
      existing.contentItemId = input.contentItemId ?? existing.contentItemId;
      existing.menuTags = input.menuTags.length > 0 ? input.menuTags : existing.menuTags;
      existing.rawMetadata = { ...existing.rawMetadata, ...input.rawMetadata };
      existing.updatedAt = now;
      this.persist();
      return { post: existing, created: false };
    }

    const created: SocialPostRecord = {
      ...input,
      id: this.allocId(b),
      updatedAt: now,
    };
    b.posts.push(created);
    this.persist();
    return { post: created, created: true };
  }

  public getPostById(restaurantId: number, ownerUid: string, postId: number): SocialPostRecord | null {
    const snap = this.getTenantSnapshot(restaurantId, ownerUid);
    return snap.posts.find((p) => p.id === postId) || null;
  }

  public updatePostContentTags(
    restaurantId: number,
    postId: number,
    input: {
      contentType: SocialPostRecord['contentType'];
      contentTags: NonNullable<SocialPostRecord['contentTags']>;
      contentTagSource: NonNullable<SocialPostRecord['contentTagSource']>;
      contentTagConfidence: number | null;
      contentTagHash: string | null;
    }
  ): SocialPostRecord | null {
    const b = this.getBucket(restaurantId);
    const post = b.posts.find((p) => p.restaurantId === restaurantId && p.id === postId);
    if (!post) return null;
    const now = new Date().toISOString();
    post.contentType = input.contentType ?? null;
    post.contentTags = input.contentTags;
    post.contentTagSource = input.contentTagSource;
    post.contentTagConfidence = input.contentTagConfidence;
    post.contentTagHash = input.contentTagHash;
    post.contentTaggedAt = now;
    post.updatedAt = now;
    this.persist();
    return post;
  }

  // 3. Historical Post Metrics Snapshots (append-only to preserve historical trend!)
  public appendPostMetricsSnapshot(
    input: Omit<SocialPostMetricSnapshot, 'id'>
  ): SocialPostMetricSnapshot {
    const b = this.getBucket(input.restaurantId);
    const record: SocialPostMetricSnapshot = {
      ...input,
      id: this.allocId(b),
    };
    b.postMetrics.push(record);
    // Keep up to 180 historical snapshots per post to keep file bounded while retaining long-term trends
    const forPost = b.postMetrics.filter((m) => m.socialPostId === input.socialPostId);
    if (forPost.length > 180) {
      const dropIds = new Set(forPost.slice(0, forPost.length - 180).map((m) => m.id));
      b.postMetrics = b.postMetrics.filter((m) => !dropIds.has(m.id));
    }
    this.persist();
    return record;
  }

  public getMetricsHistoryForPost(restaurantId: number, socialPostId: number): SocialPostMetricSnapshot[] {
    const b = this.getBucket(restaurantId);
    return b.postMetrics
      .filter((m) => m.restaurantId === restaurantId && m.socialPostId === socialPostId)
      .sort((a, z) => a.snapshotAt.localeCompare(z.snapshotAt));
  }

  public getMetricsHistoryForPostWindow(
    restaurantId: number,
    socialPostId: number,
    windowDays = 30,
    nowMs = Date.now()
  ): SocialPostMetricSnapshot[] {
    const cutoffMs = nowMs - Math.max(1, windowDays) * 86400000;
    return this.getMetricsHistoryForPost(restaurantId, socialPostId).filter((m) => {
      const ts = Date.parse(m.snapshotAt);
      return Number.isFinite(ts) && ts >= cutoffMs;
    });
  }

  public getMetricsWindowForRestaurant(
    restaurantId: number,
    windowDays = 30,
    nowMs = Date.now()
  ): SocialPostMetricSnapshot[] {
    const b = this.getBucket(restaurantId);
    const cutoffMs = nowMs - Math.max(1, windowDays) * 86400000;
    return b.postMetrics
      .filter((m) => {
        if (m.restaurantId !== restaurantId) return false;
        const ts = Date.parse(m.snapshotAt);
        return Number.isFinite(ts) && ts >= cutoffMs && ts <= nowMs + 60000;
      })
      .sort((a, z) => a.snapshotAt.localeCompare(z.snapshotAt));
  }

  public getLatestMetricsMap(restaurantId: number): Map<number, { latest: SocialPostMetricSnapshot; previous: SocialPostMetricSnapshot | null }> {
    const b = this.getBucket(restaurantId);
    const byPost = new Map<number, SocialPostMetricSnapshot[]>();
    for (const m of b.postMetrics) {
      if (m.restaurantId !== restaurantId) continue;
      const list = byPost.get(m.socialPostId) || [];
      list.push(m);
      byPost.set(m.socialPostId, list);
    }
    const result = new Map<number, { latest: SocialPostMetricSnapshot; previous: SocialPostMetricSnapshot | null }>();
    for (const [postId, list] of byPost.entries()) {
      list.sort((a, z) => a.snapshotAt.localeCompare(z.snapshotAt));
      const latest = list[list.length - 1];
      const previous = list.length >= 2 ? list[list.length - 2] : null;
      result.set(postId, { latest, previous });
    }
    return result;
  }

  // 4. Social Comments & Reviews (idempotent upsert, never overwrites original raw text with AI output)
  public upsertCommentOrReview(
    input: Omit<SocialCommentRecord, 'id' | 'contentHash' | 'updatedAt'>
  ): { item: SocialCommentRecord; created: boolean } {
    const b = this.getBucket(input.restaurantId);
    const now = new Date().toISOString();
    const contentHash = computeContentHash(input.message);
    const existing = b.comments.find(
      (c) =>
        c.restaurantId === input.restaurantId &&
        c.platform === input.platform &&
        c.externalCommentId === input.externalCommentId
    );
    if (existing) {
      existing.authorName = input.authorName || existing.authorName;
      existing.message = input.message || existing.message;
      existing.contentHash = contentHash;
      existing.socialPostId = input.socialPostId ?? existing.socialPostId;
      existing.rating = input.rating ?? existing.rating;
      existing.sourceReviewId = input.sourceReviewId ?? existing.sourceReviewId;
      // Preserve published reply state if already published locally or remotely
      if (input.publishedReplyText && !existing.publishedReplyText) {
        existing.publishedReplyText = input.publishedReplyText;
        existing.replyStatus = 'published';
        existing.repliedAt = input.repliedAt || now;
      }
      existing.rawMetadata = { ...existing.rawMetadata, ...input.rawMetadata };
      existing.updatedAt = now;
      this.persist();
      return { item: existing, created: false };
    }
    const created: SocialCommentRecord = {
      ...input,
      id: this.allocId(b),
      contentHash,
      updatedAt: now,
    };
    b.comments.push(created);
    this.persist();
    return { item: created, created: true };
  }

  public getCommentById(restaurantId: number, ownerUid: string, commentId: number): SocialCommentRecord | null {
    const snap = this.getTenantSnapshot(restaurantId, ownerUid);
    return snap.comments.find((c) => c.id === commentId) || null;
  }

  public updateCommentReplyState(
    restaurantId: number,
    commentId: number,
    patch: Partial<
      Pick<
        SocialCommentRecord,
        'replyStatus' | 'publishedReplyText' | 'publishedReplyExternalId' | 'repliedAt' | 'detectedLanguage'
      >
    >
  ): SocialCommentRecord | null {
    const b = this.getBucket(restaurantId);
    const target = b.comments.find((c) => c.id === commentId && c.restaurantId === restaurantId);
    if (!target) return null;
    Object.assign(target, patch, { updatedAt: new Date().toISOString() });
    this.persist();
    return target;
  }

  // 5. Sentiment Analysis (content-hash cache + target lookup)
  public findCachedSentimentByHash(
    restaurantId: number,
    contentHash: string
  ): SentimentAnalysisRecord | null {
    const b = this.getBucket(restaurantId);
    return (
      b.sentiments.find((s) => s.restaurantId === restaurantId && s.contentHash === contentHash) ||
      null
    );
  }

  public upsertSentimentAnalysis(
    input: Omit<SentimentAnalysisRecord, 'id'>
  ): SentimentAnalysisRecord {
    const b = this.getBucket(input.restaurantId);
    const existing = b.sentiments.find(
      (s) =>
        s.restaurantId === input.restaurantId &&
        s.targetType === input.targetType &&
        s.targetId === input.targetId
    );
    if (existing) {
      Object.assign(existing, { ...input, id: existing.id });
      this.persist();
      return existing;
    }
    const created: SentimentAnalysisRecord = {
      ...input,
      id: this.allocId(b),
    };
    b.sentiments.push(created);
    this.persist();
    return created;
  }

  // 6. AI Reply Drafts (versioned; editing invalidates prior owner approval!)
  public getReplyDraftForTarget(
    restaurantId: number,
    targetId: number
  ): AiReplyDraftRecord | null {
    const b = this.getBucket(restaurantId);
    return (
      b.replyDrafts.find((d) => d.restaurantId === restaurantId && d.targetId === targetId) || null
    );
  }

  public upsertReplyDraft(
    input: Omit<AiReplyDraftRecord, 'id' | 'version' | 'createdAt' | 'updatedAt'>
  ): AiReplyDraftRecord {
    const b = this.getBucket(input.restaurantId);
    const now = new Date().toISOString();
    const existing = b.replyDrafts.find(
      (d) => d.restaurantId === input.restaurantId && d.targetId === input.targetId
    );
    if (existing) {
      const nextVersion = existing.version + 1;
      Object.assign(existing, {
        ...input,
        id: existing.id,
        version: nextVersion,
        // Editing or regenerating invalidates prior owner approval
        approvedVersion: null,
        approvedByUid: null,
        approvedByEmail: null,
        approvedAt: null,
        updatedAt: now,
      });
      this.persist();
      return existing;
    }
    const created: AiReplyDraftRecord = {
      ...input,
      id: this.allocId(b),
      version: 1,
      createdAt: now,
      updatedAt: now,
    };
    b.replyDrafts.push(created);
    this.persist();
    return created;
  }

  public updateReplyDraft(
    restaurantId: number,
    draftId: number,
    patch: Partial<AiReplyDraftRecord>,
    incrementVersion = false
  ): AiReplyDraftRecord | null {
    const b = this.getBucket(restaurantId);
    const target = b.replyDrafts.find((d) => d.id === draftId && d.restaurantId === restaurantId);
    if (!target) return null;
    if (incrementVersion) {
      target.version += 1;
      target.approvedVersion = null;
      target.approvedByUid = null;
      target.approvedByEmail = null;
      target.approvedAt = null;
    }
    Object.assign(target, patch, { updatedAt: new Date().toISOString() });
    this.persist();
    return target;
  }

  // 7. Reply Publication Logs (append-only immutable audit log)
  public appendReplyPublicationLog(
    input: Omit<ReplyPublicationLogRecord, 'id' | 'createdAt'>
  ): ReplyPublicationLogRecord {
    const b = this.getBucket(input.restaurantId);
    const created: ReplyPublicationLogRecord = {
      ...input,
      id: this.allocId(b),
      createdAt: new Date().toISOString(),
    };
    b.replyPublicationLogs.unshift(created);
    if (b.replyPublicationLogs.length > 500) {
      b.replyPublicationLogs = b.replyPublicationLogs.slice(0, 500);
    }
    this.persist();
    return created;
  }

  // 8. Growth Insights
  public saveGrowthInsights(
    restaurantId: number,
    ownerUid: string,
    insights: Array<Omit<GrowthInsightRecord, 'id' | 'restaurantId' | 'ownerUid' | 'createdAt'>>,
    replaceOpenNonCampaign = true
  ): GrowthInsightRecord[] {
    const b = this.getBucket(restaurantId);
    const now = new Date().toISOString();
    if (replaceOpenNonCampaign) {
      // Retain converted_to_campaign and campaign_learning insights for historical learning loop!
      b.growthInsights = b.growthInsights.filter(
        (g) => g.status === 'converted_to_campaign' || g.insightType === 'campaign_learning'
      );
    }
    const created: GrowthInsightRecord[] = insights.map((ins) => ({
      ...ins,
      id: this.allocId(b),
      restaurantId,
      ownerUid,
      createdAt: now,
    }));
    b.growthInsights.unshift(...created);
    if (b.growthInsights.length > 120) {
      b.growthInsights = b.growthInsights.slice(0, 120);
    }
    this.persist();
    return created;
  }

  public getGrowthInsightById(
    restaurantId: number,
    ownerUid: string,
    insightId: number
  ): GrowthInsightRecord | null {
    const snap = this.getTenantSnapshot(restaurantId, ownerUid);
    return snap.growthInsights.find((g) => g.id === insightId) || null;
  }

  public updateGrowthInsightStatus(
    restaurantId: number,
    insightId: number,
    status: GrowthInsightRecord['status']
  ): GrowthInsightRecord | null {
    const b = this.getBucket(restaurantId);
    const target = b.growthInsights.find((g) => g.id === insightId && g.restaurantId === restaurantId);
    if (!target) return null;
    target.status = status;
    this.persist();
    return target;
  }

  // 9. Campaign Insights (editable Campaign Planner drafts generated from insights)
  public createCampaignInsight(
    input: Omit<CampaignInsightRecord, 'id' | 'createdAt' | 'updatedAt'>
  ): CampaignInsightRecord {
    const b = this.getBucket(input.restaurantId);
    const now = new Date().toISOString();
    const created: CampaignInsightRecord = {
      ...input,
      id: this.allocId(b),
      createdAt: now,
      updatedAt: now,
    };
    b.campaignInsights.unshift(created);
    this.persist();
    return created;
  }

  public updateCampaignInsight(
    restaurantId: number,
    campaignInsightId: number,
    patch: Partial<CampaignInsightRecord>
  ): CampaignInsightRecord | null {
    const b = this.getBucket(restaurantId);
    const target = b.campaignInsights.find(
      (c) => c.id === campaignInsightId && c.restaurantId === restaurantId
    );
    if (!target) return null;
    Object.assign(target, patch, { updatedAt: new Date().toISOString() });
    this.persist();
    return target;
  }

  public getCampaignInsightById(
    restaurantId: number,
    ownerUid: string,
    campaignInsightId: number
  ): CampaignInsightRecord | null {
    const snap = this.getTenantSnapshot(restaurantId, ownerUid);
    return snap.campaignInsights.find((c) => c.id === campaignInsightId) || null;
  }

  // 10. Campaign Performance Feedback Loop
  public saveCampaignPerformance(
    input: Omit<CampaignPerformanceRecord, 'id' | 'evaluatedAt'>
  ): CampaignPerformanceRecord {
    const b = this.getBucket(input.restaurantId);
    const now = new Date().toISOString();
    const created: CampaignPerformanceRecord = {
      ...input,
      id: this.allocId(b),
      evaluatedAt: now,
    };
    b.campaignPerformance.unshift(created);
    if (b.campaignPerformance.length > 200) {
      b.campaignPerformance = b.campaignPerformance.slice(0, 200);
    }
    this.persist();
    return created;
  }

  // 11. Sync Logs
  public appendSyncLog(
    input: Omit<AnalyticsSyncLogRecord, 'id' | 'createdAt'>
  ): AnalyticsSyncLogRecord {
    const b = this.getBucket(input.restaurantId);
    const created: AnalyticsSyncLogRecord = {
      ...input,
      id: this.allocId(b),
      createdAt: new Date().toISOString(),
    };
    b.syncLogs.unshift(created);
    if (b.syncLogs.length > 200) {
      b.syncLogs = b.syncLogs.slice(0, 200);
    }
    this.persist();
    return created;
  }

  public getSyncLogs(restaurantId: number, ownerUid: string, limit = 30): AnalyticsSyncLogRecord[] {
    return this.getTenantSnapshot(restaurantId, ownerUid).syncLogs.slice(0, limit);
  }
}

export const socialIntelligenceRepo = new SocialIntelligenceRepository();
