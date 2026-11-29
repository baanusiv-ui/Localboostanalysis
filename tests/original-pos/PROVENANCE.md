# Original POS engine regression fixture

Source: `baanusiv-ui/paanagam-ai-pos` at `c29e923a4c6134b9fddd0bfacb7490b06ecf0606`.

The five original test files, engines, domain types, utilities, seed fixtures, SOP sync helper,
offline schema helper and Intelligence connection helper are copied without rewriting their
business behavior. They run with `npm run test:original-pos`. These are test fixtures, excluded
from application type checking and not imported by production entry points.

`src/services/firebase.ts` is a deliberately fail-closed test dependency boundary (`db = null`),
and `firebase-applet-config.json` uses a demo project. No original Firebase bootstrap is executed.
No source operational records, secrets, browser local records or databases were copied.
The fixture seed data stays in tests. Passing these tests preserves a reference for adaptation;
it does not mean the original modules are wired to the canonical backend.
