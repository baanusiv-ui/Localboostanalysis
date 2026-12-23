# Food Costing & Menu Engineering

Dedicated owner-MFA workspace using the existing POS exchange and unit-economics engine. Read-only. No new POS or Supabase permissions or database migration.

- Automatically loads approved POS gross item economics and BOM readiness. Historical FIFO per sold serving is displayed only when every reported sold unit for that item was costed; missing cost data is never zero. Gross posted sales may include taxes and refunds are not attributed. No live profitability assertion.
- Manual ingredient batch worksheet: same base units for purchase and use quantities, conservative paise rounding, owner-entered purchase prices, copy the total to the first scenario. Sellable yield accounts for wastage. Existing packaging, energy, water, contribution, food-cost target, pricing and menu matrix retained.
- Explicit local JSON plan export/import, not server/cloud storage. Imported drafts replace scenario rows, target and fixed costs; worksheet lines are not persisted. Do not share private cost files. No POS menu edits or prices published.
- Existing New Menu Lab is a local draft only. Actual FIFO recipe estimates from current lots, per-ingredient automatic rates, recipe-line projection, approved yield, saved cloud plans, refund-attributed net profitability and AI execution remain outstanding. Require a separately tested, narrow POS-owned projection and actual outlet records; never widen PBOS to the POS database or infer costs from BOM readiness.

Acceptance: all CI checks; hosted owner MFA, scoped exchange response, cost completeness and worksheet math; real POS data reconciliation. No paid upgrades.

The visible workspace rechecks the existing read-only exchange 15 minutes after a completed load. Overdue hidden tabs refresh on return. The check time differs from the publication time. Failed daily requests are flagged. No automatic recipe prices are inferred.
Refresh timers stop when the workspace is inactive or owner access is lost; controlled subviews and local drafts are preserved.
