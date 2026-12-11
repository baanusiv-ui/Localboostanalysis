# Paanagam Business Intelligence / Localboostanalysis — DESIGN SYSTEM

> Documentation baseline, 2026-12-09. Inspected main at `fe9c42c38b8cc3f05d6457bed5ba9e25d9397ab6`. Descriptions are repository observations and target rules, not production certification. Unverified implementation details remain open.

## Existing visual tokens
`src/index.css`: ivory #FFF8E7, mustard #D6A437, walnut #3B261C, terracotta #C66A32; dark surface tokens, Plus Jakarta Sans headings, DM Sans body, JetBrains Mono.

## Required interaction conventions
Reuse components and token definitions. Keep readable type and contrast, visible focus, semantic labels, keyboard access, responsive layouts, clear loading/empty/error/success/disabled states. Use text and icons, not color alone. Preserve localized text and avoid clipping. Exact component sizing and breakpoints are determined by existing CSS; audit before introducing new tokens.
