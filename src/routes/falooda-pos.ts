import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { Router, type Response } from 'express';
import {
  requireAuth,
  verifyRestaurantTenant,
  type AuthRequest,
} from '../middleware/auth.ts';
import { aiRateLimiter, handleAiRouteError } from '../middleware/ai-error.ts';
import {
  COMMON_TAMIL_SOP_STEPS,
  FALOODA_HYGIENE_CHECKLIST_ITEMS,
  FALOODA_MASTER_SOP_CODE,
  FALOODA_PRODUCTS_SEED,
  FALOODA_REFERENCE_POSTER_PATH,
  PAANAGAM_BRAND_LOGO_PATH,
  type FaloodaStaffRole,
} from '../services/falooda-catalog.ts';
import {
  FALOODA_ROLE_PERMISSIONS,
  faloodaPosRepo,
  type FaloodaCostingBreakdown,
} from '../services/falooda-repository.ts';
import {
  generateFaloodaBusinessAnalysisWithGemini,
  inspectPreparedFaloodaImageWithGemini,
} from '../services/falooda-ai.ts';
import { recordBillAndRunWorkflows } from '../services/pbos-internal-workflows.ts';

const execFileAsync = promisify(execFile);
const VALID_FALOODA_SKU_SET = new Set(FALOODA_PRODUCTS_SEED.map((p) => p.sku));
const FALOODA_ASSETS_DIR = path.resolve(process.cwd(), 'public', 'assets', 'falooda');
const MAX_UPLOAD_BYTES = 5 * 1024 * 1024; // 5 MB

export const faloodaPosRouter = Router();

/**
 * Resolve effective Falooda Staff Role from verified workspace member role + optional terminal header.
 * - Workspace owner -> allowed to switch into admin / manager / cashier / kitchen_staff terminal modes.
 * - Workspace manager -> capped at manager / cashier / kitchen_staff (never admin).
 * - Workspace operator -> capped at cashier / kitchen_staff (never admin or manager).
 */
export function resolveEffectiveFaloodaRole(
  workspaceMemberRole: 'owner' | 'manager' | 'operator' | 'viewer' | undefined,
  requestedHeader: unknown
): FaloodaStaffRole {
  const reqRole = String(requestedHeader || '').trim().toLowerCase() as FaloodaStaffRole;
  const allowedByWorkspace: Record<'owner' | 'manager' | 'operator' | 'viewer', FaloodaStaffRole[]> = {
    owner: ['admin', 'manager', 'cashier', 'kitchen_staff'],
    manager: ['manager', 'cashier', 'kitchen_staff'],
    operator: ['cashier', 'kitchen_staff'],
    viewer: ['kitchen_staff'],
  };
  const baseMember = workspaceMemberRole || 'operator';
  const allowed = allowedByWorkspace[baseMember] || ['kitchen_staff'];
  if (allowed.includes(reqRole)) {
    return reqRole;
  }
  return allowed[0];
}

function getActorName(req: AuthRequest): string {
  return String(req.user?.name || req.user?.email || req.user?.uid || 'Staff');
}

function assertPermission(
  role: FaloodaStaffRole,
  permission: keyof (typeof FALOODA_ROLE_PERMISSIONS)['admin'],
  res: Response
): boolean {
  if (!FALOODA_ROLE_PERMISSIONS[role][permission]) {
    res.status(403).json({
      error: `Access denied for role "${role}". Missing required permission: ${permission}.`,
      code: 'FALOODA_RBAC_DENIED',
      role,
    });
    return false;
  }
  return true;
}

async function resolveTenantAndRole(req: AuthRequest, res: Response) {
  const restaurantId = Number(req.params.restaurantId);
  if (!Number.isFinite(restaurantId) || restaurantId <= 0) {
    res.status(400).json({ error: 'Invalid restaurantId.' });
    return null;
  }
  const restaurant = await verifyRestaurantTenant(
    restaurantId,
    req.organisationId!,
    req.idToken!
  );
  if (!restaurant) {
    res.status(404).json({ error: 'Restaurant not found in your organisation.' });
    return null;
  }
  const normalizedLegacyRole: 'owner' | 'manager' | 'operator' | 'viewer' | undefined =
    req.memberRole === 'owner' || req.memberRole === 'administrator'
      ? 'owner'
      : req.memberRole === 'manager'
        ? 'manager'
        : req.memberRole === 'viewer'
          ? 'viewer'
          : req.memberRole
            ? 'operator'
            : undefined;
  const staffRole = resolveEffectiveFaloodaRole(
    normalizedLegacyRole,
    req.header('x-falooda-role') || req.query.staffRole
  );
  return { restaurantId, restaurant, staffRole };
}

/** Redact costing/financial fields for Cashier & Kitchen Staff roles (enforced server-side!) */
export function buildRoleScopedBootstrapPayload(
  restaurantId: number,
  outletId: string,
  staffRole: FaloodaStaffRole,
  serviceMode: 'dine_in' | 'takeaway' = 'dine_in',
  repo = faloodaPosRepo
) {
  const store = repo.getStore(restaurantId);
  const perms = FALOODA_ROLE_PERMISSIONS[staffRole];
  const activeOutletId =
    store.outlets.some((o) => o.id === outletId) ? outletId : store.outlets[0]?.id || 'main';

  const fullCostings: FaloodaCostingBreakdown[] = store.products.map((p) =>
    repo.computeProductCostingAndAvailability(store, p, activeOutletId, serviceMode)
  );

  const safeCostings = perms.canViewCostingAndProfit
    ? fullCostings
    : fullCostings.map((c) => ({
        sku: c.sku,
        name: c.name,
        tamilName: c.tamilName,
        approvalStatus: c.approvalStatus,
        sellingPriceGross: c.sellingPriceGross,
        netSellingPriceExclTax: null,
        ingredientCostPerServing: null,
        toppingCostPerServing: null,
        packagingCostPerServing: null,
        allocatedOverheadPerServing: null,
        totalRecipeCost: null,
        grossProfit: null,
        foodCostPct: null,
        contributionMarginPct: null,
        suggestedSellingPrice: null,
        targetFoodCostPct: null,
        missingRateIngredients: [],
        maxServingsAvailable: c.maxServingsAvailable,
        blockingIngredients: c.blockingIngredients,
        inStock: c.inStock,
      }));

  // Ingredients: strip purchase rates for roles without financial access
  const ingredients = store.ingredients.map((ing) => ({
    ...ing,
    purchaseRatePerBaseUnit: perms.canViewCostingAndProfit ? ing.purchaseRatePerBaseUnit : null,
    availableQty: repo.getAvailableQty(store, activeOutletId, ing.code),
  }));

  // Orders: Cashier & Kitchen Staff only see active KOT order status/items (NO revenue/profit/cost totals)
  const scopedOrders = store.orders
    .filter((o) => o.outletId === activeOutletId)
    .slice(0, 120)
    .map((o) => {
      if (perms.canViewRevenueAndReports) return o;
      return {
        ...o,
        totalRecipeCost: null,
        grossProfit: null,
        items: o.items.map((it) => ({
          ...it,
          estimatedRecipeCost: null,
        })),
      };
    });

  // Stock lots & batches: strip unit costs for kitchen_staff; hide stock lots from cashier
  const stockLots = perms.canManageProductionAndInventory
    ? store.stockLots
        .filter((l) => l.outletId === activeOutletId && l.remainingQty > 0.0001)
        .map((l) =>
          perms.canViewCostingAndProfit ? l : { ...l, unitCostPerBaseUnit: null }
        )
    : [];

  const productionBatches = perms.canManageProductionAndInventory
    ? store.productionBatches
        .filter((b) => b.outletId === activeOutletId)
        .slice(0, 60)
        .map((b) =>
          perms.canViewCostingAndProfit
            ? b
            : {
                ...b,
                totalBatchCost: null,
                unitCostPerBaseUnit: null,
                rawInputs: b.rawInputs.map((r) => ({ ...r, fifoCost: null })),
              }
        )
    : [];

  const inventoryLedger = perms.canManageProductionAndInventory
    ? store.inventoryLedger
        .filter((e) => e.outletId === activeOutletId)
        .slice(0, 100)
        .map((e) =>
          perms.canViewCostingAndProfit ? e : { ...e, unitCost: null, totalCost: null }
        )
    : [];

  const report = perms.canViewRevenueAndReports
    ? repo.buildPerformanceReport(restaurantId, activeOutletId)
    : null;

  return {
    staffRole,
    permissions: perms,
    masterSopCode: FALOODA_MASTER_SOP_CODE,
    referencePosterPath: FALOODA_REFERENCE_POSTER_PATH,
    brandLogoPath: PAANAGAM_BRAND_LOGO_PATH,
    commonTamilSopSteps: COMMON_TAMIL_SOP_STEPS,
    hygieneChecklistItems: FALOODA_HYGIENE_CHECKLIST_ITEMS,
    activeOutletId,
    outlets: store.outlets,
    config: perms.canViewCostingAndProfit
      ? store.config
      : {
          defaultGstPct: store.config.defaultGstPct,
          sameDayExpiryHours: store.config.sameDayExpiryHours,
        },
    products: store.products,
    recipeHistory: perms.canViewRecipesAndSop ? store.recipeHistory.slice(0, 80) : [],
    addons: store.addons,
    ingredients: perms.canManageProductionAndInventory || perms.canViewRecipesAndSop ? ingredients : [],
    costings: safeCostings,
    stockLots,
    productionBatches,
    inventoryLedger,
    substitutions: perms.canManageProductionAndInventory
      ? store.substitutions.filter((s) => s.outletId === activeOutletId)
      : [],
    sopSignoffs: perms.canViewRecipesAndSop
      ? store.sopSignoffs.filter((s) => s.outletId === activeOutletId).slice(0, 60)
      : [],
    hygieneLogs:
      perms.canSubmitHygieneAndQaPhoto || perms.canVerifySopAndQa
        ? store.hygieneLogs.filter((h) => h.outletId === activeOutletId).slice(0, 40)
        : [],
    visualInspections:
      perms.canSubmitHygieneAndQaPhoto || perms.canVerifySopAndQa
        ? store.visualInspections.filter((v) => v.outletId === activeOutletId).slice(0, 40)
        : [],
    orders: scopedOrders,
    report,
  };
}

// 1. Bootstrap (RBAC-filtered)
faloodaPosRouter.get(
  '/restaurants/:restaurantId/falooda/bootstrap',
  requireAuth,
  async (req: AuthRequest, res) => {
    try {
      const ctx = await resolveTenantAndRole(req, res);
      if (!ctx) return;
      const outletId = String(req.query.outletId || 'main');
      const serviceMode = req.query.serviceMode === 'takeaway' ? 'takeaway' : 'dine_in';
      const payload = buildRoleScopedBootstrapPayload(
        ctx.restaurantId,
        outletId,
        ctx.staffRole,
        serviceMode
      );
      res.json(payload);
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Failed to load Falooda POS state.' });
    }
  }
);

// 2. Add Outlet (Admin)
faloodaPosRouter.post(
  '/restaurants/:restaurantId/falooda/outlets',
  requireAuth,
  async (req: AuthRequest, res) => {
    try {
      const ctx = await resolveTenantAndRole(req, res);
      if (!ctx) return;
      if (!assertPermission(ctx.staffRole, 'canApproveCatalog', res)) return;
      const { name, city, gstRatePct } = req.body || {};
      if (!String(name || '').trim()) {
        return res.status(400).json({ error: 'Outlet name is required.' });
      }
      const outlet = faloodaPosRepo.addOutlet(ctx.restaurantId, {
        name: String(name),
        city: String(city || 'Namakkal'),
        gstRatePct: gstRatePct !== undefined ? Number(gstRatePct) : 5,
      });
      res.status(201).json(outlet);
    } catch (err: any) {
      res.status(400).json({ error: err?.message || 'Failed to add outlet.' });
    }
  }
);

// 3. Update Config (Admin)
faloodaPosRouter.patch(
  '/restaurants/:restaurantId/falooda/config',
  requireAuth,
  async (req: AuthRequest, res) => {
    try {
      const ctx = await resolveTenantAndRole(req, res);
      if (!ctx) return;
      if (!assertPermission(ctx.staffRole, 'canEditPricingAndRates', res)) return;
      const updated = faloodaPosRepo.updateConfig(ctx.restaurantId, req.body || {});
      res.json(updated);
    } catch (err: any) {
      res.status(400).json({ error: err?.message || 'Failed to update Falooda config.' });
    }
  }
);

// 4. Approve Draft Products / Recipes / Prices (Admin only)
faloodaPosRouter.post(
  '/restaurants/:restaurantId/falooda/products/approve',
  requireAuth,
  async (req: AuthRequest, res) => {
    try {
      const ctx = await resolveTenantAndRole(req, res);
      if (!ctx) return;
      if (!assertPermission(ctx.staffRole, 'canApproveCatalog', res)) return;
      const { skus, approveAll } = req.body || {};
      const updated = faloodaPosRepo.approveProducts(ctx.restaurantId, {
        skus: Array.isArray(skus) ? skus.map(String) : undefined,
        approveAll: Boolean(approveAll),
        adminEmail: getActorName(req),
      });
      res.json({ approvedCount: updated.length, products: updated });
    } catch (err: any) {
      res.status(400).json({ error: err?.message || 'Failed to approve draft products.' });
    }
  }
);

// 5. Update Product Recipe or Price (Admin only — creates version snapshot)
faloodaPosRouter.patch(
  '/restaurants/:restaurantId/falooda/products/:sku',
  requireAuth,
  async (req: AuthRequest, res) => {
    try {
      const ctx = await resolveTenantAndRole(req, res);
      if (!ctx) return;
      if (!assertPermission(ctx.staffRole, 'canEditPricingAndRates', res)) return;
      const sku = String(req.params.sku || '').trim().toUpperCase();
      if (!VALID_FALOODA_SKU_SET.has(sku)) {
        return res.status(400).json({ error: 'Invalid Falooda SKU.' });
      }
      const updated = faloodaPosRepo.updateProductRecipeOrPrice(ctx.restaurantId, sku, {
        sellingPrice:
          req.body?.sellingPrice !== undefined ? Number(req.body.sellingPrice) : undefined,
        outletId: req.body?.outletId ? String(req.body.outletId) : undefined,
        outletSellingPrice:
          req.body?.outletSellingPrice === null
            ? null
            : req.body?.outletSellingPrice !== undefined
              ? Number(req.body.outletSellingPrice)
              : undefined,
        recipeLines: Array.isArray(req.body?.recipeLines) ? req.body.recipeLines : undefined,
        changedBy: getActorName(req),
        changeNote: req.body?.changeNote ? String(req.body.changeNote) : undefined,
      });
      res.json(updated);
    } catch (err: any) {
      res.status(400).json({ error: err?.message || 'Failed to update product.' });
    }
  }
);

// 6. Admin Image Replacement (strict SKU allowlist + path confinement + WebP conversion)
faloodaPosRouter.post(
  '/restaurants/:restaurantId/falooda/products/:sku/image',
  requireAuth,
  async (req: AuthRequest, res) => {
    try {
      const ctx = await resolveTenantAndRole(req, res);
      if (!ctx) return;
      if (!assertPermission(ctx.staffRole, 'canApproveCatalog', res)) return;

      const sku = String(req.params.sku || '').trim().toUpperCase();
      if (!VALID_FALOODA_SKU_SET.has(sku)) {
        return res.status(400).json({ error: 'Unknown Falooda SKU.' });
      }

      const dataUrl = String(req.body?.imageDataUrl || '');
      const match = dataUrl.match(/^data:(image\/(?:jpeg|jpg|png|webp));base64,([A-Za-z0-9+/=\s]+)$/);
      if (!match) {
        return res.status(400).json({ error: 'Upload must be a valid JPEG, PNG, or WebP image.' });
      }

      const rawBuf = Buffer.from(match[2].replace(/\s+/g, ''), 'base64');
      if (rawBuf.length === 0 || rawBuf.length > MAX_UPLOAD_BYTES) {
        return res.status(400).json({ error: 'Image size must be between 1 byte and 5 MB.' });
      }

      if (!fs.existsSync(FALOODA_ASSETS_DIR)) {
        fs.mkdirSync(FALOODA_ASSETS_DIR, { recursive: true });
      }
      const targetPath = path.resolve(FALOODA_ASSETS_DIR, `${sku}.webp`);
      if (!targetPath.startsWith(FALOODA_ASSETS_DIR + path.sep)) {
        return res.status(400).json({ error: 'Invalid target asset path.' });
      }

      const ext = match[1].includes('png') ? 'png' : match[1].includes('webp') ? 'webp' : 'jpg';
      const tmpInput = path.resolve(FALOODA_ASSETS_DIR, `_tmp_${sku}_${Date.now()}.${ext}`);
      const tmpOutput = path.resolve(FALOODA_ASSETS_DIR, `_tmp_${sku}_${Date.now()}.webp`);

      try {
        fs.writeFileSync(tmpInput, rawBuf);
        await execFileAsync('convert', [
          tmpInput,
          '-auto-orient',
          '-resize',
          '360x552',
          '-background',
          'white',
          '-gravity',
          'center',
          '-extent',
          '400x600',
          '-quality',
          '90',
          tmpOutput,
        ]);
        fs.renameSync(tmpOutput, targetPath);
      } finally {
        if (fs.existsSync(tmpInput)) fs.unlinkSync(tmpInput);
        if (fs.existsSync(tmpOutput)) fs.unlinkSync(tmpOutput);
      }

      const cacheBustedPath = `/assets/falooda/${sku}.webp?v=${Date.now()}`;
      const updated = faloodaPosRepo.updateProductRecipeOrPrice(ctx.restaurantId, sku, {
        imagePath: cacheBustedPath,
        changedBy: getActorName(req),
        changeNote: 'Admin replaced SKU product image',
      });

      res.json({ ok: true, sku, imagePath: updated.imagePath });
    } catch (err: any) {
      res.status(400).json({ error: err?.message || 'Failed to replace product image.' });
    }
  }
);

// 7. Update Supplier Purchase Rate (Admin only — never auto-invented)
faloodaPosRouter.patch(
  '/restaurants/:restaurantId/falooda/ingredients/:code/rate',
  requireAuth,
  async (req: AuthRequest, res) => {
    try {
      const ctx = await resolveTenantAndRole(req, res);
      if (!ctx) return;
      if (!assertPermission(ctx.staffRole, 'canEditPricingAndRates', res)) return;

      const code = String(req.params.code || '').trim();
      const { purchaseRatePerUnit, rateUnit, supplierName, minStockQty } = req.body || {};
      const updated = faloodaPosRepo.updateIngredientPurchaseRate(ctx.restaurantId, code, {
        purchaseRatePerUnit: Number(purchaseRatePerUnit),
        rateUnit: rateUnit || 'g',
        supplierName: supplierName !== undefined ? String(supplierName) : undefined,
        minStockQty: minStockQty !== undefined ? Number(minStockQty) : undefined,
      });
      res.json(updated);
    } catch (err: any) {
      res.status(400).json({ error: err?.message || 'Failed to update ingredient rate.' });
    }
  }
);

// 8. Receive Stock Lot (Admin / Manager / Kitchen)
faloodaPosRouter.post(
  '/restaurants/:restaurantId/falooda/inventory/receive',
  requireAuth,
  async (req: AuthRequest, res) => {
    try {
      const ctx = await resolveTenantAndRole(req, res);
      if (!ctx) return;
      if (!assertPermission(ctx.staffRole, 'canManageProductionAndInventory', res)) return;

      const body = req.body || {};
      // Only admin/manager may supply/modify purchase cost; kitchen staff receives quantity only
      const canSetCost = FALOODA_ROLE_PERMISSIONS[ctx.staffRole].canViewCostingAndProfit;
      const lot = faloodaPosRepo.receiveStockLot(ctx.restaurantId, {
        outletId: String(body.outletId || 'main'),
        ingredientCode: String(body.ingredientCode || ''),
        quantity: Number(body.quantity),
        unit: body.unit || 'g',
        unitCostForEnteredUnit:
          canSetCost && body.unitCostForEnteredUnit !== '' && body.unitCostForEnteredUnit !== null && body.unitCostForEnteredUnit !== undefined
            ? Number(body.unitCostForEnteredUnit)
            : null,
        expiresAt: String(body.expiresAt || ''),
        supplierName: body.supplierName ? String(body.supplierName) : undefined,
        batchCode: body.batchCode ? String(body.batchCode) : undefined,
        storageTempC: body.storageTempC !== undefined && body.storageTempC !== '' ? Number(body.storageTempC) : null,
        actorName: getActorName(req),
      });
      res.status(201).json(canSetCost ? lot : { ...lot, unitCostPerBaseUnit: null });
    } catch (err: any) {
      res.status(400).json({ error: err?.message || 'Failed to receive stock lot.' });
    }
  }
);

// 9. Record Wastage (Admin / Manager / Kitchen)
faloodaPosRouter.post(
  '/restaurants/:restaurantId/falooda/inventory/wastage',
  requireAuth,
  async (req: AuthRequest, res) => {
    try {
      const ctx = await resolveTenantAndRole(req, res);
      if (!ctx) return;
      if (!assertPermission(ctx.staffRole, 'canManageProductionAndInventory', res)) return;

      const body = req.body || {};
      const entry = faloodaPosRepo.recordWastage(ctx.restaurantId, {
        outletId: String(body.outletId || 'main'),
        ingredientCode: String(body.ingredientCode || ''),
        quantity: Number(body.quantity),
        unit: body.unit || 'g',
        reason: String(body.reason || 'Kitchen wastage / same-day disposal'),
        lotId: body.lotId ? String(body.lotId) : undefined,
        actorName: getActorName(req),
      });
      const canSeeCost = FALOODA_ROLE_PERMISSIONS[ctx.staffRole].canViewCostingAndProfit;
      res.status(201).json(canSeeCost ? entry : { ...entry, unitCost: null, totalCost: null });
    } catch (err: any) {
      res.status(400).json({ error: err?.message || 'Failed to record wastage.' });
    }
  }
);

// 10. Stock Reconciliation (Admin / Manager)
faloodaPosRouter.post(
  '/restaurants/:restaurantId/falooda/inventory/reconcile',
  requireAuth,
  async (req: AuthRequest, res) => {
    try {
      const ctx = await resolveTenantAndRole(req, res);
      if (!ctx) return;
      if (!assertPermission(ctx.staffRole, 'canVerifySopAndQa', res)) return;

      const body = req.body || {};
      const result = faloodaPosRepo.reconcileStock(ctx.restaurantId, {
        outletId: String(body.outletId || 'main'),
        ingredientCode: String(body.ingredientCode || ''),
        physicalCountQty: Number(body.physicalCountQty),
        unit: body.unit || 'g',
        actorName: getActorName(req),
        note: body.note ? String(body.note) : undefined,
      });
      res.json(result);
    } catch (err: any) {
      res.status(400).json({ error: err?.message || 'Failed to reconcile stock.' });
    }
  }
);

// 11. Record Semi-Finished Production Batch (Admin / Manager / Kitchen)
faloodaPosRouter.post(
  '/restaurants/:restaurantId/falooda/production/batches',
  requireAuth,
  async (req: AuthRequest, res) => {
    try {
      const ctx = await resolveTenantAndRole(req, res);
      if (!ctx) return;
      if (!assertPermission(ctx.staffRole, 'canManageProductionAndInventory', res)) return;

      const body = req.body || {};
      const batch = faloodaPosRepo.recordProductionBatch(ctx.restaurantId, {
        outletId: String(body.outletId || 'main'),
        semiFinishedCode: String(body.semiFinishedCode || ''),
        plannedServings: Number(body.plannedServings || 10),
        rawInputs: Array.isArray(body.rawInputs)
          ? body.rawInputs.map((r: any) => ({
              ingredientCode: String(r.ingredientCode || ''),
              qtyUsed: Number(r.qtyUsed),
              unit: r.unit || 'g',
            }))
          : [],
        actualOutputQty: Number(body.actualOutputQty),
        outputUnit: body.outputUnit || 'g',
        staffName: String(body.staffName || getActorName(req)),
        storageTempC: Number(body.storageTempC ?? 4),
        expiresAt: body.expiresAt ? String(body.expiresAt) : undefined,
        notes: body.notes ? String(body.notes) : undefined,
      });

      const canSeeCost = FALOODA_ROLE_PERMISSIONS[ctx.staffRole].canViewCostingAndProfit;
      res.status(201).json(
        canSeeCost
          ? batch
          : {
              ...batch,
              totalBatchCost: null,
              unitCostPerBaseUnit: null,
              rawInputs: batch.rawInputs.map((r) => ({ ...r, fifoCost: null })),
            }
      );
    } catch (err: any) {
      res.status(400).json({ error: err?.message || 'Failed to record production batch.' });
    }
  }
);

// 12. Ingredient Substitutions (Request & Manager/Admin Approve/Reject)
faloodaPosRouter.post(
  '/restaurants/:restaurantId/falooda/substitutions',
  requireAuth,
  async (req: AuthRequest, res) => {
    try {
      const ctx = await resolveTenantAndRole(req, res);
      if (!ctx) return;
      if (!assertPermission(ctx.staffRole, 'canManageProductionAndInventory', res)) return;

      const body = req.body || {};
      const rec = faloodaPosRepo.requestSubstitution(ctx.restaurantId, {
        outletId: String(body.outletId || 'main'),
        sku: String(body.sku || ''),
        originalIngredientCode: String(body.originalIngredientCode || ''),
        substituteIngredientCode: String(body.substituteIngredientCode || ''),
        ratio: Number(body.ratio || 1),
        reason: String(body.reason || ''),
        requestedBy: getActorName(req),
      });
      res.status(201).json(rec);
    } catch (err: any) {
      res.status(400).json({ error: err?.message || 'Failed to request substitution.' });
    }
  }
);

faloodaPosRouter.post(
  '/restaurants/:restaurantId/falooda/substitutions/:id/decide',
  requireAuth,
  async (req: AuthRequest, res) => {
    try {
      const ctx = await resolveTenantAndRole(req, res);
      if (!ctx) return;
      if (!assertPermission(ctx.staffRole, 'canVerifySopAndQa', res)) return;

      const decision = req.body?.decision === 'approved' ? 'approved' : 'rejected';
      const rec = faloodaPosRepo.decideSubstitution(
        ctx.restaurantId,
        String(req.params.id),
        decision,
        getActorName(req)
      );
      res.json(rec);
    } catch (err: any) {
      res.status(400).json({ error: err?.message || 'Failed to decide substitution.' });
    }
  }
);

// 13. Create POS Order (Admin / Manager / Cashier) — idempotent
faloodaPosRouter.post(
  '/restaurants/:restaurantId/falooda/orders',
  requireAuth,
  async (req: AuthRequest, res) => {
    try {
      const ctx = await resolveTenantAndRole(req, res);
      if (!ctx) return;
      if (!assertPermission(ctx.staffRole, 'canBillAndUpdateOrders', res)) return;

      const body = req.body || {};
      const result = faloodaPosRepo.createPosOrder(ctx.restaurantId, {
        outletId: String(body.outletId || 'main'),
        idempotencyKey: body.idempotencyKey ? String(body.idempotencyKey) : undefined,
        serviceMode: body.serviceMode === 'takeaway' ? 'takeaway' : 'dine_in',
        paymentMethod:
          body.paymentMethod === 'upi' || body.paymentMethod === 'card'
            ? body.paymentMethod
            : 'cash',
        customerName: body.customerName ? String(body.customerName) : undefined,
        customerPhone: body.customerPhone ? String(body.customerPhone) : undefined,
        cashierName: String(body.cashierName || getActorName(req)),
        offlineCreatedAt: body.offlineCreatedAt ? String(body.offlineCreatedAt) : null,
        deviceId: body.deviceId ? String(body.deviceId) : null,
        items: Array.isArray(body.items) ? body.items : [],
      });

      if (!result.duplicateReplayed) {
        try {
          const pbosItems = result.order.items.map((it) => ({
            sku: it.sku,
            qty: it.quantity,
            unitPriceInr: it.quantity > 0 ? it.lineSubtotal / it.quantity : it.unitSellingPrice,
            gstRatePct: result.order.taxPct ?? 5,
          }));
          await recordBillAndRunWorkflows({
            outletId: result.order.outletId,
            orderId: result.order.orderId,
            sourceChannel: 'falooda_pos',
            paymentMode:
              result.order.paymentMethod === 'card'
                ? 'card'
                : result.order.paymentMethod === 'upi'
                ? 'upi'
                : 'cash',
            paymentStatus: 'confirmed',
            customerName: result.order.customerName,
            customerPhone: result.order.customerPhone,
            items: pbosItems,
            idempotencyKey: `falooda:${result.order.orderId}`,
            createdByRole: ctx.staffRole,
            createdByUid: req.user?.uid,
            shiftId: body.shiftId,
          });
        } catch (mirrorErr: any) {
          console.warn('[FaloodaPOS] Auto-mirror warning:', mirrorErr?.message || mirrorErr);
        }
      }

      const canSeeProfit = FALOODA_ROLE_PERMISSIONS[ctx.staffRole].canViewCostingAndProfit;
      const orderOut = canSeeProfit
        ? result.order
        : {
            ...result.order,
            totalRecipeCost: null,
            grossProfit: null,
            items: result.order.items.map((it) => ({ ...it, estimatedRecipeCost: null })),
          };

      res.status(result.duplicateReplayed ? 200 : 201).json({
        order: orderOut,
        duplicateReplayed: result.duplicateReplayed,
      });
    } catch (err: any) {
      res.status(400).json({ error: err?.message || 'Failed to create Falooda order.' });
    }
  }
);

// 14. Batch Sync Offline Queue (idempotent per order)
faloodaPosRouter.post(
  '/restaurants/:restaurantId/falooda/orders/sync-queue',
  requireAuth,
  async (req: AuthRequest, res) => {
    try {
      const ctx = await resolveTenantAndRole(req, res);
      if (!ctx) return;
      if (!assertPermission(ctx.staffRole, 'canBillAndUpdateOrders', res)) return;

      const queuedOrders = Array.isArray(req.body?.orders) ? req.body.orders : [];
      const results: Array<{
        idempotencyKey: string;
        status: 'synced' | 'duplicate_skipped' | 'failed';
        orderId?: string;
        kotNumber?: string;
        error?: string;
      }> = [];

      for (const qo of queuedOrders) {
        const key = String(qo?.idempotencyKey || '');
        try {
          const out = faloodaPosRepo.createPosOrder(ctx.restaurantId, {
            outletId: String(qo.outletId || 'main'),
            idempotencyKey: key || undefined,
            serviceMode: qo.serviceMode === 'takeaway' ? 'takeaway' : 'dine_in',
            paymentMethod:
              qo.paymentMethod === 'upi' || qo.paymentMethod === 'card'
                ? qo.paymentMethod
                : 'cash',
            customerName: qo.customerName ? String(qo.customerName) : undefined,
            customerPhone: qo.customerPhone ? String(qo.customerPhone) : undefined,
            cashierName: String(qo.cashierName || getActorName(req)),
            offlineCreatedAt: qo.offlineCreatedAt ? String(qo.offlineCreatedAt) : new Date().toISOString(),
            deviceId: qo.deviceId ? String(qo.deviceId) : 'offline-pos',
            items: Array.isArray(qo.items) ? qo.items : [],
          });
          results.push({
            idempotencyKey: out.order.idempotencyKey,
            status: out.duplicateReplayed ? 'duplicate_skipped' : 'synced',
            orderId: out.order.orderId,
            kotNumber: out.order.kotNumber,
          });
        } catch (err: any) {
          results.push({
            idempotencyKey: key,
            status: 'failed',
            error: err?.message || 'Offline order sync failed.',
          });
        }
      }

      res.json({ processed: results.length, results });
    } catch (err: any) {
      res.status(400).json({ error: err?.message || 'Failed to sync offline queue.' });
    }
  }
);

// 15. Advance KOT Order Status (Admin / Manager / Cashier / Kitchen Staff)
faloodaPosRouter.patch(
  '/restaurants/:restaurantId/falooda/orders/:orderId/status',
  requireAuth,
  async (req: AuthRequest, res) => {
    try {
      const ctx = await resolveTenantAndRole(req, res);
      if (!ctx) return;
      // All 4 operational roles may update KOT order status transitions
      const nextStatus = String(req.body?.status || '').toUpperCase();
      if (nextStatus !== 'PREPARING' && nextStatus !== 'READY' && nextStatus !== 'SERVED') {
        return res.status(400).json({ error: 'Status must be PREPARING, READY, or SERVED.' });
      }
      const order = faloodaPosRepo.updateOrderStatus(
        ctx.restaurantId,
        String(req.params.orderId),
        nextStatus
      );
      const canSeeProfit = FALOODA_ROLE_PERMISSIONS[ctx.staffRole].canViewCostingAndProfit;
      res.json(
        canSeeProfit ? order : { ...order, totalRecipeCost: null, grossProfit: null }
      );
    } catch (err: any) {
      res.status(400).json({ error: err?.message || 'Failed to update KOT status.' });
    }
  }
);

// 16. Cancel / Refund Order (Admin / Manager only — never resells assembled Falooda)
faloodaPosRouter.post(
  '/restaurants/:restaurantId/falooda/orders/:orderId/cancel-refund',
  requireAuth,
  async (req: AuthRequest, res) => {
    try {
      const ctx = await resolveTenantAndRole(req, res);
      if (!ctx) return;
      if (!assertPermission(ctx.staffRole, 'canRefundOrCancel', res)) return;

      const mode = req.body?.mode === 'REFUNDED' ? 'REFUNDED' : 'CANCELLED';
      const reason = String(req.body?.reason || '').trim();
      if (!reason) {
        return res.status(400).json({ error: 'Cancellation/refund reason is required.' });
      }
      const order = faloodaPosRepo.cancelOrRefundOrder(ctx.restaurantId, String(req.params.orderId), {
        mode,
        reason,
        actorName: getActorName(req),
      });
      res.json(order);
    } catch (err: any) {
      res.status(400).json({ error: err?.message || 'Failed to cancel/refund order.' });
    }
  }
);

// 17. SOP Staff Confirmation & Manager Verification
faloodaPosRouter.post(
  '/restaurants/:restaurantId/falooda/sop/signoff',
  requireAuth,
  async (req: AuthRequest, res) => {
    try {
      const ctx = await resolveTenantAndRole(req, res);
      if (!ctx) return;
      if (!assertPermission(ctx.staffRole, 'canViewRecipesAndSop', res)) return;

      const body = req.body || {};
      const rec = faloodaPosRepo.recordSopSignoff(ctx.restaurantId, {
        outletId: String(body.outletId || 'main'),
        sku: String(body.sku || ''),
        staffName: String(body.staffName || getActorName(req)),
        prepSecondsMeasured:
          body.prepSecondsMeasured !== undefined && body.prepSecondsMeasured !== null
            ? Number(body.prepSecondsMeasured)
            : null,
        notes: body.notes ? String(body.notes) : undefined,
      });
      res.status(201).json(rec);
    } catch (err: any) {
      res.status(400).json({ error: err?.message || 'Failed to record SOP sign-off.' });
    }
  }
);

faloodaPosRouter.post(
  '/restaurants/:restaurantId/falooda/sop/signoff/:id/verify',
  requireAuth,
  async (req: AuthRequest, res) => {
    try {
      const ctx = await resolveTenantAndRole(req, res);
      if (!ctx) return;
      if (!assertPermission(ctx.staffRole, 'canVerifySopAndQa', res)) return;

      const rec = faloodaPosRepo.verifySopSignoff(
        ctx.restaurantId,
        String(req.params.id),
        String(req.body?.managerName || getActorName(req))
      );
      res.json(rec);
    } catch (err: any) {
      res.status(400).json({ error: err?.message || 'Failed to verify SOP sign-off.' });
    }
  }
);

// 18. Hygiene Opening / Closing Checklist Submission
faloodaPosRouter.post(
  '/restaurants/:restaurantId/falooda/hygiene/submit',
  requireAuth,
  async (req: AuthRequest, res) => {
    try {
      const ctx = await resolveTenantAndRole(req, res);
      if (!ctx) return;
      if (!assertPermission(ctx.staffRole, 'canSubmitHygieneAndQaPhoto', res)) return;

      const body = req.body || {};
      const log = faloodaPosRepo.submitHygieneChecklist(ctx.restaurantId, {
        outletId: String(body.outletId || 'main'),
        shift: body.shift === 'closing' ? 'closing' : 'opening',
        staffName: String(body.staffName || getActorName(req)),
        entries: Array.isArray(body.entries) ? body.entries : [],
      });
      res.status(201).json(log);
    } catch (err: any) {
      res.status(400).json({ error: err?.message || 'Failed to submit hygiene checklist.' });
    }
  }
);

// 19. AI Visual Quality Inspection (Gemini) + Manager Final Decision
faloodaPosRouter.post(
  '/restaurants/:restaurantId/falooda/ai/visual-inspect',
  requireAuth,
  aiRateLimiter,
  async (req: AuthRequest, res) => {
    try {
      const ctx = await resolveTenantAndRole(req, res);
      if (!ctx) return;
      if (!assertPermission(ctx.staffRole, 'canSubmitHygieneAndQaPhoto', res)) return;

      const body = req.body || {};
      const sku = String(body.sku || '').trim().toUpperCase();
      const store = faloodaPosRepo.getStore(ctx.restaurantId);
      const product = store.products.find((p) => p.sku === sku);
      if (!product) {
        return res.status(400).json({ error: 'Valid Falooda SKU is required.' });
      }

      const imageDataUrl = String(body.imageDataUrl || '');
      const match = imageDataUrl.match(/^data:(image\/(?:jpeg|png|webp));base64,(.+)$/);
      if (!match) {
        return res.status(400).json({ error: 'Please upload or capture a JPEG, PNG, or WebP photo.' });
      }

      const aiResult = await inspectPreparedFaloodaImageWithGemini({
        product,
        capturedMimeType: match[1],
        capturedImageBase64: match[2],
      });

      const saved = faloodaPosRepo.saveVisualInspection(ctx.restaurantId, {
        outletId: String(body.outletId || 'main'),
        sku: product.sku,
        productName: product.name,
        staffName: String(body.staffName || getActorName(req)),
        capturedAt: new Date().toISOString(),
        aiRecommendation: aiResult.recommendation,
        glassAppearance: aiResult.glassAppearance,
        layering: aiResult.layering,
        flavourColour: aiResult.flavourColour,
        iceCreamPlacement: aiResult.iceCreamPlacement,
        garnishing: aiResult.garnishing,
        visibleDefects: aiResult.visibleDefects,
        summary: aiResult.summary,
        modelUsed: aiResult.modelUsed,
      });

      res.status(201).json({ inspection: saved, disclaimer: aiResult.disclaimer });
    } catch (err: any) {
      return handleAiRouteError(res, err, 'Falooda visual QA inspection');
    }
  }
);

faloodaPosRouter.post(
  '/restaurants/:restaurantId/falooda/ai/visual-inspect/:id/decide',
  requireAuth,
  async (req: AuthRequest, res) => {
    try {
      const ctx = await resolveTenantAndRole(req, res);
      if (!ctx) return;
      if (!assertPermission(ctx.staffRole, 'canVerifySopAndQa', res)) return;

      const decision = req.body?.decision === 'approved' ? 'approved' : 'rejected';
      const updated = faloodaPosRepo.decideVisualInspection(ctx.restaurantId, String(req.params.id), {
        decision,
        managerName: String(req.body?.managerName || getActorName(req)),
        note: req.body?.note ? String(req.body.note) : '',
      });
      res.json(updated);
    } catch (err: any) {
      res.status(400).json({ error: err?.message || 'Failed to save manager QA decision.' });
    }
  }
);

// 20. AI Business Analysis (Admin / Manager only)
faloodaPosRouter.post(
  '/restaurants/:restaurantId/falooda/ai/business-analysis',
  requireAuth,
  aiRateLimiter,
  async (req: AuthRequest, res) => {
    try {
      const ctx = await resolveTenantAndRole(req, res);
      if (!ctx) return;
      if (!assertPermission(ctx.staffRole, 'canViewRevenueAndReports', res)) return;

      const outletId = String(req.body?.outletId || 'main');
      const store = faloodaPosRepo.getStore(ctx.restaurantId);
      const outlet = store.outlets.find((o) => o.id === outletId) || store.outlets[0];
      const report = faloodaPosRepo.buildPerformanceReport(ctx.restaurantId, outletId);
      const costings = store.products.map((p) =>
        faloodaPosRepo.computeProductCostingAndAvailability(store, p, outlet.id, 'dine_in')
      );

      const analysis = await generateFaloodaBusinessAnalysisWithGemini({
        restaurantName: String(ctx.restaurant.name || 'Paanagam Café'),
        outletName: outlet?.name || 'Main Outlet',
        targetFoodCostPct: store.config.targetFoodCostPct,
        reportSnapshot: report,
        costingRows: costings,
        recentProductionBatches: store.productionBatches.slice(0, 20),
      });

      res.json(analysis);
    } catch (err: any) {
      return handleAiRouteError(res, err, 'Falooda business AI analysis');
    }
  }
);

// 21. CSV / Excel-compatible Report Export (Admin / Manager only)
faloodaPosRouter.get(
  '/restaurants/:restaurantId/falooda/reports/export.csv',
  requireAuth,
  async (req: AuthRequest, res) => {
    try {
      const ctx = await resolveTenantAndRole(req, res);
      if (!ctx) return;
      if (!assertPermission(ctx.staffRole, 'canViewRevenueAndReports', res)) return;

      const outletId = String(req.query.outletId || 'main');
      const report = faloodaPosRepo.buildPerformanceReport(ctx.restaurantId, outletId);

      const escapeCsv = (val: unknown) => {
        const s = val === null || val === undefined ? '' : String(val);
        // Prevent CSV formula injection in Excel
        const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
        return `"${safe.replace(/"/g, '""')}"`;
      };

      const lines: string[] = [
        [
          'SKU',
          'Product Name (EN)',
          'Product Name (TA)',
          'Qty Sold',
          'Gross Revenue (INR)',
          'Net Revenue Excl Tax (INR)',
          'Recipe Cost (INR)',
          'Gross Profit (INR)',
          'Food Cost %',
        ]
          .map(escapeCsv)
          .join(','),
      ];

      for (const row of report.skuPerformance) {
        lines.push(
          [
            row.sku,
            row.name,
            row.tamilName,
            row.qtySold,
            row.grossRevenue,
            row.netRevenue,
            row.hasAllCosts ? row.recipeCost : 'N/A',
            row.grossProfit ?? 'N/A',
            row.foodCostPct !== null ? `${row.foodCostPct}%` : 'N/A',
          ]
            .map(escapeCsv)
            .join(',')
        );
      }

      lines.push('');
      lines.push(['SUMMARY METRIC', 'VALUE'].map(escapeCsv).join(','));
      lines.push(['Total Orders', report.summary.ordersCount].map(escapeCsv).join(','));
      lines.push(['Total Units Sold', report.summary.totalUnitsSold].map(escapeCsv).join(','));
      lines.push(['Total Gross Revenue (INR)', report.summary.totalGrossRevenue].map(escapeCsv).join(','));
      lines.push(['Total Net Revenue (INR)', report.summary.totalNetRevenue].map(escapeCsv).join(','));
      lines.push(['Total Recipe Cost (INR)', report.summary.totalRecipeCost ?? 'Pending rates'].map(escapeCsv).join(','));
      lines.push(['Total Gross Profit (INR)', report.summary.totalGrossProfit ?? 'Pending rates'].map(escapeCsv).join(','));
      lines.push(['Wastage Cost (INR)', report.summary.wastageCost].map(escapeCsv).join(','));
      lines.push(['SOP Manager Verification %', report.summary.sopCompliancePct ?? 'N/A'].map(escapeCsv).join(','));
      lines.push(['Avg Prep Time (sec)', report.summary.avgPrepTimeSeconds ?? 'N/A'].map(escapeCsv).join(','));

      // UTF-8 BOM ensures Tamil characters open cleanly in Microsoft Excel on Windows
      const csv = '\uFEFF' + lines.join('\r\n');
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="paanagam-falooda-report-${outletId}-${new Date().toISOString().slice(0, 10)}.csv"`
      );
      res.send(csv);
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Failed to export CSV report.' });
    }
  }
);
