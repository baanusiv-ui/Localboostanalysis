export function loyaltyBusinessDay(day, now = Date.now()) {
  if (typeof day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(day)) throw Error('Invalid loyalty day');
  const parsed = Date.parse(day + 'T00:00:00Z');
  const today = new Date(now + 330 * 60000).toISOString().slice(0, 10);
  if (!Number.isFinite(parsed) || new Date(parsed).toISOString().slice(0, 10) !== day || day >= today) throw Error('Invalid loyalty day');
  return day;
}
export function loyaltySelectedDay(day, now = Date.now()) {
  const valid = loyaltyBusinessDay(day, now);
  const today = new Date(now + 330 * 60000).toISOString().slice(0, 10);
  if (Date.parse(today) - Date.parse(valid) > 90 * 86400000) throw Error('Invalid loyalty day');
  return valid;
}
export function parseLoyaltySummary(row, now = Date.now()) {
  if (row === null) return null;
  const { businessDay, revision, members, redemptions, customers, returningCustomers } = row;
  loyaltyBusinessDay(businessDay, now);
  if (
    !Number.isSafeInteger(revision) || revision <= 0 ||
    ![members, redemptions, customers, returningCustomers].every((v) => Number.isSafeInteger(v) && v >= 0) ||
    returningCustomers > customers
  ) {
    throw Error('Invalid loyalty summary');
  }
  return { businessDay, revision, members, redemptions, customers, returningCustomers };
}
