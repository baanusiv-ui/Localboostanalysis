import { z } from 'zod';

export const serverEnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  LOG_LEVEL: z.enum(['debug', 'info', 'warn', 'error']).default('info'),
  CORS_ORIGIN: z.string().default('http://localhost:5173'),
  FIREBASE_PROJECT_ID: z.string().optional().default(''),
  FIREBASE_CLIENT_EMAIL: z.string().optional().default(''),
  FIREBASE_PRIVATE_KEY: z.string().optional().default(''),
  FIREBASE_AUTH_EMULATOR_HOST: z.string().optional().default(''),
  FIRESTORE_EMULATOR_HOST: z.string().optional().default(''),
  OWNER_UID: z.string().optional().default(''),
  OWNER_EMAIL: z.string().optional().default(''),
  DEFAULT_ORG_ID: z.string().default('paanagam-cafe'),
  DEFAULT_OUTLET_ID: z.string().default('valayapatty-namakkal'),
  AIROUTER_API_KEY: z.string().optional().default(''),
  AIROUTER_BASE_URL: z.string().optional().default(''),
  AIROUTER_MODEL: z.string().optional().default('paanagam-default'),
  MAKE_EU2_WEBHOOK_URL: z.string().optional().default(''),
  MAKE_EU2_API_KEY: z.string().optional().default(''),
  META_BUSINESS_ID: z.string().optional().default('1220162205109484'),
  META_ACCESS_TOKEN: z.string().optional().default(''),
  WHATSAPP_PHONE_NUMBER_ID: z.string().optional().default('102421852745880'),
  WHATSAPP_BUSINESS_ACCOUNT_ID: z.string().optional().default('1712639070205380'),
  WHATSAPP_DISPLAY_NUMBER: z.string().optional().default('+919843677065'),
  WHATSAPP_DISPLAY_NAME: z.string().optional().default('Paanagam'),
  WHATSAPP_ACCESS_TOKEN: z.string().optional().default(''),
  GOOGLE_BUSINESS_PROFILE_ID: z.string().optional().default('13677234647182178607'),
  GA4_PROPERTY_ID: z.string().optional().default(''),
});

export type ServerEnv = z.infer<typeof serverEnvSchema>;
