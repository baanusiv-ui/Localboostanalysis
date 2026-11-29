# Production original POS engines

Engines, domain interfaces and pure formatting utilities originate from
`baanusiv-ui/paanagam-ai-pos@c29e923a4c6134b9fddd0bfacb7490b06ecf0606`.
No seed data, Firebase bootstrap, global context or offline persistence implementation is included.
Canonical adapters validate authoritative catalog input and apply the original deterministic engines.
`src/components/pos/OriginalPosBilling.tsx` preserves the original component with an explicit typed
API binding in place of the global context. Business-record persistence uses the existing PBOS adapter.
Phase 2 shift accounting extends the chart with verified cash overages (4900) and administrative
expenses (6700); the original arithmetic engines remain unchanged. Blind counts and imprest math
use the original shift engine with canonical transaction and permission boundaries.
Zero-total promotion invoices post inventory COGS independently of monetary revenue; their returns
restore inventory or move cost to wastage. Positive-price arithmetic continues through the original
pricing engine and the integrated exact-money corrections.
