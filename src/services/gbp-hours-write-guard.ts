/** Pure input/authorization validation for the existing GBP hours write endpoint. */
const DAYS = new Set(['MONDAY','TUESDAY','WEDNESDAY','THURSDAY','FRIDAY','SATURDAY','SUNDAY']);
function row(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid period');
  return value as Record<string, unknown>;
}
function day(value: unknown): string {
  const normalized = typeof value === 'string' ? value.toUpperCase() : '';
  if (!DAYS.has(normalized)) throw new Error('Invalid day');
  return normalized;
}
function time(value: unknown): {hours: number; minutes: number} {
  if (typeof value !== 'string' || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value)) throw new Error('Invalid time');
  const [hours, minutes] = value.split(':').map(Number);
  return { hours, minutes };
}
function date(value: unknown): {year: number; month: number; day: number} {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new Error('Invalid date');
  const ms = Date.parse(value + 'T00:00:00Z');
  if (!Number.isFinite(ms) || new Date(ms).toISOString().slice(0,10) !== value) throw new Error('Invalid date');
  const [year, month, day] = value.split('-').map(Number);
  return { year, month, day };
}
export function validateGbpHoursUpdate(input: { regularHours?: unknown; specialHours?: unknown }) {
  const updateMasks: string[] = [];
  const patchPayload: Record<string, unknown> = {};
  if (input.regularHours !== undefined) {
    if (!Array.isArray(input.regularHours) || input.regularHours.length > 100) throw new Error('Invalid regular hours');
    updateMasks.push('regularHours');
    patchPayload.regularHours = { periods: input.regularHours.map(value => {
      const p = row(value);
      return { openDay: day(p.openDay), openTime: time(p.openTime), closeDay: day(p.closeDay), closeTime: time(p.closeTime) };
    }) };
  }
  if (input.specialHours !== undefined) {
    if (!Array.isArray(input.specialHours) || input.specialHours.length > 100) throw new Error('Invalid special hours');
    updateMasks.push('specialHours');
    patchPayload.specialHours = { specialHourPeriods: input.specialHours.map(value => {
      const p = row(value);
      const startDate = date(p.startDate), endDate = date(p.endDate);
      if (String(p.endDate) < String(p.startDate) || typeof p.closed !== 'boolean') throw new Error('Invalid special period');
      return { startDate, endDate, closed: p.closed, ...(p.closed ? {} : { openTime: time(p.openTime), closeTime: time(p.closeTime) }) };
    }) };
  }
  if (!updateMasks.length) throw new Error('No hours supplied');
  return { updateMasks, patchPayload };
}
export function normalizeGbpWriteLocation(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const match = /^(?:accounts\/\d+\/)?locations\/(\d+)$/.exec(value.trim());
  return match ? 'locations/' + match[1] : null;
}
export function selectGbpWriteLocation(metadata: unknown): string | null {
  if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata)) return null;
  const m = metadata as Record<string, unknown>;
  if (!Array.isArray(m.locations) || !m.locations.length) return null;
  const locations = m.locations.map((value, index) => {
    const loc = value && typeof value === 'object' ? value as Record<string, unknown> : {};
    return { resource: normalizeGbpWriteLocation(loc.name), index: loc.index === undefined ? index : Number(loc.index) };
  });
  const selected = m.selectedLocationResource === undefined ? null : normalizeGbpWriteLocation(m.selectedLocationResource);
  if (m.selectedLocationResource !== undefined && !selected) return null;
  const hasIndex = m.selectedLocationIndex !== undefined && m.selectedLocationIndex !== null;
  const index = Number(m.selectedLocationIndex);
  const byIndex = hasIndex && Number.isInteger(index) ? locations.filter(loc => loc.index === index) : [];
  if (hasIndex && (byIndex.length !== 1 || !byIndex[0].resource || (selected && byIndex[0].resource !== selected))) return null;
  if (selected) return locations.filter(loc => loc.resource === selected).length === 1 ? selected : null;
  if (hasIndex) return byIndex[0].resource;
  return locations.length === 1 ? locations[0].resource : null;
}
export function isUsableGbpWriteGrant(input: {accessToken: unknown; scope: unknown; expiresAt: unknown}, now = Date.now()): boolean {
  const expiry = typeof input.expiresAt === 'string' ? Date.parse(input.expiresAt) : NaN;
  return typeof input.accessToken === 'string' && Boolean(input.accessToken.trim()) &&
    typeof input.scope === 'string' && input.scope.split(/[\s,]+/).includes('https://www.googleapis.com/auth/business.manage') &&
    Number.isFinite(expiry) && expiry > now + 60_000;
}
