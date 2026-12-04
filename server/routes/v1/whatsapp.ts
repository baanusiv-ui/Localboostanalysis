import { Router } from 'express';
import { verifyMetaWebhookSignature } from '../../../shared/whatsapp/whatsappEngine.js';
import { env } from '../../config/env.js';
import { checkAiRouterReadiness } from '../../integrations/aiRouter.js';
import { checkMakeEu2Readiness } from '../../integrations/makeEu2.js';
import { checkPosAdapterReadiness } from '../../integrations/posAdapter.js';
import { checkWhatsAppReadiness } from '../../integrations/whatsapp.js';
import { requireOwnerAuth } from '../../middleware/auth.js';

export const whatsappRouter = Router();

whatsappRouter.get('/whatsapp/webhook', (req, res) => {
  const mode = req.query['hub.mode'];
  const token = req.query['hub.verify_token'];
  const challenge = req.query['hub.challenge'];
  const expectedToken = (process.env['WHATSAPP_WEBHOOK_VERIFY_TOKEN'] ?? '').trim();

  if (mode === 'subscribe' && expectedToken && token === expectedToken) {
    res.status(200).send(String(challenge ?? ''));
    return;
  }
  res.status(403).json({ error: { code: 'FORBIDDEN', message: 'Webhook verification failed.' } });
});

whatsappRouter.post('/whatsapp/webhook', (req, res) => {
  const appSecret = (process.env['META_APP_SECRET'] ?? '').trim();
  const sig = req.header('x-hub-signature-256') ?? '';
  const rawBody = (req as typeof req & { rawBody?: string }).rawBody;

  if (rawBody === undefined) {
    res.status(400).json({ error: { code: 'MISSING_RAW_BODY', message: 'Raw request body is required.' } });
    return;
  }

  if (!verifyMetaWebhookSignature(appSecret, rawBody, sig)) {
    res.status(401).json({ error: { code: 'INVALID_SIGNATURE', message: 'Invalid Meta signature.' } });
    return;
  }
  res.status(200).json({ received: true });
});

whatsappRouter.get('/intelligence/whatsapp', requireOwnerAuth, (req, res) => {
  const whatsapp = checkWhatsAppReadiness();
  const pos = checkPosAdapterReadiness();
  const aiRouter = checkAiRouterReadiness();
  const makeEu2 = checkMakeEu2Readiness();

  res.status(200).json({
    orgId: req.owner?.orgId,
    outletId: req.owner?.outletId,
    dataState: whatsapp.status === 'connected' ? 'ready' : 'disconnected',
    account: {
      displayName: env.WHATSAPP_DISPLAY_NAME,
      displayNumber: env.WHATSAPP_DISPLAY_NUMBER,
      phoneNumberId: env.WHATSAPP_PHONE_NUMBER_ID,
      wabaId: env.WHATSAPP_BUSINESS_ACCOUNT_ID,
      metaBusinessId: env.META_BUSINESS_ID,
    },
    sources: { whatsapp, pos, aiRouter, makeEu2 },
    inbox: [],
    approvalQueue: [],
    campaigns: [],
    receiptTracking: [],
    correlationId: req.correlationId,
  });
});
