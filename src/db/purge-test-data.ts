import {
  deleteDoc,
  queryCollection,
} from './firestore-rest.ts';

// Exact signatures of legacy seeded/test records so real user-created data is never touched.
const SEEDED_MENU_NAMES = new Set([
  'Royal Banana Leaf Sadhya',
  'Ghee Roast Masala Dosa',
  'Chettinad Brass-Pot Biryani',
  'Kumbakonam Degree Filter Coffee',
]);

const SEEDED_KEYWORD_TERMS = new Set([
  'best banana leaf meals in Alwarpet',
  'authentic South Indian family restaurant Chennai',
  'Chettinad biryani catering near Mylapore',
]);

const SEEDED_REVIEW_AUTHORS = new Set([
  'Karthikeyan Subramanian',
  'Karthik Subramanian',
  'Meenakshi Sundaram',
  'Ramesh Babu',
  'Ramesh Babu (Website Order #PN-408)',
  '@arun_foodie_tn',
  '@divya_travels_south',
  'Anitha Rajendran',
  'Anitha Rajendran (+91 9842* ***12)',
  'Senthil Nathan',
  'Senthil Kumar',
  'Priya Dharshini',
  'Aravindhan R',
  'Arvind Raghavan',
  'Priya Venkat',
]);

const SEEDED_UNIFIED_FEEDBACK_EXTERNAL_IDS = new Set([
  'gbp_rev_paanagam_valaiyappatti_101',
  'gbp_rev_paanagam_valaiyappatti_102',
  'fb_rec_paanagam_page_201',
  'fb_comment_paanagam_post_202',
  'ig_comment_reel_301',
  'ig_mention_story_302',
  'web_inq_order_401',
  'wa_fb_msg_501',
  'gbp_sample_001',
  'fb_sample_002',
  'gbp_sample_003',
  'gbp_sample_004',
  'fb_sample_005',
]);

export function isSeededUnifiedFeedbackRecord(doc: Record<string, any> | null | undefined): boolean {
  if (!doc) return false;
  const author = String(doc.authorName || '').trim();
  const extId = String(doc.externalId || doc.externalReviewId || doc.sourceReviewId || '').trim();
  return SEEDED_REVIEW_AUTHORS.has(author) || SEEDED_UNIFIED_FEEDBACK_EXTERNAL_IDS.has(extId);
}

const SEEDED_COMPETITOR_NAMES = new Set([
  'Dakshin Spice Courtyard',
  'Madurai Virundhu Bhavan',
]);

const SEEDED_CAMPAIGN_TITLES = new Set([
  'Weekend Banana Leaf Sadhya Launch',
]);

const SEEDED_CONTENT_TITLES = new Set([
  'Sunday Banana Leaf Sadhya Feast',
]);

const SEEDED_RECOMMENDATION_OPPORTUNITIES = new Set([
  'Connect Google Business Profile to unlock live profile audit & search views',
  'Address Friday evening valet wait & takeaway packaging complaint',
]);

const SEEDED_NOTIFICATION_TITLES = new Set([
  '1 campaign post awaiting owner approval',
  'Facebook Pages token expired',
  'New 2-star complaint requires response',
]);

const SEEDED_LAUNCH_TASK_TITLES = new Set([
  'Verify FSSAI license display & fire safety compliance sign-off',
  'Calibrate brass filter coffee decoction & Paanagam jaggery ratios',
  'Connect POS API in Read-Only mode & validate menu SKU mapping',
  'Install Trichy Rd Valaiyappatti highway directional boards',
  'Morning fresh milk, palm jaggery & banana leaf quality audit',
]);

const SEEDED_LAUNCH_ACTIVITY_TITLES = new Set([
  'Valaiyappatti Community & Friends Soft-Launch Coffee Tasting',
  'Trichy Highway Traveller Morning Filter Coffee Welcome Offer',
]);

const SEEDED_GROWTH_GOAL_TITLES = new Set([
  'Monthly Net Dining & Coffee Revenue',
  'Monthly Completed POS Orders',
  'Average Order Value (AOV)',
  'Quarterly New Diner Acquisition',
  'Quarterly 30-Day Customer Retention Rate',
  'Monthly Repeat Diner Percentage',
  'Verified Customer Review Volume',
]);

const SIMULATED_WHATSAPP_NAMES = new Set([
  'Automated Probe',
  'Priya Raman',
  'Senthil Nathan',
  'Anitha Krishnan',
  'Karthik Kumar',
]);

const SIMULATED_WHATSAPP_PHONES = new Set([
  '919842212345',
  '919443355667',
  '919840098765',
]);

const SEEDED_APPROVAL_EVENT_DETAILS =
  'Submitted campaign post v1 with accepted hero dish photo for owner approval.';

export function isSimulatedWhatsappMessage(msg: Record<string, any>): boolean {
  const deliveryMode = String(msg?.deliveryMode || '');
  const wamid = String(msg?.wamid || '');
  const customerName = String(msg?.customerName || '').trim();
  const customerPhone = String(msg?.customerPhone || '').replace(/\D+/g, '');

  if (deliveryMode === 'simulated_inbound') return true;
  if (wamid.startsWith('wamid.sim_') || wamid.startsWith('wamid.probe_')) return true;
  if (customerName === 'Automated Probe') return true;
  if (
    SIMULATED_WHATSAPP_NAMES.has(customerName) &&
    SIMULATED_WHATSAPP_PHONES.has(customerPhone)
  ) {
    return true;
  }
  return false;
}

export function isLegacySeededApprovalEvent(ev: Record<string, any>): boolean {
  return String(ev?.details || '') === SEEDED_APPROVAL_EVENT_DETAILS;
}

export interface PurgeTestDataResult {
  deletedCount: number;
  byCollection: Record<string, number>;
}

const purgedRestaurants = new Set<string>();
const pendingPurges = new Map<string, Promise<PurgeTestDataResult>>();

async function deleteMatchingDocs(
  rParent: string,
  collectionId: string,
  ownerFilter: Array<{ field: string; op: 'EQUAL'; value: string }>,
  idToken: string,
  predicate: (doc: Record<string, any>) => boolean
): Promise<number> {
  const docs = await queryCollection<Record<string, any>>(
    rParent,
    collectionId,
    ownerFilter,
    idToken
  ).catch(() => []);

  const targets = docs.filter((d) => d && d.id != null && predicate(d));
  if (targets.length === 0) return 0;

  let deleted = 0;
  await Promise.all(
    targets.map(async (doc) => {
      try {
        await deleteDoc(`${rParent}/${collectionId}/${doc.id}`, idToken);
        deleted += 1;
      } catch {
        // Ignore individual deletion failures so other collections finish cleanly.
      }
    })
  );
  return deleted;
}

export async function purgeLegacyTestData(params: {
  restaurantId: number;
  ownerUid: string;
  idToken: string;
  force?: boolean;
}): Promise<PurgeTestDataResult> {
  const { restaurantId, ownerUid, idToken, force = false } = params;
  const cacheKey = `${ownerUid}:${restaurantId}`;

  if (!force && purgedRestaurants.has(cacheKey)) {
    return { deletedCount: 0, byCollection: {} };
  }

  const existing = pendingPurges.get(cacheKey);
  if (existing && !force) {
    return existing;
  }

  const run = (async (): Promise<PurgeTestDataResult> => {
    const rParent = `restaurants/${restaurantId}`;
    const ownerFilter = [{ field: 'ownerUid', op: 'EQUAL' as const, value: ownerUid }];

    const isSamplePosRecord = (d: Record<string, any>) =>
      String(d.sourceProvider || '').startsWith('SAMPLE_TEST_DATA') ||
      String(d.dedupeKey || '').includes('SAMPLE_TEST_DATA') ||
      String(d.lotId || '') === 'LOT-PALM-001' ||
      String(d.lotId || '') === 'LOT-PALM-002' ||
      String(d.externalRecipeId || '') === 'REC-PANAKAM';

    const tasks: Array<[string, Promise<number>]> = [
      [
        'menuItems',
        deleteMatchingDocs(rParent, 'menuItems', ownerFilter, idToken, (d) =>
          SEEDED_MENU_NAMES.has(String(d.name || ''))
        ),
      ],
      [
        'keywords',
        deleteMatchingDocs(rParent, 'keywords', ownerFilter, idToken, (d) =>
          SEEDED_KEYWORD_TERMS.has(String(d.term || ''))
        ),
      ],
      [
        'reviews',
        deleteMatchingDocs(rParent, 'reviews', ownerFilter, idToken, (d) =>
          isSeededUnifiedFeedbackRecord(d)
        ),
      ],
      [
        'customer_feedback_unified',
        deleteMatchingDocs(rParent, 'customer_feedback_unified', ownerFilter, idToken, (d) =>
          isSeededUnifiedFeedbackRecord(d)
        ),
      ],
      [
        'reviewResponderReviews',
        deleteMatchingDocs(rParent, 'reviewResponderReviews', ownerFilter, idToken, (d) =>
          isSeededUnifiedFeedbackRecord(d)
        ),
      ],
      [
        'competitors',
        deleteMatchingDocs(rParent, 'competitors', ownerFilter, idToken, (d) =>
          SEEDED_COMPETITOR_NAMES.has(String(d.name || ''))
        ),
      ],
      [
        'campaigns',
        deleteMatchingDocs(rParent, 'campaigns', ownerFilter, idToken, (d) =>
          SEEDED_CAMPAIGN_TITLES.has(String(d.title || ''))
        ),
      ],
      [
        'contentItems',
        deleteMatchingDocs(rParent, 'contentItems', ownerFilter, idToken, (d) =>
          SEEDED_CONTENT_TITLES.has(String(d.title || ''))
        ),
      ],
      [
        'assets',
        deleteMatchingDocs(
          rParent,
          'assets',
          ownerFilter,
          idToken,
          (d) => String(d.provider || '') === 'studio-seed'
        ),
      ],
      [
        'recommendations',
        deleteMatchingDocs(rParent, 'recommendations', ownerFilter, idToken, (d) =>
          SEEDED_RECOMMENDATION_OPPORTUNITIES.has(String(d.opportunity || ''))
        ),
      ],
      [
        'notifications',
        deleteMatchingDocs(rParent, 'notifications', ownerFilter, idToken, (d) =>
          SEEDED_NOTIFICATION_TITLES.has(String(d.title || ''))
        ),
      ],
      [
        'launchPlans',
        deleteMatchingDocs(
          rParent,
          'launchPlans',
          ownerFilter,
          idToken,
          (d) =>
            String(d.postLaunchNotes || '') ===
              'Soft launch tasting scheduled one week prior to 27 Dec Valaiyappatti opening.' &&
            Number(d.totalBudget) === 450000
        ),
      ],
      [
        'launchTasks',
        deleteMatchingDocs(rParent, 'launchTasks', ownerFilter, idToken, (d) =>
          SEEDED_LAUNCH_TASK_TITLES.has(String(d.title || ''))
        ),
      ],
      [
        'launchActivities',
        deleteMatchingDocs(rParent, 'launchActivities', ownerFilter, idToken, (d) =>
          SEEDED_LAUNCH_ACTIVITY_TITLES.has(String(d.title || ''))
        ),
      ],
      [
        'growthGoals',
        deleteMatchingDocs(
          rParent,
          'growthGoals',
          ownerFilter,
          idToken,
          (d) =>
            SEEDED_GROWTH_GOAL_TITLES.has(String(d.title || '')) &&
            String(d.notes || '') === 'Synced against verified LocalBoost & read-only POS records.'
        ),
      ],
      [
        'posSalesSummaries',
        deleteMatchingDocs(rParent, 'posSalesSummaries', ownerFilter, idToken, isSamplePosRecord),
      ],
      [
        'posProductStats',
        deleteMatchingDocs(rParent, 'posProductStats', ownerFilter, idToken, isSamplePosRecord),
      ],
      [
        'posPaymentSummaries',
        deleteMatchingDocs(rParent, 'posPaymentSummaries', ownerFilter, idToken, isSamplePosRecord),
      ],
      [
        'posPurchaseLots',
        deleteMatchingDocs(rParent, 'posPurchaseLots', ownerFilter, idToken, isSamplePosRecord),
      ],
      [
        'posRecipesBom',
        deleteMatchingDocs(rParent, 'posRecipesBom', ownerFilter, idToken, isSamplePosRecord),
      ],
      [
        'posStockMovements',
        deleteMatchingDocs(rParent, 'posStockMovements', ownerFilter, idToken, isSamplePosRecord),
      ],
      [
        'posOperatingExpenses',
        deleteMatchingDocs(rParent, 'posOperatingExpenses', ownerFilter, idToken, isSamplePosRecord),
      ],
      [
        'whatsappMessages',
        deleteMatchingDocs(
          rParent,
          'whatsappMessages',
          ownerFilter,
          idToken,
          isSimulatedWhatsappMessage
        ),
      ],
      [
        'customers',
        deleteMatchingDocs(rParent, 'customers', ownerFilter, idToken, (d) => {
          const name = String(d.fullName || '').trim();
          const phone = String(d.normalizedPhone || d.phone || '').replace(/\D+/g, '');
          return (
            name === 'Automated Probe' ||
            (SIMULATED_WHATSAPP_NAMES.has(name) && SIMULATED_WHATSAPP_PHONES.has(phone))
          );
        }),
      ],
    ];

    const entries = await Promise.all(
      tasks.map(async ([col, promise]) => [col, await promise] as const)
    );

    const byCollection: Record<string, number> = {};
    let deletedCount = 0;
    for (const [col, count] of entries) {
      if (count > 0) {
        byCollection[col] = count;
        deletedCount += count;
      }
    }

    purgedRestaurants.add(cacheKey);
    return { deletedCount, byCollection };
  })();

  pendingPurges.set(cacheKey, run);
  try {
    return await run;
  } finally {
    pendingPurges.delete(cacheKey);
  }
}
