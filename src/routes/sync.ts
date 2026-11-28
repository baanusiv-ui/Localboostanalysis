import { Router } from 'express';
import { nextNumericId, setDoc } from '../db/firestore-rest.ts';
import {
  requireAuth,
  requireRole,
  verifyRestaurantTenant,
  type AuthRequest,
} from '../middleware/auth.ts';
import {
  getSyncStatusSummary,
  listRegisteredDevices,
  pullDeviceSyncDeltas,
  pushDeviceSyncMutations,
  registerStandaloneDevice,
  resolveSyncConflict,
  revokeStandaloneDevice,
} from '../services/sync-engine.ts';
import type { StandalonePlatform, SyncMutationItem } from '../lib/api.ts';

export const syncRouter = Router();

async function logSyncAudit(params: {
  organisationId: number;
  restaurantId: number;
  ownerUid: string;
  actorUid: string;
  action: string;
  entityType: string;
  entityId: string | number;
  metadata?: Record<string, unknown>;
  idToken?: string;
}) {
  if (!params.idToken || params.idToken === 'test-token') return;
  try {
    const id = nextNumericId();
    await setDoc(
      `organisations/${params.organisationId}/auditLogs/${id}`,
      {
        id,
        organisationId: params.organisationId,
        restaurantId: params.restaurantId,
        ownerUid: params.ownerUid,
        actorUid: params.actorUid,
        action: params.action,
        entityType: params.entityType,
        entityId: String(params.entityId),
        metadata: params.metadata ?? {},
        createdAt: new Date().toISOString(),
      },
      params.idToken
    );
  } catch {
    // Non-blocking audit log write
  }
}

// 1. Register a standalone Android or Windows PC device
syncRouter.post(
  '/restaurants/:restaurantId/devices/register',
  requireAuth,
  async (req: AuthRequest, res) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const token = req.idToken!;
      const uid = req.user!.uid;
      const email = req.user!.email || `${uid}@localboost.app`;
      if (!req.memberRole) {
        return res.status(403).json({ error: 'Forbidden: Verified workspace role is required.' });
      }
      const role = req.memberRole;
      if (role === 'viewer' || role === 'customer') {
        return res.status(403).json({
          error: `Forbidden: Role '${role}' cannot register standalone sync devices.`,
        });
      }

      const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
      if (!restaurant) {
        return res.status(404).json({ error: 'Restaurant not found in your organisation.' });
      }

      const body = req.body || {};
      const platform: StandalonePlatform = body.platform === 'windows' ? 'windows' : 'android';
      const deviceName = String(
        body.deviceName ||
          (platform === 'android' ? 'LocalBoost Android Tablet' : 'LocalBoost Windows Desktop PC')
      ).trim();
      const osVersion = String(
        body.osVersion || (platform === 'android' ? 'Android 14 (API 34)' : 'Windows 11 Pro 23H2')
      ).trim();
      const appVersion = String(body.appVersion || '2.4.0-standalone').trim();

      const registered = await registerStandaloneDevice({
        restaurantId,
        organisationId: req.organisationId!,
        ownerUid: uid,
        actorUid: uid,
        actorEmail: email,
        actorRole:
          role === 'owner' || role === 'administrator'
            ? 'owner'
            : role === 'manager'
              ? 'manager'
              : 'operator',
        platform,
        deviceId: body.deviceId ? String(body.deviceId) : undefined,
        deviceName,
        osVersion,
        appVersion,
        ipAddress: req.ip,
        idToken: token,
      });

      await logSyncAudit({
        organisationId: req.organisationId!,
        restaurantId,
        ownerUid: uid,
        actorUid: uid,
        action: 'device.registered',
        entityType: 'registered_device',
        entityId: registered.device.deviceId,
        metadata: {
          platform,
          deviceName,
          localDbEngine: registered.device.localDbEngine,
        },
        idToken: token,
      });

      res.status(201).json(registered);
    } catch (error: any) {
      res.status(500).json({ error: error?.message || 'Failed to register standalone device.' });
    }
  }
);

// 2. List registered devices for a restaurant
syncRouter.get(
  '/restaurants/:restaurantId/devices',
  requireAuth,
  async (req: AuthRequest, res) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const token = req.idToken!;
      const uid = req.user!.uid;

      const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
      if (!restaurant) {
        return res.status(404).json({ error: 'Restaurant not found.' });
      }

      const devices = listRegisteredDevices(restaurantId, uid);
      res.json({ restaurantId, devices });
    } catch (error: any) {
      res.status(500).json({ error: error?.message || 'Failed to list registered devices.' });
    }
  }
);

// 3. Revoke a standalone device (Owner / Manager only)
syncRouter.post(
  '/restaurants/:restaurantId/devices/:deviceId/revoke',
  requireAuth,
  requireRole(['owner', 'manager']),
  async (req: AuthRequest, res) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const deviceId = String(req.params.deviceId || '').trim();
      const token = req.idToken!;
      const uid = req.user!.uid;
      const email = req.user!.email || `${uid}@localboost.app`;

      const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
      if (!restaurant) {
        return res.status(404).json({ error: 'Restaurant not found.' });
      }

      const revoked = await revokeStandaloneDevice({
        restaurantId,
        ownerUid: uid,
        deviceId,
        actorEmail: email,
        reason: req.body?.reason,
        idToken: token,
      });

      await logSyncAudit({
        organisationId: req.organisationId!,
        restaurantId,
        ownerUid: uid,
        actorUid: uid,
        action: 'device.revoked',
        entityType: 'registered_device',
        entityId: deviceId,
        metadata: { reason: revoked.revocationReason },
        idToken: token,
      });

      res.json({ device: revoked });
    } catch (error: any) {
      res.status(400).json({ error: error?.message || 'Failed to revoke device.' });
    }
  }
);

// 4. Get full synchronisation status, device health, changelog & conflict summary
syncRouter.get(
  '/restaurants/:restaurantId/sync/status',
  requireAuth,
  async (req: AuthRequest, res) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const token = req.idToken!;
      const uid = req.user!.uid;

      const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
      if (!restaurant) {
        return res.status(404).json({ error: 'Restaurant not found.' });
      }

      const summary = getSyncStatusSummary(restaurantId, uid);
      res.json(summary);
    } catch (error: any) {
      res.status(500).json({ error: error?.message || 'Failed to fetch sync status.' });
    }
  }
);

// 5. Push batched offline mutations from Android or Windows PC SyncQueue
syncRouter.post(
  '/restaurants/:restaurantId/sync/push',
  requireAuth,
  async (req: AuthRequest, res) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const token = req.idToken!;
      const uid = req.user!.uid;

      const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
      if (!restaurant) {
        return res.status(404).json({ error: 'Restaurant not found.' });
      }

      const body = req.body || {};
      const deviceId = String(body.deviceId || req.headers['x-device-id'] || '').trim();
      const deviceToken = body.deviceToken
        ? String(body.deviceToken)
        : req.headers['x-device-token']
        ? String(req.headers['x-device-token'])
        : undefined;
      const platform: StandalonePlatform = body.platform === 'windows' ? 'windows' : 'android';
      const mutations: SyncMutationItem[] = Array.isArray(body.mutations) ? body.mutations : [];

      const pushResult = await pushDeviceSyncMutations({
        restaurantId,
        ownerUid: uid,
        actorUid: uid,
        deviceId,
        deviceToken,
        platform,
        mutations,
        idToken: token,
      });

      await logSyncAudit({
        organisationId: req.organisationId!,
        restaurantId,
        ownerUid: uid,
        actorUid: uid,
        action: 'sync.push_batch',
        entityType: 'sync_engine',
        entityId: deviceId,
        metadata: {
          platform,
          processedCount: pushResult.processedCount,
          appliedCount: pushResult.appliedCount,
          mergedCount: pushResult.mergedCount,
          conflictCount: pushResult.conflictCount,
          rejectedCount: pushResult.rejectedCount,
        },
        idToken: token,
      });

      res.json(pushResult);
    } catch (error: any) {
      const status = Number(error?.status || 500);
      res.status(status).json({
        error: error?.message || 'Sync push failed.',
        errorCode: error?.errorCode || 'SYNC_PUSH_ERROR',
      });
    }
  }
);

// 6. Pull incremental delta changes since lastSyncSeq
syncRouter.get(
  '/restaurants/:restaurantId/sync/pull',
  requireAuth,
  async (req: AuthRequest, res) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const token = req.idToken!;
      const uid = req.user!.uid;

      const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
      if (!restaurant) {
        return res.status(404).json({ error: 'Restaurant not found.' });
      }

      const deviceId = String(req.query.deviceId || req.headers['x-device-id'] || '').trim();
      const deviceToken = req.query.deviceToken
        ? String(req.query.deviceToken)
        : req.headers['x-device-token']
        ? String(req.headers['x-device-token'])
        : undefined;
      const sinceSeq = Number(req.query.sinceSeq || 0);
      const limit = Number(req.query.limit || 200);

      const pullResult = pullDeviceSyncDeltas({
        restaurantId,
        ownerUid: uid,
        deviceId,
        deviceToken,
        sinceSeq,
        limit,
      });

      res.json(pullResult);
    } catch (error: any) {
      const status = Number(error?.status || 500);
      res.status(status).json({
        error: error?.message || 'Sync pull failed.',
        errorCode: error?.errorCode || 'SYNC_PULL_ERROR',
      });
    }
  }
);

// 7. Resolve a sync conflict (Owner / Manager only)
syncRouter.post(
  '/restaurants/:restaurantId/sync/conflicts/:conflictId/resolve',
  requireAuth,
  requireRole(['owner', 'manager']),
  async (req: AuthRequest, res) => {
    try {
      const restaurantId = Number(req.params.restaurantId);
      const conflictId = Number(req.params.conflictId);
      const token = req.idToken!;
      const uid = req.user!.uid;
      const email = req.user!.email || `${uid}@localboost.app`;

      const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, token);
      if (!restaurant) {
        return res.status(404).json({ error: 'Restaurant not found.' });
      }

      const resolution =
        req.body?.resolution === 'APPLY_CLIENT_OVERRIDE'
          ? 'APPLY_CLIENT_OVERRIDE'
          : 'ACCEPT_SERVER';

      const result = await resolveSyncConflict({
        restaurantId,
        ownerUid: uid,
        actorUid: uid,
        actorEmail: email,
        conflictId,
        resolution,
        notes: req.body?.notes,
        idToken: token,
      });

      await logSyncAudit({
        organisationId: req.organisationId!,
        restaurantId,
        ownerUid: uid,
        actorUid: uid,
        action: 'sync.conflict_resolved',
        entityType: result.conflict.entityType,
        entityId: result.conflict.entityId,
        metadata: {
          conflictId,
          resolution,
          newSyncSeq: result.newSyncSeq,
        },
        idToken: token,
      });

      res.json(result);
    } catch (error: any) {
      res.status(400).json({ error: error?.message || 'Failed to resolve sync conflict.' });
    }
  }
);
