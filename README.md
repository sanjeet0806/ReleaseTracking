# Shopify QA framework

Config-driven QA checks for Shopify storefronts. Each site is one JSON file in
`sites/`; the same checks run against every site. Currently onboarded:
`shop.ezpawn.com` (`ezpawn`) and `maxpawn.com` (`maxpawn`).

Checks are read-only and send at most one request per second to each site.
Today they use the sites' HTML and Shopify's public JSON; checks that need a
real browser (filters, zip/radius search, visual snapshots, cart) come next,
once the sites' CDN and Wizzy hosts are reachable from the runner.

## Run

Requires Node 22+.

```sh
npm install
npm run test:smoke          # fast checks (~1 min)
npm run test:sanity         # smoke + sanity, the daily run (~3 min)
npm test                    # everything
npm run test:ezpawn         # one site (or: SITES=ezpawn npx playwright test)
```

Runs are started manually. To pause or stop a run, press `Ctrl+C`; the next run
starts fresh. `SEED=2026-10-21` repeats a given day's product sample.

Behind a proxy, set `HTTPS_PROXY` (and `NO_PROXY`); the framework passes it to
Playwright.

## Results

Each run writes to `reports/`:

| File | Contents |
|---|---|
| `findings-<run>.csv` | One row per finding, for triage (open in Excel) |
| `run-summary-<run>.json` | Test counts, flaky count, sample seed, coverage notes |
| `html/index.html` | Playwright report with every step (`npx playwright show-report reports/html`) |

Pass/fail rule: a check fails if anything is mismatched, null or blank;
otherwise it passes.

CSV columns: ID, Run ID, Site, Area, Title, Description, Evidence / URL, Steps
to reproduce, Expected, Actual, Suggested severity, Confidence, Suggested owner,
Found on, Test, Run outcome, Status, Decision (Jira / other), Notes.

- **ID** is stable: the same issue gets the same ID in every run, so it can be
  tracked across files. Repeated issues (for example, the same defect on 10
  sampled products) are grouped into one row with a count and example URLs.
- **Status** is `New`, `Flaky (passed on retry)`, or `Known open (QA-xxx)` for
  issues already logged and waiting on triage.
- **Area = Environment** means the site could not be reached (network, proxy,
  DNS); check the runner before raising a defect.
- Severity and owner are suggestions. The QA owner fills in **Decision**
  (Jira ticket or other follow-up).

## Content baselines

Pages with `"contentBaseline": true` are compared with approved text in
`baselines/<site>/<page>.txt`. A run never changes approved files. When text
is new or different, the run writes it to `baselines-proposed/<site>/` and
records a finding.

The header and footer link list of the home page is compared the same way
(`baselines/<site>/_navigation.txt`). A run removes a page's proposal once the
page matches its approved baseline again.

To approve: review the proposed file, copy it into `baselines/<site>/`, and
commit it. `.github/CODEOWNERS` requires the QA owner's review for changes to
`baselines/`. `npm run baselines:propose` proposes text for pages that have no
baseline yet (listed as `Known open (BASELINE-PENDING)` instead of failing);
a page whose approved text changed still fails.

## Release comparison (browser snapshots)

Today's production is the **baseline**. Each key page (plus sample product
pages) is opened in a real browser at desktop (1440 px) and mobile (iPhone 13)
size and recorded in `baselines/<site>/snapshots/`:

- `<page>-<viewport>.png`: full-page screenshot. Parts that change without a
  release (product cards, prices, rotating banners, sliders) are masked; see
  `snapshot.masks` in the site file.
- `<page>-<viewport>.json`: page record: status, title, meta, canonical,
  headings, button labels, header/footer links, forms, structured-data types,
  key components (visible / hidden / missing), console errors, failed requests,
  broken images and load time. Sample product pages use `{handle}` and
  `{product title}` placeholders so the template is compared, not the product.

Read-only: pages are opened and scrolled; nothing is clicked, typed or submitted.

```sh
# Capture (or recapture) the production baseline. Review the git diff, then commit to approve.
npm run baseline:capture                      # both sites
SITES=ezpawn npm run baseline:capture         # one site

# Compare a DEV / QA / STG build with the baseline (all checks, one site).
TARGET_URL=https://stg.example.com SITES=ezpawn npm run compare
```

Set `PW_CHROMIUM_PATH` to use a pre-installed Chromium.

Each difference becomes a findings row:

| Severity | Meaning |
|---|---|
| `High` | Likely defect: page no longer 200, link/button/form/component removed, new console errors or failed requests, broken images, canonical changed, new `noindex`. **Blocks acceptance.** |
| `Needs review` | Change to confirm as intended: visual difference, new or renamed headings and links, title/meta changes, slower load. |

**Accepting a build as the new baseline:** only when the comparison has no
`High` rows and every `Needs review` row is confirmed as intended. Then run
`npm run baseline:capture` (against production after release, or with
`TARGET_URL` for the accepted build) and commit; CODEOWNERS requires the QA
owner's review for `baselines/`.

Failures caused by the runner's network (for example a proxy blocking a
third-party host) are listed under `environmentBlockedHosts` and are never
compared.

## Shopper journeys (E2E)

`npm run test:e2e` drives a real browser through what a shopper does. Settings
(search terms, filter, selectors, zip code) are in `e2e` in each site file.

| Journey | What is checked |
|---|---|
| Search | Autocomplete opens while typing; results for each term (e.g. "diamond", "gold") show a count and complete cards (title, price, link); at least half the top titles contain the term; the first product opens and its title and price match the card |
| Sort | "Price: Low to High" and "High to Low" order the first 12 products correctly |
| Filter | Applying the first option of a filter gives exactly the count shown next to it; clearing it restores the total |
| Zip / radius (EZPAWN) | Zip 78701, radius 10 → 25 → 50 → 100 mi: store count never drops; Apply shows the zip and products; the search filter shows the chosen radius |
| Wishlist | Max Pawn (guest): heart on a search result saves the item, it appears in the wishlist panel, "Remove from list" removes it (wishlist left empty). EZPAWN: wishlist needs an account, so the heart must send a guest to sign in |
| Cart | Add an in-stock item; cart price equals product page price; item listed with an enabled Checkout button (never clicked); "+" on a one-of-a-kind item; remove empties the cart. The cart is always cleared at the end |

Approved on production: search, filters, sorting, zip/radius, wishlist, add to cart,
change quantity, remove. **Checkout, sign-up and contact/newsletter forms run
on non-prod only; no order is ever placed.**

## Blocked CDN scripts

Some runners block public CDNs. The storefronts need jQuery from cdnjs (without
it EZPAWN's desktop product grid stays hidden), so browser tests try the real
CDN first and fall back to a checksum-verified copy in `vendor/` only if that
fails. Each fallback is listed in the run summary's coverage notes. See
`vendor/README.md`.

## Onboard a new Shopify site

1. Copy `sites/maxpawn.json` to `sites/<id>.json` and set `id`, `name`,
   `baseUrl` (https://host, no trailing slash) and `environment`.
2. List `keyPages` (status, expected redirects, expected text, which pages get
   a content baseline) and `keyCollections`.
3. Set `catalog` (required fields and tags, currency, locale, and
   `priceInHtml: false` if the theme draws prices with JavaScript),
   `search.terms` (terms that always have matches) and `sampling`
   (`maxCatalogPage` = catalog size / 250, capped at 100).
4. Run `SITES=<id> npm run baselines:propose`, review and approve the
   baselines, then `SITES=<id> npm run test:sanity`.
5. Log known issues in `knownIssues` so they show as `Known open` until triaged.

The config is validated before any test runs; an invalid file stops the run
and writes one CSV row saying what is wrong.

## Layout

| Path | Purpose |
|---|---|
| `sites/` | One JSON config per site |
| `src/config/` | Config types and validation |
| `src/http/client.ts` | Throttled request client (one worker, 1 request/second per host) |
| `src/findings/` | Findings, grouping, CSV reporter |
| `src/shopify/` | Sitemap and catalog helpers |
| `src/content/` | Content baselines |
| `tests/` | Checks: health, catalog/product, content, search, helper unit tests |

## QA dashboard (EZShow)

`npm run dashboard` builds `reports/dashboard.html`: one self-contained page with
pass/fail, coverage by feature and open findings, for hosting on EZShow
(internal, EZCORP sign-in). Each test run writes `reports/results.json`; the
command saves it as `dashboard/runs/<run>.csv` and shows the latest result per
test across all saved runs, so a partial run (for example E2E only) does not
hide the others. Edit `dashboard/coverage.csv` (feature plan per site) and
`dashboard/findings.csv` (open findings) by hand as scope and triage change.

### Jira tracking

`dashboard/jira.csv` lists the tickets under epic EC-357 (refreshed from Jira
each working session). Ticket titles start with the site tag(s), then the finding ID:
`[Shopify]` = shop.ezpawn.com, `[Maxpawn]` = maxpawn.com, both when a ticket covers
both stores, e.g. `[Maxpawn][QA-032] ...`. A ticket is tied to a finding by its
`[QA-xxx]` tag; the dashboard shows each finding's ticket and status, and the
epic's progress. Evidence for individual findings is in `findings/evidence/<ID>/`.

### Out-of-scope decisions (QA owner)

| Date | Decision |
|---|---|
| 2026-12-01 | QA-019 (unnamed links, EZPAWN) closed as not a bug; axe rule `link-name` ignored for EZPAWN. |
| 2026-12-01 | Screen-reader (blind shopper) checks out of scope for now; accessibility checks cover zoom, contrast and keyboard only. QA-020, 021, 023-026, 028 deferred. |
| 2026-12-01 | Max Pawn tag `pendingtagsetup` is a deliberate marker for manual review in the tag portal; never checked or reported. |

### Coverage (breadth) vs checks (depth)

Feature coverage counts feature areas with at least one test (covered 1, partly
0.5, not applicable excluded). Depth is the number of distinct checks per
feature, listed in `dashboard/checks.csv` (sites: Shopify, Maxpawn or Both;
kind: Test or Scan). Add a row whenever a new check is built.
