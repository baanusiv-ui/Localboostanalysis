/**
 * Formats an integer amount in paise as INR currency.
 */
export function formatPaiseToInr(paise: number): string {
  if (!Number.isInteger(paise)) {
    throw new Error('Monetary amounts must be stored and formatted as integer paise.');
  }
  const rupees = paise / 100;
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(rupees);
}
