/** Financial projection only. Inputs must be verified, same-period POS aggregates in integer paise.
 * COGS must be net of attributable returns; operating expenses exclude COGS.
 * Never substitute purchases, gross posted item totals or missing values.
 */
export type ProfitabilityInputs = {
  netRevenuePaise: number | null;
  netCogsPaise: number | null;
  operatingExpensesPaise: number | null;
  complete: boolean;
  fresh: boolean;
};
export function analyzeProfitability(input: ProfitabilityInputs) {
  const valid = (v: number | null): v is number => v !== null && Number.isSafeInteger(v) && v >= 0;
  const {netRevenuePaise: revenue, netCogsPaise: cogs, operatingExpensesPaise: expenses} = input;
  const gross = input.complete && input.fresh && valid(revenue) && valid(cogs) ? revenue - cogs : null;
  const operating = gross !== null && valid(expenses) && Number.isSafeInteger(gross - expenses) ? gross - expenses : null;
  const margin = (value: number | null) => value !== null && valid(revenue) && revenue > 0 ? value / revenue * 100 : null;
  return {grossProfitPaise:gross, operatingProfitPaise:operating, grossMarginPct:margin(gross), operatingMarginPct:margin(operating)};
}
