export type AlertSeverity = 'critical' | 'high' | 'medium' | 'info';
export type AlertState = 'unread' | 'acknowledged' | 'resolved';

export const REPORT_TYPES = [
  'executive-business',
  'sales-performance',
  'profit-and-loss',
  'expense',
  'inventory-valuation',
  'recipe-profitability',
  'staff-productivity',
  'customer-retention',
  'marketing-performance',
  'digital-growth',
  'whatsapp-communication',
  'ai-recommendations',
] as const;

export function buildIdempotencyKey(scenarioId: string, periodDateIst: string): string {
  return `${scenarioId}:${periodDateIst}`;
}

export function shouldSuppressDuplicateAlert(
  activeAlertKeys: ReadonlySet<string>,
  candidateKey: string,
): boolean {
  return activeAlertKeys.has(candidateKey);
}

export function escapeCsvCell(value: string | number | null | undefined): string {
  const str = value === null || value === undefined ? '' : String(value);
  // Prevent CSV formula injection
  const safe = /^[=+\-@]/.test(str) ? `'${str}` : str;
  if (safe.includes(',') || safe.includes('"') || safe.includes('\n')) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}
