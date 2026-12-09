import { Router, type Response } from 'express';
import { randomInt } from 'node:crypto';
import type { AuthRequest } from '../middleware/auth.ts';
import { requireAuth, requireRole } from '../middleware/auth.ts';
import { DEFAULT_PBOS_OUTLET_ID } from '../lib/pbos-rbac.ts';
import { auditLoggingService } from '../services/audit-logging-service.ts';
import type { GrowthContentQueueItem } from '../services/digital-growth-engine.ts';
import { sendDraftToOwner } from '../services/gbp-draft-approval.ts';
import {
  createQueueDraftStore,
  createWhatsAppSender,
  getDraftApprovalOwnerPhone,
} from '../services/gbp-draft-approval-runtime.ts';
import { PBOS_FIRESTORE_COLLECTIONS, resolvePbosPersistenceAdapter } from '../services/pbos-firestore-store.ts';
import { verifyRestaurantOwner } from './gbp-profile.ts';

export const gbpDraftsRouter = Router();

/**
 * POST /api/v1/restaurants/:restaurantId/gbp-drafts/:itemId/send-to-whatsapp
 * Sends one pending Google post draft to the owner's WhatsApp for YES / NO / EDIT approval.
 * Needs GBP_DRAFT_APPROVAL_OWNER_WHATSAPP and WHATSAPP_ACCESS_TOKEN on the server.
 */
gbpDraftsRouter.post(
  '/restaurants/:restaurantId/gbp-drafts/:itemId/send-to-whatsapp',
  requireAuth,
  requireRole(['owner']),
  async (req: AuthRequest, res: Response) => {
    try {
      const verified = await verifyRestaurantOwner(req, res);
      if (!verified) return;

      const ownerPhone = getDraftApprovalOwnerPhone();
      if (!ownerPhone) {
        res.status(409).json({ error: 'WhatsApp draft approval is not configured: set GBP_DRAFT_APPROVAL_OWNER_WHATSAPP.' });
        return;
      }

      const itemId = String(req.params.itemId || '').trim();
      if (!/^[A-Za-z0-9_-]{1,128}$/.test(itemId)) {
        res.status(400).json({ error: 'Invalid draft id.' });
        return;
      }

      const adapter = resolvePbosPersistenceAdapter(verified.idToken);
      const item = await adapter.getDoc<GrowthContentQueueItem>(PBOS_FIRESTORE_COLLECTIONS.growthContentQueue, itemId);
      if (!item || String(item.outletId || '').toLowerCase() !== DEFAULT_PBOS_OUTLET_ID) {
        res.status(404).json({ error: 'Draft not found.' });
        return;
      }

      const result = await sendDraftToOwner({
        item: { ...item, id: item.id || itemId },
        ownerPhone,
        store: createQueueDraftStore(adapter),
        send: createWhatsAppSender(),
        randomInt,
      });

      await auditLoggingService
        .logContentApproval({
          organisationId: verified.organisationId,
          restaurantId: verified.restaurantId,
          ownerUid: verified.ownerUid,
          actorUid: verified.ownerUid,
          actorEmail: verified.ownerEmail || null,
          decision: 'ready_for_review',
          entityType: 'gbp_post_draft',
          entityId: itemId,
          targetLabel: 'Google post draft sent to WhatsApp',
          outcome: result.status === 'sent' ? 'pending' : 'blocked',
          reason: result.status === 'sent' ? 'Draft sent to owner WhatsApp.' : result.status === 'skipped' ? result.reason : result.error,
          idToken: verified.idToken,
        })
        .catch(() => {});

      if (result.status === 'failed') {
        res.status(502).json({ error: result.error });
        return;
      }
      if (result.status === 'skipped') {
        res.status(409).json({ error: result.reason });
        return;
      }
      // The code is deliberately returned: the owner sees the same code in WhatsApp.
      res.json({ sent: true, code: result.code });
    } catch (error: any) {
      res.status(error?.status || 500).json({ error: error?.message || 'Failed to send draft to WhatsApp.' });
    }
  }
);
