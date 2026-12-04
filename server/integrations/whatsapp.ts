import type { DependencyCheck } from '../../shared/types/index.js';
import { env } from '../config/env.js';

export function checkWhatsAppReadiness(): DependencyCheck {
  const hasIds =
    env.WHATSAPP_PHONE_NUMBER_ID.trim().length > 0 &&
    env.WHATSAPP_BUSINESS_ACCOUNT_ID.trim().length > 0;
  const hasToken = env.WHATSAPP_ACCESS_TOKEN.trim().length > 0;

  if (!hasIds || !hasToken) {
    return {
      status: 'not_configured',
      configured: false,
      details: 'WhatsApp Business access token is not configured; reporting not_configured.',
    };
  }

  return {
    status: 'degraded',
    configured: true,
    details: `WhatsApp (${env.WHATSAPP_DISPLAY_NAME} ${env.WHATSAPP_DISPLAY_NUMBER}) token present; awaiting API verification.`,
  };
}
