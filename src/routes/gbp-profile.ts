import { Router, type Response } from 'express';
import { requireAuth, requireRole, verifyRestaurantTenant, type AuthRequest } from '../middleware/auth.ts';
import { decryptCredential } from '../lib/crypto.ts';
import { refreshGoogleAccessToken } from '../lib/google-oauth.ts';
import { getDoc, queryCollection } from '../db/firestore-rest.ts';
import { auditLoggingService } from '../services/audit-logging-service.ts';
import {
  DEFAULT_CAFE_HOURS,
  GbpProfileWriteError,
  SUGGESTED_PRE_OPENING_DESCRIPTION,
  validateGbpProfileUpdate,
  writeGbpProfile,
  type GbpProfileUpdateInput,
  type GbpProfileWriteMode,
} from '../services/gbp-profile-updater.ts';

export const gbpProfileRouter = Router();

/** Live writes are opt-in per deployment. Anything other than the exact string "true" stays simulated. */
function resolveWriteMode(): GbpProfileWriteMode {
  return process.env.GBP_PROFILE_WRITES_ENABLED === 'true' ? 'live' : 'simulated';
}

async function verifyOwner(req: AuthRequest, res: Response) {
  const restaurantId = Number(req.params.restaurantId);
  if (!Number.isFinite(restaurantId) || restaurantId <= 0) {
    res.status(400).json({ error: 'Invalid restaurantId.' });
    return null;
  }
  const uid = req.user?.uid;
  const idToken = req.idToken;
  if (!uid || !idToken) {
    res.status(401).json({ error: 'Authentication required.' });
    return null;
  }
  if (req.memberRole !== 'owner') {
    res.status(403).json({ error: 'Only the restaurant owner can change the Google Business Profile.' });
    return null;
  }
  const restaurant = await verifyRestaurantTenant(restaurantId, req.organisationId!, idToken);
  if (!restaurant || restaurant.ownerUid !== uid) {
    res.status(403).json({ error: 'Access denied: restaurant ownership verification failed.' });
    return null;
  }
  return {
    restaurantId,
    ownerUid: uid,
    ownerEmail: req.user?.email || '',
    idToken,
    organisationId: req.organisationId ?? null,
  };
}

/** Reads only the known fields; unknown request fields are ignored, wrong types are rejected downstream. */
function parseInput(body: unknown): GbpProfileUpdateInput {
  const raw = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
  const input: GbpProfileUpdateInput = {};
  if (raw.description !== undefined) input.description = raw.description as string;
  if (raw.hours !== undefined) input.hours = raw.hours as GbpProfileUpdateInput['hours'];
  return input;
}

/** Finds the connected location and a fresh access token from the stored, encrypted Google credential. */
async function resolveConnection(params: { restaurantId: number; ownerUid: string; idToken: string }) {
  const [credRow, integrations] = await Promise.all([
    getDoc<Record<string, any>>(
      `restaurants/${params.restaurantId}/credentials/google_business`,
      params.idToken
    ).catch(() => null),
    queryCollection<Record<string, any>>(
      `restaurants/${params.restaurantId}`,
      'integrations',
      [
        { field: 'ownerUid', op: 'EQUAL', value: params.ownerUid },
        { field: 'provider', op: 'EQUAL', value: 'google_business' },
      ],
      params.idToken
    ).catch(() => []),
  ]);

  const locations = Array.isArray(integrations[0]?.metadata?.locations) ? integrations[0].metadata.locations : [];
  const selectedIndex = Number(integrations[0]?.metadata?.selectedLocationIndex ?? 0);
  const locationName: string | null =
    (locations[selectedIndex] || locations[0] || null)?.name ?? null;

  const getAccessToken = async (): Promise<string> => {
    if (!credRow?.encryptedPayload || !credRow?.iv || !credRow?.authTag) {
      throw new GbpProfileWriteError('Google Business Profile is not connected. Connect it first.', 409);
    }
    const session = decryptCredential<{ accessToken?: string; refreshToken?: string }>(
      credRow.encryptedPayload,
      credRow.iv,
      credRow.authTag
    );
    if (!session?.refreshToken) {
      throw new GbpProfileWriteError('Google login has no refresh token. Reconnect Google Business Profile.', 409);
    }
    const refreshed = await refreshGoogleAccessToken(session.refreshToken);
    return refreshed.accessToken;
  };

  return { locationName, getAccessToken };
}

/**
 * GET /api/v1/restaurants/:restaurantId/gbp-profile/suggestion
 * Returns the suggested pre-opening content. Nothing is sent to Google.
 */
gbpProfileRouter.get(
  '/restaurants/:restaurantId/gbp-profile/suggestion',
  requireAuth,
  requireRole(['owner']),
  async (req: AuthRequest, res: Response) => {
    try {
      const verified = await verifyOwner(req, res);
      if (!verified) return;
      res.json({
        description: SUGGESTED_PRE_OPENING_DESCRIPTION,
        hours: DEFAULT_CAFE_HOURS,
        writeMode: resolveWriteMode(),
      });
    } catch (error: any) {
      res.status(error?.status || 500).json({ error: error?.message || 'Failed to load suggestion.' });
    }
  }
);

/**
 * POST /api/v1/restaurants/:restaurantId/gbp-profile/preview
 * Validates content and shows exactly what would be sent. Nothing is sent to Google.
 */
gbpProfileRouter.post(
  '/restaurants/:restaurantId/gbp-profile/preview',
  requireAuth,
  requireRole(['owner']),
  async (req: AuthRequest, res: Response) => {
    try {
      const verified = await verifyOwner(req, res);
      if (!verified) return;
      const validation = validateGbpProfileUpdate(parseInput(req.body));
      res.status(validation.ok ? 200 : 422).json({ ...validation, writeMode: resolveWriteMode() });
    } catch (error: any) {
      res.status(error?.status || 500).json({ error: error?.message || 'Failed to preview profile update.' });
    }
  }
);

/**
 * POST /api/v1/restaurants/:restaurantId/gbp-profile/apply
 * Requires `confirm: true`. Writes to Google only when GBP_PROFILE_WRITES_ENABLED=true; otherwise simulated.
 */
gbpProfileRouter.post(
  '/restaurants/:restaurantId/gbp-profile/apply',
  requireAuth,
  requireRole(['owner']),
  async (req: AuthRequest, res: Response) => {
    try {
      const verified = await verifyOwner(req, res);
      if (!verified) return;

      if ((req.body as Record<string, unknown> | undefined)?.confirm !== true) {
        res.status(400).json({ error: 'Owner confirmation required: send "confirm": true after reviewing the preview.' });
        return;
      }

      const mode = resolveWriteMode();
      const connection = await resolveConnection(verified);
      const input = parseInput(req.body);

      try {
        const result = await writeGbpProfile({
          mode,
          locationResource: connection.locationName,
          input,
          getAccessToken: connection.getAccessToken,
        });
        await auditLoggingService.logContentApproval({
          organisationId: verified.organisationId,
          restaurantId: verified.restaurantId,
          ownerUid: verified.ownerUid,
          actorUid: verified.ownerUid,
          actorEmail: verified.ownerEmail || null,
          decision: 'approved',
          entityType: 'gbp_profile_update',
          entityId: result.locationResource,
          targetLabel: `GBP profile update (${result.updateMask})`,
          outcome: 'success',
          reason: result.applied ? 'Owner applied profile update to Google.' : 'Owner ran a simulated profile update.',
          metadata: { mode: result.mode, updateMask: result.updateMask },
          idToken: verified.idToken,
        });
        res.json(result);
      } catch (error: any) {
        await auditLoggingService
          .logContentApproval({
            organisationId: verified.organisationId,
            restaurantId: verified.restaurantId,
            ownerUid: verified.ownerUid,
            actorUid: verified.ownerUid,
            actorEmail: verified.ownerEmail || null,
            decision: 'rejected',
            entityType: 'gbp_profile_update',
            entityId: connection.locationName || 'unknown-location',
            targetLabel: 'GBP profile update',
            outcome: 'blocked',
            reason: String(error?.message || 'Profile update failed.').slice(0, 300),
            idToken: verified.idToken,
          })
          .catch(() => {});
        throw error;
      }
    } catch (error: any) {
      res.status(error?.status || 500).json({ error: error?.message || 'Failed to apply profile update.' });
    }
  }
);
