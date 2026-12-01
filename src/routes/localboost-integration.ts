import crypto from 'node:crypto';
import { Router, type Request, type Response } from 'express';
import { getAllowedPaanagamHandshakeSecrets } from '../lib/pos-handshake.ts';
import {
  PERMANENT_ECOSYSTEM_APPS,
  probeEcosystemAppConnection,
  queryAuthoritativeAppCollection,
} from '../services/ecosystem-registry.ts';

/**
 * Backward-compatible read-only POS cutover alias router (/integration/localboost/v1/*).
 * Preserves legacy API route paths during cutover while delegating strictly to on-demand
 * read-only POS Firestore queries (zero SQL/Drizzle dependencies, zero LocalBoost branding).
 */
export const localboostIntegrationRouter = Router();

// This compatibility router retains the /v1 contract until its consumers are replaced.
const CONTRACT_VERSION = '1.0';
const SOURCE_SYSTEM = 'paanagam_pos';

localboostIntegrationRouter.use((req: Request, res: Response, next) => {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({
      error: 'Method Not Allowed',
      message: `POS Safety Violation: Method "${req.method}" blocked. Paanagam POS cutover alias is strictly READ-ONLY (GET only).`,
      contract_version: CONTRACT_VERSION,
      source_system: SOURCE_SYSTEM,
    });
  }

  const authHeader = req.headers['authorization'];
  const apiKeyHeader = req.headers['x-paanagam-api-key'] || req.headers['x-localboost-api-key'] || req.headers['x-api-key'];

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
      message: 'Invalid or missing Paanagam POS integration Bearer token / API key.',
      contract_version: CONTRACT_VERSION,
      source_system: SOURCE_SYSTEM,
    });
  }

  next();
});

function resolveRestaurantId(req: Request, res: Response): number | null {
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
  if (Number.isNaN(restaurantId) || restaurantId <= 0) {
    res.status(400).json({
      error: 'Bad Request',
      message: 'Invalid restaurant_id format.',
      contract_version: CONTRACT_VERSION,
      source_system: SOURCE_SYSTEM,
    });
    return null;
  }
  return restaurantId;
}

function sendEnvelope(
  res: Response,
  restaurantId: number,
  records: unknown[],
  extra?: Record<string, unknown>
) {
  const now = new Date().toISOString();
  res.json({
    contract_version: CONTRACT_VERSION,
    source_system: SOURCE_SYSTEM,
    restaurant_id: restaurantId,
    generated_at: now,
    data_as_of: now,
    records,
    pagination: { next_cursor: null, has_more: false },
    ...extra,
  });
}

localboostIntegrationRouter.get('/health', async (req: Request, res: Response) => {
  const restaurantId = resolveRestaurantId(req, res);
  if (restaurantId === null) return;

  const probe = await probeEcosystemAppConnection('pos');
  const now = new Date().toISOString();
  res.json({
    contract_version: CONTRACT_VERSION,
    source_system: SOURCE_SYSTEM,
    restaurant_id: restaurantId,
    firebase_project_id: PERMANENT_ECOSYSTEM_APPS.pos.firebaseProjectId,
    firestore_database_id: PERMANENT_ECOSYSTEM_APPS.pos.firestoreDatabaseId,
    status: probe.verifiedLive ? 'ok' : probe.status,
    database_status: probe.status,
    read_only_enforced: true,
    generated_at: now,
    data_as_of: now,
  });
});

async function forwardAuthoritativePosRead(
  req: Request,
  res: Response,
  collectionPath: string
) {
  const restaurantId = resolveRestaurantId(req, res);
  if (restaurantId === null) return;

  const query = await queryAuthoritativeAppCollection<Record<string, unknown>>({
    appKey: 'pos',
    collectionPath,
    limit: 100,
  });
  sendEnvelope(res, restaurantId, query.records, {
    pos_connection_status: query.status,
    ...(query.error ? { warning: query.error } : {}),
  });
}

localboostIntegrationRouter.get('/sales/daily', (req, res) =>
  forwardAuthoritativePosRead(req, res, 'posSalesSummaries')
);
localboostIntegrationRouter.get('/sales/transactions', (req, res) =>
  forwardAuthoritativePosRead(req, res, 'orders')
);
localboostIntegrationRouter.get('/sales/items', (req, res) =>
  forwardAuthoritativePosRead(req, res, 'posProductStats')
);
localboostIntegrationRouter.get('/menu', (req, res) =>
  forwardAuthoritativePosRead(req, res, 'menu_items')
);
localboostIntegrationRouter.get('/inventory/snapshot', (req, res) =>
  forwardAuthoritativePosRead(req, res, 'stock_levels')
);
localboostIntegrationRouter.get('/inventory/movements', (req, res) =>
  forwardAuthoritativePosRead(req, res, 'posStockMovements')
);
localboostIntegrationRouter.get('/purchases', (req, res) =>
  forwardAuthoritativePosRead(req, res, 'posPurchaseLots')
);
localboostIntegrationRouter.get('/recipes', (req, res) =>
  forwardAuthoritativePosRead(req, res, 'posRecipesBom')
);
localboostIntegrationRouter.get('/wastage', (req, res) =>
  forwardAuthoritativePosRead(req, res, 'posStockMovements')
);
localboostIntegrationRouter.get('/transfers', (req, res) =>
  forwardAuthoritativePosRead(req, res, 'posStockMovements')
);
localboostIntegrationRouter.get('/reconciliation', (req, res) =>
  forwardAuthoritativePosRead(req, res, 'posPaymentSummaries')
);
