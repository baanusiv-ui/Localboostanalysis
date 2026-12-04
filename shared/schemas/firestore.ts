import { z } from 'zod';

export const paiseSchema = z.number().int();

export const baseRecordSchema = z.object({
  id: z.string().min(1),
  orgId: z.string().min(1),
  outletId: z.string().min(1),
  sourceSystem: z.string().min(1),
  sourceRecordId: z.string().min(1),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
  schemaVersion: z.number().int().min(1).default(1),
});

export const organizationSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  ownerUid: z.string().min(1),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
  schemaVersion: z.number().int().min(1).default(1),
});

export const outletSchema = z.object({
  id: z.string().min(1),
  orgId: z.string().min(1),
  name: z.string().min(1),
  location: z.string().min(1),
  timezone: z.string().default('Asia/Kolkata'),
  currency: z.literal('INR'),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
  schemaVersion: z.number().int().min(1).default(1),
});

export const businessSettingsSchema = baseRecordSchema.extend({
  openingDate: z.string(),
  operatingHours: z.string(),
  primaryLanguages: z.array(z.enum(['ta', 'en'])),
  marketingLanguages: z.array(z.enum(['ta', 'en', 'hi'])),
});

export const integrationConnectionSchema = baseRecordSchema.extend({
  provider: z.enum(['firebase', 'pos', 'website', 'sop', 'meta', 'whatsapp', 'gbp', 'ga4', 'airouter', 'make_eu2']),
  status: z.enum(['connected', 'not_configured', 'degraded', 'error']),
  lastVerifiedAt: z.string().datetime().nullable(),
});

export const integrationSyncLogSchema = baseRecordSchema.extend({
  provider: z.string().min(1),
  status: z.enum(['success', 'partial', 'failed']),
  recordsProcessed: z.number().int().min(0),
  errorMessage: z.string().nullable(),
});

export const salesSummarySchema = baseRecordSchema.extend({
  periodDate: z.string(),
  grossSalesPaise: paiseSchema,
  discountsPaise: paiseSchema,
  refundsPaise: paiseSchema,
  netSalesPaise: paiseSchema,
  transactionCount: z.number().int().min(0),
});

export const productPerformanceSchema = baseRecordSchema.extend({
  periodDate: z.string(),
  productId: z.string().min(1),
  productName: z.string().min(1),
  unitsSold: z.number().int().min(0),
  revenuePaise: paiseSchema,
  cogsPaise: paiseSchema,
});

export const financialSummarySchema = baseRecordSchema.extend({
  periodDate: z.string(),
  netSalesPaise: paiseSchema,
  cogsPaise: paiseSchema,
  operatingExpensesPaise: paiseSchema,
  fixedCostsPaise: paiseSchema,
  variableCostsPaise: paiseSchema,
  expensesComplete: z.boolean(),
});

export const operatingExpenseSchema = baseRecordSchema.extend({
  expenseDate: z.string(),
  category: z.string().min(1),
  amountPaise: paiseSchema,
  isFixed: z.boolean(),
});

export const inventorySnapshotSchema = baseRecordSchema.extend({
  snapshotDate: z.string(),
  ingredientId: z.string().min(1),
  closingStockUnits: z.number().min(0),
  avgDailyUsageUnits: z.number().min(0),
  wastageUnits: z.number().min(0),
  stockValuePaise: paiseSchema,
});

export const masterIngredientSchema = baseRecordSchema.extend({
  canonicalName: z.string().min(1),
  unit: z.string().min(1),
  latestUnitCostPaise: paiseSchema,
  reorderLevelUnits: z.number().min(0),
});

export const recipeSopReferenceSchema = baseRecordSchema.extend({
  recipeId: z.string().min(1),
  name: z.string().min(1),
  portionCostPaise: paiseSchema,
  sopVersion: z.string().min(1),
});

export const customerAnalyticsSchema = baseRecordSchema.extend({
  periodDate: z.string(),
  totalCustomers: z.number().int().min(0),
  returningCustomers: z.number().int().min(0),
  repeatPurchases: z.number().int().min(0),
});

export const marketingPerformanceSchema = baseRecordSchema.extend({
  periodDate: z.string(),
  channel: z.string().min(1),
  spendPaise: paiseSchema,
  impressions: z.number().int().min(0),
  clicks: z.number().int().min(0),
  conversions: z.number().int().min(0),
});

export const websiteAnalyticsSchema = baseRecordSchema.extend({
  periodDate: z.string(),
  sessions: z.number().int().min(0),
  pageviews: z.number().int().min(0),
  conversions: z.number().int().min(0),
});

export const digitalGrowthMetricSchema = baseRecordSchema.extend({
  periodDate: z.string(),
  disciplineCode: z.string().min(1),
  score: z.number().min(0).max(100),
});

export const kpiSnapshotSchema = baseRecordSchema.extend({
  periodDate: z.string(),
  grossSalesPaise: paiseSchema,
  netSalesPaise: paiseSchema,
  grossProfitPaise: paiseSchema,
  netOperatingProfitPaise: paiseSchema,
  transactionCount: z.number().int().min(0),
});

export const alertRecommendationSchema = baseRecordSchema.extend({
  severity: z.enum(['info', 'warning', 'critical']),
  title: z.string().min(1),
  acknowledged: z.boolean().default(false),
});

export const auditLogSchema = z.object({
  id: z.string().min(1),
  orgId: z.string().min(1),
  event: z.string().min(1),
  actorUid: z.string().min(1),
  createdAt: z.string().datetime(),
});
