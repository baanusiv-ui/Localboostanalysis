# Paanagam POS – LocalBoost Integration & Architecture Audit

## 1. Executive Summary & Architecture Overview
Paanagam POS is the authoritative data producer and source of truth for South Indian hospitality operations (Paanagam / பானகம்). LocalBoost is an external financial intelligence and growth management application consuming verified operational records via a secure, read-only, versioned REST JSON interface.

### Architectural Flow
```
[Paanagam POS DB / Firestore] 
       ↓ (Read-Only Adapter)
[Versioned Integration API: /integration/localboost/v1]
       ↓ (HTTPS + Server-to-Server Bearer Token / API Key)
[LocalBoost Consumer]
```

---

## 2. Verified Database Schema Mapping
Paanagam POS maintains strict tenancy isolation linked by `restaurant_id` and `owner_uid`. Below is the verified mapping between POS internal tables and LocalBoost integration datasets:

| LocalBoost Dataset | POS Authoritative Table / Source | Key Fields Exposed |
| :--- | :--- | :--- |
| `GET /sales/daily` | `pos_sales_summaries` | `periodDate`, `grossSales`, `netSales`, `taxAmount`, `discountAmount`, `refundAmount`, `orderCount`, `avgOrderValue` |
| `GET /sales/transactions` | `pos_sales_summaries` (transaction rollups) | `transactionId`, `transactionDate`, `gross`, `net`, `tax`, `status` (`confirmed`, `refunded`, `voided`) |
| `GET /sales/items` | `pos_product_stats` | `externalId`, `itemName`, `category`, `unitsSold`, `revenue`, `avgUnitPrice`, `periodDate` |
| `GET /menu` | `menu_items` | `id`, `name`, `tamilName`, `category`, `price`, `description`, `isSignature`, `createdAt` |
| `GET /inventory/snapshot` | `pos_purchase_lots` & `pos_stock_movements` | `ingredientId`, `ingredientName`, `unit`, `storeStock`, `kitchenStock`, `closingBalance` |
| `GET /inventory/movements` | `pos_stock_movements` | `movementId`, `movementDate`, `movementType`, `ingredientId`, `quantity`, `unit`, `fromLocation`, `toLocation` |
| `GET /purchases` | `pos_purchase_lots` | `lotId`, `supplierName`, `ingredientId`, `quantityPurchased`, `remainingQty`, `unitCost`, `totalCost`, `purchasedAt` |
| `GET /recipes` | `pos_recipes_bom` | `externalRecipeId`, `itemName`, `isSubRecipe`, `yieldPct`, `portionYieldCount`, `ingredients` |
| `GET /wastage` | `pos_stock_movements` (filtered by `movementType === 'wastage'`) | `wastageId`, `ingredientId`, `quantity`, `unit`, `reason`, `movementDate` |
| `GET /transfers` | `pos_stock_movements` (filtered by `movementType === 'transfer'`) | `transferId`, `ingredientId`, `quantity`, `unit`, `fromLocation`, `toLocation`, `movementDate` |
| `GET /reconciliation` | `pos_payment_summaries` | `periodDate`, `cashCollected`, `upiCollected`, `cardCollected`, `cashDrawerExpected`, `cashDrawerActual`, `upiSettlementExpected`, `upiSettlementActual` |
| `GET /health` | System status probe | `status`, `contractVersion`, `sourceSystem`, `dataAsOf`, `databaseHealth` |

---

## 3. Financial Integrity & Invariants
1. **Integer Paise & Decimals**: Financial amounts are stored and transmitted with absolute precision (integer paise or decimal currency strings); quantities preserve 3 decimal places for ingredients.
2. **Purchases vs Expenses**: Store-to-kitchen transfers do not count as new purchases or expenses. FIFO purchase lots retain original unit costs.
3. **Refunds & Voids**: Refunded and voided orders are explicitly flagged and never counted as completed revenue.
4. **Read-Only Guarantee**: Any write attempt (`POST`, `PUT`, `PATCH`, `DELETE`) to `/integration/localboost/v1/*` is intercepted and blocked with HTTP 405 Method Not Allowed.

---

## 4. Security & Tenant Isolation
- **Authentication**: Server-to-server header authentication via `X-LocalBoost-API-Key` or `Authorization: Bearer <token>`.
- **Tenancy**: Every request requires a valid `restaurant_id` query parameter or header, verified against organization ownership.
- **Credential Protection**: Supabase keys, database passwords, and SQLCipher keys are never exposed in integration payloads.
