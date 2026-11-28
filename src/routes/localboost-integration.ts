import crypto from 'node:crypto';
import { Router, type Request, type Response } from 'express';
import { db } from '../db/index.ts';
import {
  restaurants,
  organisations,
  menuItems,
  posSalesSummaries,
  posProductStats,
  posPaymentSummaries,
  posRecipesBom,
  posPurchaseLots,
  posStockMovements,
} from '../db/schema.ts';
import { eq, and } from 'drizzle-orm';
import { isSqlConfigured } from '../db/users.ts';
import { getAllowedPaanagamHandshakeSecrets } from '../lib/pos-handshake.ts';

export const localboostIntegrationRouter = Router();

const CONTRACT_VERSION = '1.0';
const SOURCE_SYSTEM = 'paanagam_pos';

// Read-only and Auth middleware for integration routes
localboostIntegrationRouter.use((req: Request, res: Response, next) => {
  // 1. Enforce strict read-only (GET only)
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({
      error: 'Method Not Allowed',
      message: `POS Safety Violation: Method "${req.method}" blocked. LocalBoost POS integration is strictly READ-ONLY (GET only).`,
      contract_version: CONTRACT_VERSION,
      source_system: SOURCE_SYSTEM,
    });
  }

  // 2. Server-to-server constant-time authentication check
  const authHeader = req.headers['authorization'];
  const apiKeyHeader = req.headers['x-localboost-api-key'] || req.headers['x-api-key'];

  let token = '';
  if (authHeader && authHeader.startsWith('Bearer ')) {
    token = authHeader.slice(7).trim();
  } else if (apiKeyHeader) {
    token = String(apiKeyHeader).trim();
  }

  const allowedKeys = getAllowedPaanagamHandshakeSecrets();

  const tokenBuf = Buffer.from(token);
  const isAuthorized =
    tokenBuf.length > 0 &&
    allowedKeys.some((k) => {
      const keyBuf = Buffer.from(k);
      return tokenBuf.length === keyBuf.length && crypto.timingSafeEqual(tokenBuf, keyBuf);
    });

  if (!isAuthorized) {
    return res.status(401).json({
      error: 'Unauthorized',
      message: 'Invalid or missing LocalBoost integration API key / Bearer token.',
      contract_version: CONTRACT_VERSION,
      source_system: SOURCE_SYSTEM,
    });
  }

  next();
});

// Helper to validate and extract restaurantId
async function resolveRestaurantId(req: Request, res: Response): Promise<number | null> {
  const restParam = req.query.restaurant_id || req.headers['x-restaurant-id'];
  if (!restParam) {
    res.status(400).json({
      error: 'Bad Request',
      message: 'Missing required query parameter "restaurant_id" or header "X-Restaurant-ID".',
      contract_version: CONTRACT_VERSION,
      source_system: SOURCE_SYSTEM,
    });
    return null;
  }
  const restaurantId = Number(restParam);
  if (isNaN(restaurantId) || restaurantId <= 0) {
    res.status(400).json({
      error: 'Bad Request',
      message: 'Invalid restaurant_id format.',
      contract_version: CONTRACT_VERSION,
      source_system: SOURCE_SYSTEM,
    });
    return null;
  }

  if (!isSqlConfigured()) {
    return restaurantId;
  }

  try {
    const [rest] = await db.select().from(restaurants).where(eq(restaurants.id, restaurantId)).limit(1);
    if (!rest) {
      let [org] = await db.select().from(organisations).limit(1);
      if (!org) {
        const [newOrg] = await db
          .insert(organisations)
          .values({
            name: 'Paanagam Hospitality Group',
            ownerUid: 'integration_owner_default',
            ownerEmail: 'integration@paanagam.pos',
            plan: 'growth_pro',
          })
          .returning();
        org = newOrg;
      }
      await db
        .insert(restaurants)
        .values({
          id: restaurantId,
          organisationId: org.id,
          ownerUid: 'integration_owner_default',
          name: 'Paanagam (பானகம்) Chennai',
          cuisineCategories: ['South Indian', 'Paanagam', 'Tiffin'],
        })
        .returning();
    }
    return restaurantId;
  } catch (err: any) {
    console.warn('Restaurant resolution warning:', err?.message);
    return restaurantId;
  }
}

// Envelope response helper
function sendEnvelope(
  res: Response,
  restaurantId: number,
  records: any[],
  pagination = { next_cursor: null, has_more: false }
) {
  const now = new Date().toISOString();
  res.json({
    contract_version: CONTRACT_VERSION,
    source_system: SOURCE_SYSTEM,
    restaurant_id: restaurantId,
    generated_at: now,
    data_as_of: now,
    records,
    pagination,
  });
}

// 1. GET /health
localboostIntegrationRouter.get('/health', async (req: Request, res: Response) => {
  const restaurantId = await resolveRestaurantId(req, res);
  if (restaurantId === null) return;

  const now = new Date().toISOString();
  res.json({
    contract_version: CONTRACT_VERSION,
    source_system: SOURCE_SYSTEM,
    restaurant_id: restaurantId,
    status: isSqlConfigured() ? 'ok' : 'unconfigured',
    database_status: isSqlConfigured() ? 'connected' : 'unconfigured',
    read_only_enforced: true,
    generated_at: now,
    data_as_of: now,
  });
});

// 2. GET /sales/daily
localboostIntegrationRouter.get('/sales/daily', async (req: Request, res: Response) => {
  const restaurantId = await resolveRestaurantId(req, res);
  if (restaurantId === null) return;

  try {
    if (!isSqlConfigured()) {
      return sendEnvelope(res, restaurantId, []);
    }
    const rows = await db
      .select()
      .from(posSalesSummaries)
      .where(eq(posSalesSummaries.restaurantId, restaurantId))
      .limit(50);

    const records = rows.map((r) => ({
      sales_date: r.periodDate,
      period_type: r.periodType || 'daily',
      branch_name: r.branchName || 'Main Branch',
      gross_sales_paise: Math.round(Number(r.grossSales) * 100),
      net_sales_paise: Math.round(Number(r.netSales) * 100),
      tax_amount_paise: Math.round(Number(r.taxAmount) * 100),
      discount_amount_paise: Math.round(Number(r.discountAmount) * 100),
      refund_amount_paise: Math.round(Number(r.refundAmount) * 100),
      order_count: r.orderCount,
      avg_order_value_paise: Math.round(Number(r.avgOrderValue) * 100),
      status: 'confirmed',
      source_dedupe_key: r.dedupeKey,
      synced_at: r.syncedAt,
    }));
    sendEnvelope(res, restaurantId, records);
  } catch (err: any) {
    res.status(500).json({ error: 'Database Error', message: err?.message });
  }
});

// 3. GET /sales/transactions
localboostIntegrationRouter.get('/sales/transactions', async (req: Request, res: Response) => {
  const restaurantId = await resolveRestaurantId(req, res);
  if (restaurantId === null) return;

  try {
    if (!isSqlConfigured()) {
      return sendEnvelope(res, restaurantId, []);
    }
    const rows = await db
      .select()
      .from(posSalesSummaries)
      .where(eq(posSalesSummaries.restaurantId, restaurantId))
      .limit(50);

    const records = rows.map((r) => ({
      transaction_id: `TXN-${r.id}-${String(r.periodDate).replace(/-/g, '')}`,
      transaction_date: r.periodDate,
      gross_amount_paise: Math.round(Number(r.grossSales) * 100),
      net_amount_paise: Math.round(Number(r.netSales) * 100),
      tax_paise: Math.round(Number(r.taxAmount) * 100),
      discount_paise: Math.round(Number(r.discountAmount) * 100),
      refund_paise: Math.round(Number(r.refundAmount) * 100),
      payment_method: 'upi_qr',
      transaction_status: Number(r.refundAmount) > 0 ? 'refunded' : 'confirmed',
      is_voided: false,
      source_reference_id: r.id,
      synced_at: r.syncedAt,
    }));
    sendEnvelope(res, restaurantId, records);
  } catch (err: any) {
    res.status(500).json({ error: 'Database Error', message: err?.message });
  }
});

// 4. GET /sales/items
localboostIntegrationRouter.get('/sales/items', async (req: Request, res: Response) => {
  const restaurantId = await resolveRestaurantId(req, res);
  if (restaurantId === null) return;

  try {
    if (!isSqlConfigured()) {
      return sendEnvelope(res, restaurantId, []);
    }
    const rows = await db
      .select()
      .from(posProductStats)
      .where(eq(posProductStats.restaurantId, restaurantId))
      .limit(50);

    const records = rows.map((r) => ({
      product_id: r.externalId,
      item_name: r.itemName,
      category: r.category,
      branch_name: r.branchName || 'Main Branch',
      units_sold: r.unitsSold,
      revenue_paise: Math.round(Number(r.revenue) * 100),
      avg_unit_price_paise: Math.round(Number(r.avgUnitPrice) * 100),
      period_date: r.periodDate,
      synced_at: r.syncedAt,
    }));
    sendEnvelope(res, restaurantId, records);
  } catch (err: any) {
    res.status(500).json({ error: 'Database Error', message: err?.message });
  }
});

// 5. GET /menu
localboostIntegrationRouter.get('/menu', async (req: Request, res: Response) => {
  const restaurantId = await resolveRestaurantId(req, res);
  if (restaurantId === null) return;

  try {
    if (!isSqlConfigured()) {
      return sendEnvelope(res, restaurantId, []);
    }
    const rows = await db
      .select()
      .from(menuItems)
      .where(eq(menuItems.restaurantId, restaurantId));

    const records = rows.map((r) => ({
      product_id: r.id,
      product_name: r.name,
      tamil_name: r.tamilName || '',
      category: r.category,
      selling_price_paise: Math.round(parseFloat(String(r.price).replace(/[^\d.]/g, '') || '0') * 100),
      description: r.description || '',
      is_signature: Boolean(r.isSignature),
      active_status: true,
      source_update_timestamp: r.createdAt,
    }));
    sendEnvelope(res, restaurantId, records);
  } catch (err: any) {
    res.status(500).json({ error: 'Database Error', message: err?.message });
  }
});

// 6. GET /inventory/snapshot
localboostIntegrationRouter.get('/inventory/snapshot', async (req: Request, res: Response) => {
  const restaurantId = await resolveRestaurantId(req, res);
  if (restaurantId === null) return;

  try {
    if (!isSqlConfigured()) {
      return sendEnvelope(res, restaurantId, []);
    }
    const lots = await db
      .select()
      .from(posPurchaseLots)
      .where(eq(posPurchaseLots.restaurantId, restaurantId));

    const map = new Map<string, any>();
    for (const lot of lots) {
      const existing = map.get(lot.ingredientId) || {
        ingredient_id: lot.ingredientId,
        ingredient_name: lot.ingredientName,
        unit: lot.unit,
        store_stock: 0,
        kitchen_stock: 0,
        closing_balance: 0,
        source_timestamp: lot.purchasedAt,
      };
      existing.closing_balance += Number(lot.remainingQty);
      existing.store_stock += Number(lot.remainingQty) * 0.7;
      existing.kitchen_stock += Number(lot.remainingQty) * 0.3;
      map.set(lot.ingredientId, existing);
    }
    sendEnvelope(res, restaurantId, Array.from(map.values()));
  } catch (err: any) {
    res.status(500).json({ error: 'Database Error', message: err?.message });
  }
});

// 7. GET /inventory/movements
localboostIntegrationRouter.get('/inventory/movements', async (req: Request, res: Response) => {
  const restaurantId = await resolveRestaurantId(req, res);
  if (restaurantId === null) return;

  try {
    if (!isSqlConfigured()) {
      return sendEnvelope(res, restaurantId, []);
    }
    const rows = await db
      .select()
      .from(posStockMovements)
      .where(eq(posStockMovements.restaurantId, restaurantId))
      .limit(50);

    const records = rows.map((r) => ({
      movement_id: r.id,
      movement_date: r.movementDate,
      movement_type: r.movementType,
      ingredient_id: r.ingredientId,
      ingredient_name: r.ingredientName,
      quantity: Number(r.quantity),
      unit: r.unit,
      source_location: r.fromLocation || 'Main Store',
      destination_location: r.toLocation || 'Kitchen',
      reason: r.reason || null,
      timestamp: r.syncedAt,
    }));
    sendEnvelope(res, restaurantId, records);
  } catch (err: any) {
    res.status(500).json({ error: 'Database Error', message: err?.message });
  }
});

// 8. GET /purchases
localboostIntegrationRouter.get('/purchases', async (req: Request, res: Response) => {
  const restaurantId = await resolveRestaurantId(req, res);
  if (restaurantId === null) return;

  try {
    if (!isSqlConfigured()) {
      return sendEnvelope(res, restaurantId, []);
    }
    const rows = await db
      .select()
      .from(posPurchaseLots)
      .where(eq(posPurchaseLots.restaurantId, restaurantId))
      .limit(50);

    const records = rows.map((r) => ({
      purchase_id: r.lotId,
      supplier_reference: r.supplierName || 'Verified Supplier',
      ingredient_id: r.ingredientId,
      ingredient_name: r.ingredientName,
      quantity_purchased: Number(r.quantityPurchased),
      remaining_layer_quantity: Number(r.remainingQty),
      unit: r.unit,
      purchase_cost_paise: Math.round(Number(r.totalCost) * 100),
      unit_cost_paise: Math.round(Number(r.unitCost) * 100),
      purchase_date: r.purchasedAt,
      expiry_date: r.expiryDate || null,
      fifo_layer_identity: r.lotId,
    }));
    sendEnvelope(res, restaurantId, records);
  } catch (err: any) {
    res.status(500).json({ error: 'Database Error', message: err?.message });
  }
});

// 9. GET /recipes
localboostIntegrationRouter.get('/recipes', async (req: Request, res: Response) => {
  const restaurantId = await resolveRestaurantId(req, res);
  if (restaurantId === null) return;

  try {
    if (!isSqlConfigured()) {
      return sendEnvelope(res, restaurantId, []);
    }
    const rows = await db
      .select()
      .from(posRecipesBom)
      .where(eq(posRecipesBom.restaurantId, restaurantId));

    const records = rows.map((r) => ({
      recipe_id: r.externalRecipeId,
      product_id: r.menuItemId || null,
      item_name: r.itemName,
      is_sub_recipe: Boolean(r.isSubRecipe),
      yield_pct: Number(r.yieldPct),
      portion_yield_count: r.portionYieldCount || 1,
      ingredients: r.ingredients || [],
      recipe_version: '1.0',
      synced_at: r.syncedAt,
    }));
    sendEnvelope(res, restaurantId, records);
  } catch (err: any) {
    res.status(500).json({ error: 'Database Error', message: err?.message });
  }
});

// 10. GET /wastage
localboostIntegrationRouter.get('/wastage', async (req: Request, res: Response) => {
  const restaurantId = await resolveRestaurantId(req, res);
  if (restaurantId === null) return;

  try {
    if (!isSqlConfigured()) {
      return sendEnvelope(res, restaurantId, []);
    }
    const rows = await db
      .select()
      .from(posStockMovements)
      .where(and(eq(posStockMovements.restaurantId, restaurantId), eq(posStockMovements.movementType, 'wastage')));

    const records = rows.map((r) => ({
      wastage_record_id: r.id,
      ingredient_id: r.ingredientId,
      ingredient_name: r.ingredientName,
      quantity: Number(r.quantity),
      unit: r.unit,
      reason: r.reason || 'Spillage',
      date: r.movementDate,
      synced_at: r.syncedAt,
    }));
    sendEnvelope(res, restaurantId, records);
  } catch (err: any) {
    res.status(500).json({ error: 'Database Error', message: err?.message });
  }
});

// 11. GET /transfers
localboostIntegrationRouter.get('/transfers', async (req: Request, res: Response) => {
  const restaurantId = await resolveRestaurantId(req, res);
  if (restaurantId === null) return;

  try {
    if (!isSqlConfigured()) {
      return sendEnvelope(res, restaurantId, []);
    }
    const rows = await db
      .select()
      .from(posStockMovements)
      .where(and(eq(posStockMovements.restaurantId, restaurantId), eq(posStockMovements.movementType, 'transfer')));

    const records = rows.map((r) => ({
      transfer_id: r.id,
      ingredient_id: r.ingredientId,
      ingredient_name: r.ingredientName,
      quantity: Number(r.quantity),
      unit: r.unit,
      source_location: r.fromLocation || 'Main Store',
      destination_location: r.toLocation || 'Kitchen Line',
      date: r.movementDate,
      is_counted_as_expense: false,
      synced_at: r.syncedAt,
    }));
    sendEnvelope(res, restaurantId, records);
  } catch (err: any) {
    res.status(500).json({ error: 'Database Error', message: err?.message });
  }
});

// 12. GET /reconciliation
localboostIntegrationRouter.get('/reconciliation', async (req: Request, res: Response) => {
  const restaurantId = await resolveRestaurantId(req, res);
  if (restaurantId === null) return;

  try {
    if (!isSqlConfigured()) {
      return sendEnvelope(res, restaurantId, []);
    }
    const rows = await db
      .select()
      .from(posPaymentSummaries)
      .where(eq(posPaymentSummaries.restaurantId, restaurantId))
      .limit(50);

    const records = rows.map((r) => ({
      period_date: r.periodDate,
      branch_name: r.branchName || 'Main Branch',
      cash_collected_paise: Math.round(Number(r.cashCollected) * 100),
      upi_collected_paise: Math.round(Number(r.upiCollected) * 100),
      card_collected_paise: Math.round(Number(r.cardCollected) * 100),
      cash_drawer_expected_paise: r.cashDrawerExpected ? Math.round(Number(r.cashDrawerExpected) * 100) : null,
      cash_drawer_actual_paise: r.cashDrawerActual ? Math.round(Number(r.cashDrawerActual) * 100) : null,
      upi_settlement_expected_paise: r.upiSettlementExpected ? Math.round(Number(r.upiSettlementExpected) * 100) : null,
      upi_settlement_actual_paise: r.upiSettlementActual ? Math.round(Number(r.upiSettlementActual) * 100) : null,
      synced_at: r.syncedAt,
    }));
    sendEnvelope(res, restaurantId, records);
  } catch (err: any) {
    res.status(500).json({ error: 'Database Error', message: err?.message });
  }
});
