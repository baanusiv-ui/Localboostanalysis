import { logger } from './logger.js';

export type SecurityAuditEvent =
  | 'AUTH_SUCCESS'
  | 'AUTH_MISSING_TOKEN'
  | 'AUTH_INVALID_TOKEN'
  | 'AUTH_EXPIRED_TOKEN'
  | 'AUTH_REVOKED_TOKEN'
  | 'AUTH_FORBIDDEN_NON_OWNER'
  | 'AUTH_UNCONFIGURED_FAIL_CLOSED';

export interface AuditLogEntry {
  event: SecurityAuditEvent;
  correlationId: string;
  path: string;
  method: string;
  uid?: string;
  ip?: string;
  reason?: string;
}

export function logSecurityAudit(entry: AuditLogEntry): void {
  const isFailure = entry.event !== 'AUTH_SUCCESS';
  const payload = {
    auditType: 'SECURITY_AUTH',
    ...entry,
    timestamp: new Date().toISOString(),
  };

  if (isFailure) {
    logger.warn('Security audit event', payload);
  } else {
    logger.info('Security audit event', payload);
  }
}
