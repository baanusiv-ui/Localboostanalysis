const MAX = BigInt(Number.MAX_SAFE_INTEGER);
export const QUANTITY_SCALE = 10000n;
export function safeInteger(v: bigint): number {
  if (v > MAX || v < -MAX) throw new Error('Integer overflow');
  return Number(v);
}
export function requirePaise(v: number): bigint {
  if (!Number.isSafeInteger(v) || v < 0) throw new Error('Invalid integer paise');
  return BigInt(v);
}
export function decimalToScaled(v: number | string, places: number): bigint {
  if (!Number.isInteger(places) || places < 0 || places > 8) throw new Error('Invalid scale');
  const m = /^(\d+)(?:\.(\d+))?$/.exec(String(v).trim());
  if (!m || (m[2] || '').length > places) throw new Error('Invalid decimal precision');
  return BigInt(m[1]) * 10n ** BigInt(places) + BigInt((m[2] || '').padEnd(places, '0') || '0');
}
export function roundRatio(n: bigint, d: bigint): bigint {
  if (n < 0n || d <= 0n) throw new Error('Invalid ratio');
  return (n + d / 2n) / d;
}
export const rupeesToPaise = (v: number | string) => safeInteger(decimalToScaled(v, 2));
export const quantityToScaled = (v: number | string) => decimalToScaled(v, 4);
export function scaledToQuantity(v: bigint): number {
  if (v < 0n) throw new Error('Negative stock');
  return safeInteger(v) / Number(QUANTITY_SCALE);
}
export function calculateBatchCostPaise(q: number | string, cost: number | string): number {
  return safeInteger(roundRatio(quantityToScaled(q) * decimalToScaled(cost, 2), QUANTITY_SCALE));
}
export function sumPaise(values: readonly number[]): number {
  return safeInteger(values.reduce((s,v) => s + requirePaise(v), 0n));
}
export function splitGstPaise(totalTaxPaise: number) {
  const t = requirePaise(totalTaxPaise), c = t / 2n;
  return { totalTaxPaise, cgstPaise: safeInteger(c), sgstPaise: safeInteger(t-c) };
}
export function calculateExactGst(amountPaise: number, ratePercent: number | string, inclusive: boolean) {
  const a = requirePaise(amountPaise), r = decimalToScaled(ratePercent, 2);
  if (r > 2800n) throw new Error('Unsupported GST rate');
  const n = inclusive ? roundRatio(a*10000n,10000n+r) : a;
  const t = inclusive ? a-n : roundRatio(n*r,10000n);
  return { taxablePaise: safeInteger(n), grossPaise: safeInteger(n+t), ...splitGstPaise(safeInteger(t)) };
}
export function calculateRemainingBatchValue(remaining: bigint, original: bigint, value: number): number {
  if (original <= 0n || remaining < 0n || remaining > original) throw new Error('Invalid batch quantity');
  return safeInteger(roundRatio(remaining * requirePaise(value), original));
}
export function calculateConsumptionValue(p: {originalQuantityScaled: bigint; beforeQuantityScaled: bigint; consumedQuantityScaled: bigint; originalValuePaise: number}): number {
  if (p.consumedQuantityScaled <= 0n || p.consumedQuantityScaled > p.beforeQuantityScaled) throw new Error('Insufficient stock');
  return calculateRemainingBatchValue(p.beforeQuantityScaled,p.originalQuantityScaled,p.originalValuePaise) - calculateRemainingBatchValue(p.beforeQuantityScaled-p.consumedQuantityScaled,p.originalQuantityScaled,p.originalValuePaise);
}
