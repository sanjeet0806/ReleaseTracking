# Rules and decisions from the QA owner

Newest first. These override defaults. Add every new decision here with its date.

| Date | Decision |
|---|---|
| 2026-12-01 | Serial numbers are acceptable everywhere they appear (public feed QA-004, product page and link previews QA-013/QA-033): all closed. Do not report serial exposure again; the catalog test no longer flags `Serial#` tags. Still never copy serial values into QA files. |
| 2026-12-01 | Jira titles start with site tags: `[Shopify]` (shop.ezpawn.com), `[Maxpawn]` (maxpawn.com), both when a ticket covers both, then `[QA-xxx]`. |
| 2026-12-17 | Page speed tests for shop.ezpawn.com only (6 pages, desktop + simulated phone on slow 4G, median of 3). Pass/fail = regression vs baselines/ezpawn/performance.json (today's production). Added to the daily check. No load testing on production (needs Shopify approval and a non-prod store). |
| 2026-12-11 | Daily check moved to a dedicated session with the repo attached (scheduled task trig_01FiEdqFc7sxCobgjmrkAAop, session session_01CUBX7b88f1JPeHttd1jzhQ), because the old task (trig_015eQ2x1jhMhZ4DPivJ9nz2B, now disabled) could not push and had no Teams webhook. Price checks made independent (no serial mode). |
| 2026-12-04 | Daily results are posted to the Teams group "EZPAWN E-Commerce Delivery" via a Workflows webhook (`npm run notify:teams`). The webhook URL is a secret: `TEAMS_WEBHOOK_URL` in the environment or a git-ignored `.env`, never in the repo. Message = counts, test names, finding titles; security as a count only. |
| 2026-12-02 | QA-036 ("was" price lower than or equal to the current price) closed: not a bug. Do not report "was" price checks again. |
| 2026-12-02 | QA-002 (EZPAWN placeholder 5-star rating) closed: not a bug per QA owner, because every item is single inventory. Do not report it again. |
| 2026-12-01 | Max Pawn tag `pendingtagsetup` is intentional (manual review in the tag portal). Never check or report it. |
| 2026-12-01 | Screen-reader (blind shopper) checks are out of scope for now; accessibility covers zoom, contrast, keyboard. QA-020, 021, 023-026, 028 deferred. |
| 2026-12-01 | QA-019 (unnamed links, EZPAWN) closed: not a bug. |
| 2026-12-01 | Role: **senior QA identifies and reports only**. Never fix site issues, settings or dependencies. Maintaining the test code is allowed (say so when done). |
| 2026-12-01 | Report each issue with: ID, severity (suggested), where, what, steps, expected vs actual, evidence, and a blank "your decision". |
| 2026-12-01 | Daily production smoke check at 6:34 AM Central, no alerts; results saved to `dashboard/runs/`. Price sanity tests (`@price`) added to it on 2026-12-02. |
| 2026-12-01 | Testing runs on production for now (temporary). STG/QA URLs will be shared later; production stays the baseline. |
| 2026-12-01 | Allowed on production: browse, search, filters, sorting, zip/radius, wishlist (guest), add to cart / change quantity / remove. **Never** checkout, orders, sign-up or form submissions on production. Checkout and contact/newsletter forms: non-prod only. |
| 2026-11-30 | Baseline = today's production. A STG/QA/DEV build is compared with it; accepted changes become the new baseline only if bug-free. |

## Always
- Never copy serial-number values into any file, report, ticket or chat (count only).
- Keep personal data out of test data; no personal mailboxes for test accounts.
- Dashboard: https://ezshow.app/sanjeet_tiwari/shopify-maxpawn-qa (owner-only until the QA owner adds people). Rebuild with `npm run dashboard`.
- Legal-sensitive items (accessibility with demand letter in EC-149): point to legal@ezcorp.com.
