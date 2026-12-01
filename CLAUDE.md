# QA automation for EZPAWN [Shopify] and Max Pawn [Maxpawn]

Read `knowledge/README.md` first: it is the project memory (business, technical, decisions, insights, growth ideas). Update it at the end of each session.

## Non-negotiables
- Role: senior QA. **Identify and report issues only**; do not fix the sites, their settings or dependencies. Maintaining test code is fine (say so).
- Production actions allowed: browse, search, filters, sorting, zip/radius, guest wishlist, add to cart / quantity / remove. Never checkout, orders, sign-up or form submissions on production (those are non-prod only).
- Never copy serial-number values anywhere (count only). Keep personal data out of test data.
- Out of scope: screen-reader checks; Max Pawn tag `pendingtagsetup`; QA-019. See `knowledge/decisions.md`.
- Jira: project EC, epic EC-357, titles `[Shopify]` / `[Maxpawn]` then `[QA-xxx]`.
- Report format: ID, suggested severity, where, what, steps, expected vs actual, evidence, blank decision.

## Commands
- `npm run test:smoke`, `npm run test:sanity`, `npm run test:e2e`, `npm run test:a11y`, `npm test`
- `TARGET_URL=https://... SITES=ezpawn npm run compare` to compare a build with the production baseline
- `npm run dashboard` to rebuild the QA dashboard (`reports/dashboard.html`, published on EZShow)
- Catalog scans: `scripts/maxpawn-spec-table-scan.py`, `scripts/qa030-export-maxpawn-tags.py`, `scripts/maxpawn-findings-workbook.py`
- Set `PW_CHROMIUM_PATH` to use a pre-installed Chromium.
