import { z } from 'zod';

export const dependencyCheckSchema = z.object({
  status: z.enum(['connected', 'not_configured', 'degraded']),
  configured: z.boolean(),
  details: z.string(),
});

export const healthResponseSchema = z.object({
  status: z.literal('ok'),
  service: z.string(),
  version: z.string(),
  phase: z.literal('01'),
  timestamp: z.string(),
  correlationId: z.string(),
});

export const readinessResponseSchema = z.object({
  status: z.enum(['ready', 'degraded']),
  service: z.string(),
  phase: z.literal('01'),
  timestamp: z.string(),
  correlationId: z.string(),
  dependencies: z.object({
    firebaseAdmin: dependencyCheckSchema,
    aiRouter: dependencyCheckSchema,
    makeEu2: dependencyCheckSchema,
  }),
});
