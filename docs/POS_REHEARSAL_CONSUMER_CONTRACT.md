# POS consumer contract proposal — synthetic rehearsal only

Producer: POS PR #9 (aab6c7d), internal same-snapshot adapter. Consumer label: pos-candidate-snapshot-v1. This label is local to the parser and is not a negotiated HTTP version. Existing signed V1 handshake and 503 export diagnostics remain unchanged. No fetch, persistence, dashboard wiring, business records or new API routes are introduced.

Scope: valayapatty-namakkal; explicit IST date; INR integer paise. Gross posted product units are not net demand; refunds are separate financial events. Negative net collections/revenue/tax are valid on refund-only days. Inventory is current eligible raw balances with a date for eligibility, not historical balances, and movement rows aggregate daily deltas by item/type/unit. Finished movements are not sellable stock.

The strict offline parser rejects unknown fields (including customer/bill/lot fields), foreign outlet/date, authority claims, missing blockers, invalid units, duplicates, unsafe amounts and inconsistent totals. The synthetic fixture mirrors POS PR #9's checkout test. It is not evidence of actual transactions or interoperability in production. A shared end-to-end fixture generation and independently approved authoritative schema remain required.

Production gates: source ownership and completeness, full financial and inventory reconciliation, FIFO/FEFO history/order, backup and restore, cross-instance replay, signed live acceptance and protected review. Never ingest these fixtures into live dashboards or persist them as sales. The existing production probe continues to report authoritativeExportsVerified:false.

The rehearsal consumer delegates sales totals validation to the existing candidate aggregate validator so event-count bounds, discounted subtotal coverage, zero-bill amounts and refund-event consistency stay aligned.
