import 'dotenv/config';
import { serverEnvSchema, type ServerEnv } from '../../shared/schemas/env.js';

export function loadServerEnv(rawEnv: Record<string, string | undefined> = process.env): ServerEnv {
  const parsed = serverEnvSchema.safeParse(rawEnv);
  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((issue) => `${issue.path.join('.') || 'env'}: ${issue.message}`)
      .join('; ');
    throw new Error(`Invalid server environment configuration: ${issues}`);
  }
  return parsed.data;
}

export const env = loadServerEnv();
