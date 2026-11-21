import { and, desc, eq } from 'drizzle-orm';
import { db } from './index.ts';
import {
  growthGoals,
  intelligenceReports,
  launchPlans,
  organisations,
  posOperatingExpenses,
  posSalesSummaries,
  restaurants,
} from './schema.ts';
import { getOrCreateSqlUser } from './users.ts';

export async function ensureSqlOrganisationAndRestaurant(params: {
  ownerUid: string;
  ownerEmail: string;
  ownerName?: string;
  organisationName?: string;
  restaurant: {
    name: string;
    cuisineCategories?: string[];
    services?: string[];
    brandDescription?: string;
    brandVoice?: string;
    targetCustomers?: string;
    serviceArea?: string;
    languages?: string[];
    website?: string;
  };
}) {
  try {
    await getOrCreateSqlUser({
      uid: params.ownerUid,
      email: params.ownerEmail,
      name: params.ownerName,
      role: 'owner',
    });

    const orgResult = await db
      .insert(organisations)
      .values({
        name: params.organisationName || `${params.restaurant.name} Hospitality Group`,
        ownerUid: params.ownerUid,
        ownerEmail: params.ownerEmail,
        plan: 'growth_pro',
      })
      .onConflictDoUpdate({
        target: organisations.ownerUid,
        set: {
          ownerEmail: params.ownerEmail,
        },
      })
      .returning();

    const org = orgResult[0];

    const existingRests = await db
      .select()
      .from(restaurants)
      .where(
        and(
          eq(restaurants.organisationId, org.id),
          eq(restaurants.ownerUid, params.ownerUid),
          eq(restaurants.name, params.restaurant.name)
        )
      )
      .limit(1);

    if (existingRests[0]) {
      const updated = await db
        .update(restaurants)
        .set({
          cuisineCategories: params.restaurant.cuisineCategories || existingRests[0].cuisineCategories,
          services: params.restaurant.services || existingRests[0].services,
          brandDescription: params.restaurant.brandDescription ?? existingRests[0].brandDescription,
          brandVoice: params.restaurant.brandVoice ?? existingRests[0].brandVoice,
          targetCustomers: params.restaurant.targetCustomers ?? existingRests[0].targetCustomers,
          serviceArea: params.restaurant.serviceArea ?? existingRests[0].serviceArea,
          languages: params.restaurant.languages || existingRests[0].languages,
          website: params.restaurant.website ?? existingRests[0].website,
          updatedAt: new Date(),
        })
        .where(eq(restaurants.id, existingRests[0].id))
        .returning();
      return { organisation: org, restaurant: updated[0] };
    }

    const inserted = await db
      .insert(restaurants)
      .values({
        organisationId: org.id,
        ownerUid: params.ownerUid,
        name: params.restaurant.name,
        cuisineCategories: params.restaurant.cuisineCategories || [],
        services: params.restaurant.services || [],
        brandDescription: params.restaurant.brandDescription || '',
        brandVoice: params.restaurant.brandVoice || 'Warm, authentic South Indian hospitality',
        targetCustomers: params.restaurant.targetCustomers || 'Families & local food enthusiasts',
        serviceArea: params.restaurant.serviceArea || '',
        languages: params.restaurant.languages || ['English', 'Tamil'],
        website: params.restaurant.website || '',
      })
      .returning();

    return { organisation: org, restaurant: inserted[0] };
  } catch (error) {
    console.error('SQL organisation/restaurant sync failed:', error);
    throw new Error('Database operation failed. Please try again later.', { cause: error });
  }
}

export async function saveIntelligenceReportToSql(params: {
  ownerUid: string;
  ownerEmail: string;
  restaurantName: string;
  report: {
    language: string;
    providerName: string;
    modelName: string;
    reportingPeriod: string;
    dataHealthStatus: string;
    dataHealthScore: number;
    confidence: string;
    hallucinationGuardPassed: boolean;
    hallucinationGuardNotes: string[];
    agentOutputs: unknown[];
    problems: unknown[];
    opportunities: unknown[];
    structuredReport: Record<string, unknown>;
    markdownReport: string;
  };
}) {
  try {
    const { restaurant } = await ensureSqlOrganisationAndRestaurant({
      ownerUid: params.ownerUid,
      ownerEmail: params.ownerEmail,
      restaurant: { name: params.restaurantName },
    });

    const inserted = await db
      .insert(intelligenceReports)
      .values({
        restaurantId: restaurant.id,
        ownerUid: params.ownerUid,
        language: params.report.language,
        providerName: params.report.providerName,
        modelName: params.report.modelName,
        reportingPeriod: params.report.reportingPeriod,
        dataHealthStatus: params.report.dataHealthStatus,
        dataHealthScore: params.report.dataHealthScore,
        confidence: params.report.confidence,
        hallucinationGuardPassed: params.report.hallucinationGuardPassed,
        hallucinationGuardNotes: params.report.hallucinationGuardNotes,
        agentOutputs: params.report.agentOutputs,
        problems: params.report.problems,
        opportunities: params.report.opportunities,
        structuredReport: params.report.structuredReport,
        markdownReport: params.report.markdownReport,
      })
      .returning();

    return inserted[0];
  } catch (error) {
    console.error('SQL intelligence report persist failed:', error);
    throw new Error('Database operation failed. Please try again later.', { cause: error });
  }
}

export async function getSqlWorkspaceSummary(ownerUid: string) {
  try {
    const [orgRows, restRows, planRows, goalRows, salesRows, expenseRows, reportRows] =
      await Promise.all([
        db.select().from(organisations).where(eq(organisations.ownerUid, ownerUid)).limit(1),
        db
          .select()
          .from(restaurants)
          .where(eq(restaurants.ownerUid, ownerUid))
          .orderBy(desc(restaurants.updatedAt)),
        db.select().from(launchPlans).where(eq(launchPlans.ownerUid, ownerUid)),
        db.select().from(growthGoals).where(eq(growthGoals.ownerUid, ownerUid)),
        db
          .select()
          .from(posSalesSummaries)
          .where(eq(posSalesSummaries.ownerUid, ownerUid))
          .orderBy(desc(posSalesSummaries.periodDate))
          .limit(30),
        db
          .select()
          .from(posOperatingExpenses)
          .where(eq(posOperatingExpenses.ownerUid, ownerUid))
          .orderBy(desc(posOperatingExpenses.expenseDate))
          .limit(50),
        db
          .select()
          .from(intelligenceReports)
          .where(eq(intelligenceReports.ownerUid, ownerUid))
          .orderBy(desc(intelligenceReports.generatedAt))
          .limit(10),
      ]);

    return {
      organisation: orgRows[0] || null,
      restaurants: restRows,
      launchPlans: planRows,
      growthGoals: goalRows,
      posSalesSummaries: salesRows,
      posOperatingExpenses: expenseRows,
      intelligenceReports: reportRows,
    };
  } catch (error) {
    console.error('SQL workspace summary query failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}
