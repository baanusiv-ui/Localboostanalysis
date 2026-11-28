# Production original POS engines

Engines, domain interfaces and pure formatting utilities originate from
`baanusiv-ui/paanagam-ai-pos@c29e923a4c6134b9fddd0bfacb7490b06ecf0606`.
No seed data, Firebase bootstrap, global context or offline persistence implementation is included.
Canonical adapters validate authoritative catalog input and apply the original deterministic engines.
`src/components/pos/OriginalPosBilling.tsx` preserves the original component with an explicit typed
API binding in place of the global context. Business-record persistence uses the existing PBOS adapter.
