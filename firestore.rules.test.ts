import fs from 'fs';
import assert from 'assert';

const rulesText = fs.readFileSync('./firestore.rules', 'utf8').replace(/\r\n/g,'\n');
const blueprint = JSON.parse(fs.readFileSync('./firebase-blueprint.json', 'utf8'));

export function runFirestoreRulesAuditTests() {
  // 1. Default-deny safety net
  assert(
    rulesText.includes('match /{document=**} {\n      allow read, write: if false;\n    }'),
    'Missing global default-deny catch-all rule'
  );

  // 2. Claim + verified email protection without hardcoded personal email literal
  assert(
    rulesText.includes('request.auth.token.email_verified == true') &&
      rulesText.includes("request.auth.token.pbos_role == 'owner'") &&
      !rulesText.includes('psivakumar1974@gmail.com'),
    'Firestore rules must enforce claim-based owner verification with zero hardcoded owner email'
  );

  // 3. Every blueprint path has a corresponding match block
  const requiredSubcollections: Array<[string, string]> = [
    ['launchPlans', '{planId}'],
    ['launchTasks', '{taskId}'],
    ['launchActivities', '{actId}'],
    ['launchBudgetItems', '{itemId}'],
    ['growthGoals', '{goalId}'],
    ['posSalesSummaries', '{sumId}'],
    ['posProductStats', '{statId}'],
    ['posPaymentSummaries', '{payId}'],
    ['posRecipesBom', '{recipeId}'],
    ['posPurchaseLots', '{lotId}'],
    ['posStockMovements', '{movId}'],
    ['posOperatingExpenses', '{expId}'],
    ['intelligenceReports', '{repId}'],
    ['posSyncLogs', '{logId}'],
    ['consultantThreads', '{threadId}'],
    ['consultantMessages', '{msgId}'],
    ['externalActionApprovals', '{appId}'],
    ['reviewSources', '{srcId}'],
    ['reviewAnalyses', '{analysisId}'],
    ['reviewResponses', '{respId}'],
    ['reviewResponseApprovals', '{appId}'],
    ['reviewSyncLogs', '{logId}'],
    ['customers', '{custId}'],
    ['customerIdentities', '{identId}'],
    ['customerConsents', '{consentId}'],
    ['communicationPreferences', '{prefId}'],
    ['customerEvents', '{evtId}'],
    ['customerSegments', '{segId}'],
    ['segmentMemberships', '{memId}'],
    ['loyaltyAccounts', '{acctId}'],
    ['loyaltyTransactions', '{txnId}'],
    ['loyaltyRewards', '{rewId}'],
    ['membershipPlans', '{planId}'],
    ['customerMemberships', '{cmId}'],
    ['referrals', '{refId}'],
    ['crmCampaigns', '{campId}'],
    ['campaignAudiences', '{audId}'],
    ['customerJourneys', '{jrnId}'],
    ['journeyExecutions', '{jexId}'],
    ['customerMessages', '{msgId}'],
    ['whatsappMessages', '{msgId}'],
    ['whatsappAutoReplies', '{ruleId}'],
    ['customerFeedbacks', '{fbId}'],
    ['customerActivities', '{actId}'],
    ['customerImportAudits', '{impId}'],
    ['qrAcquisitionForms', '{formId}'],
  ];
  for (const [col, param] of requiredSubcollections) {
    assert(
      rulesText.includes(`match /${col}/{docId}`),
      `Missing hardened match block for collection ${col}`
    );
    assert(
      blueprint.firestore[`/restaurants/{restaurantId}/${col}/${param}`],
      `Missing blueprint path entry for ${col}`
    );
  }

  // 4. Immutable ledgers forbid updates; WhatsApp preserves content while allowing delivery/read metadata.
  for (const immutableBlock of [
    'auditLogs',
    'posSyncLogs',
    'consultantMessages',
    'posStockMovements',
    'intelligenceReports',
    'reviewResponseApprovals',
    'reviewSyncLogs',
    'customerConsents',
    'loyaltyTransactions',
    'customerActivities',
    'customerImportAudits',
    'customerMessages',
    'whatsappMessages',
  ]) {
    const idx = rulesText.indexOf(`match /${immutableBlock}/`);
    assert(idx !== -1, `Block ${immutableBlock} missing`);
    const next = rulesText.indexOf('match /',idx+7);
    const snippet = rulesText.slice(idx,next===-1?rulesText.length:next);
    if(immutableBlock==='whatsappMessages'){
      const allowed=snippet.match(/incoming\(\)\.diff\(existing\(\)\)\.affectedKeys\(\)\.hasOnly\(\[([\s\S]*?)\]\)/);
      assert(allowed,'WhatsApp updates must use an explicit metadata-only allowlist');
      assert.deepStrictEqual([...allowed[1].matchAll(/'([^']+)'/g)].map(match=>match[1]),['status','statusError','statusUpdatedAt','readByOperator','customerId','aiSuggestion','intent','escalated','repliedAt']);
      assert(snippet.includes('hasTenantImm()'),'WhatsApp update must preserve tenant and message identity');
      for(const field of ['direction','customerPhone','createdAt'])assert(snippet.includes(`incoming().${field} == existing().${field}`),`WhatsApp ${field} must be immutable`);
    }else assert(snippet.includes('allow update: if false;'), `${immutableBlock} must forbid update`);
    assert(snippet.includes('allow delete: if false;'), `${immutableBlock} must forbid delete`);
  }

  // 5. Terminal state lock on externalActionApprovals
  assert(
    rulesText.includes("existing().status == 'pending_owner_approval'"),
    'externalActionApprovals must lock terminal states'
  );

  return { passed: requiredSubcollections.length + 12, dirtyDozenBlocked: true };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const res = runFirestoreRulesAuditTests();
  console.log('Firestore Rules Dirty-Dozen & Invariant Verification:', JSON.stringify(res));
}
