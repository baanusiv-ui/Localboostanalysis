/** Financial projection only. Inputs must be verified, same-period POS aggregates in integer paise.
 * COGS (account 5000) must be net of return reclassification to wastage (account 5100).
 * Operating expenses (6xxx excl 6600) must exclude COGS and wastage.
 * When `wastageCostPaise` is provided, it is deducted EXACTLY ONCE from operating profit
 * so return wastage is neither omitted nor double-counted.
 * Never substitute purchases, gross posted item totals or missing values.
 */
export type ProfitabilityInputs = {
  netRevenuePaise: number | null;
  netCogsPaise: number | null;
  operatingExpensesPaise: number | null;
  wastageCostPaise?: number | null;
  complete: boolean;
  fresh: boolean;
};
export function analyzeProfitability(input: ProfitabilityInputs) {
  const valid = (v: number | null | undefined): v is number => v != null && Number.isSafeInteger(v) && v >= 0;
  const {netRevenuePaise: revenue, netCogsPaise: cogs, operatingExpensesPaise: expenses} = input;
  const wastage = input.wastageCostPaise === undefined ? 0 : input.wastageCostPaise;
  const gross = input.complete && input.fresh && valid(revenue) && valid(cogs) ? revenue - cogs : null;
  const operating =
    gross !== null && valid(wastage) && valid(expenses) && Number.isSafeInteger(gross - wastage - expenses)
      ? gross - wastage - expenses
      : null;
  const margin = (value: number | null) => value !== null && valid(revenue) && revenue > 0 ? value / revenue * 100 : null;
  return {grossProfitPaise:gross, operatingProfitPaise:operating, grossMarginPct:margin(gross), operatingMarginPct:margin(operating)};
}
