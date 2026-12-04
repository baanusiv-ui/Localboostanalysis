import { z } from 'zod';

export const dateRangeQuerySchema = z.object({
  range: z.enum(['daily', 'weekly', 'monthly', 'custom']).default('daily'),
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
});

export interface ResolvedDateRange {
  range: 'daily' | 'weekly' | 'monthly' | 'custom';
  fromDate: string;
  toDate: string;
  timezone: 'Asia/Kolkata';
}

function formatIstDate(date: Date): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
}

function isValidCalendarDate(dateStr: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const d = new Date(Date.UTC(year, month - 1, day));
  return (
    d.getUTCFullYear() === year &&
    d.getUTCMonth() === month - 1 &&
    d.getUTCDate() === day
  );
}

export function resolveIstDateRange(
  rawQuery: Record<string, unknown>,
  now: Date = new Date(),
): ResolvedDateRange {
  const parsed = dateRangeQuerySchema.parse(rawQuery);
  const todayIst = formatIstDate(now);

  if (parsed.range === 'custom') {
    if (!parsed.from || !parsed.to) {
      throw new Error('Custom date range requires both from and to (YYYY-MM-DD).');
    }
    if (!isValidCalendarDate(parsed.from) || !isValidCalendarDate(parsed.to)) {
      throw new Error('Invalid calendar date in custom range.');
    }
    if (parsed.from > parsed.to) {
      throw new Error('from date must be less than or equal to to date.');
    }
    return { range: 'custom', fromDate: parsed.from, toDate: parsed.to, timezone: 'Asia/Kolkata' };
  }

  if (parsed.range === 'daily') {
    return { range: 'daily', fromDate: todayIst, toDate: todayIst, timezone: 'Asia/Kolkata' };
  }

  const base = new Date(`${todayIst}T00:00:00+05:30`);
  if (parsed.range === 'weekly') {
    const from = new Date(base.getTime() - 6 * 86400000);
    return { range: 'weekly', fromDate: formatIstDate(from), toDate: todayIst, timezone: 'Asia/Kolkata' };
  }

  // monthly: first day of current IST month to today
  const fromDate = `${todayIst.slice(0, 7)}-01`;
  return { range: 'monthly', fromDate, toDate: todayIst, timezone: 'Asia/Kolkata' };
}
