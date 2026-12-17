# What the data has taught us (patterns behind the findings)

Last reviewed: 2026-12-01. Use these to decide where to look next.

1. **Serial numbers appear through three channels; all accepted by the QA owner (QA-004, QA-013, QA-033 closed).** Tags in the public feed (QA-004: EZPAWN >= 16,828 products, Max Pawn 1,388), the product page spec table (QA-013: EZPAWN 96% of products; QA-033: Max Pawn 1,388 pages) and `og:`/`twitter:description` meta tags (link previews).
2. **Max Pawn catalog data comes in batches with different quality.** 328 products published 9 Jun - 15 Sep 2026 have `undefined_` tags and no store tag (one import/mapping problem). Uncategorized products also get the wrong spec template ("Voltage" holding materials). Recently added items (awaiting manual review) are the best tagged.
3. **Filters depend on tags, and tag names are case-sensitive.** The KARAT filter reads only `Karat_`; 1,018 Max Pawn jewelry items use `karat_` and are invisible to it (QA-031). The STONE filter does read lowercase `stone_` (it lists Yes/No values from it), so case-sensitivity is facet-specific; lowercase `material_`, `store_`, `manufacturer_` also exist and are unverified. A product page can look perfect while the item is missing from filters.
4. **Two location controls disagree on EZPAWN** (header 1-100 mi, filter 10-60 mi; QA-003/QA-014).
5. **Quarter ring sizes do not fit the spec table** (184 rings show the nearest half size); designer rings mix EU and US sizes.
6. **SEO markup is risky on EZPAWN:** doubled product URLs (QA-001). (The placeholder 5-star rating, QA-002, was closed as not a bug: single-item inventory.)
7. **Theme leftovers:** production references the dev store (QA-007), unverified polyfill host (QA-008), a live test page on Max Pawn (QA-005), old promotion collections (QA-006).
8. **Healthy areas so far:** search relevance for common terms, sorting, filter counts, cart flows, price consistency (card = product page = cart), policy text stability.

## Where to look next (critical-issue hunting)
- Price sanity across the whole catalog: $0 or $1 prices, compare-at lower than price, discounts above 50%, Online Exclusive prices vs store prices.
- Sold or unavailable items still listed or still in collections; stock vs "Add to cart" state.
- Broken or missing product images (count per product, placeholder images).
- Store data: store cards, hours and phone numbers vs the store locator; items whose store tag has no matching store.
- Search "zero results" for real shopper terms (brands, misspellings, "14 karat", "rolex datejust").
- Duplicate listings (same title, photos, or serial on two products) and items listed on both stores.
- Mobile journeys (all E2E journeys currently run on desktop).

## 2026-12-02: QA-030 re-check (bug EC-361)
- No-category items are rising fast (Nov 2026: 154 of 248); 150 are luxury handbags, none on /collections/handbags. Collections are built from `Category_` tags.
- `undefined_` tags come from one window (created 9 Jun to 15 Sep 2026); 1,557 of 1,582 duplicate a correctly named tag on the same product.
- New malformed patterns: numeric tag names `9521401_...` to `9521405_...` (62 products) and merged tags such as `Category_Jewelry and SubCategory_Jewelry Accessories` (7).
- Vendor spelling is inconsistent (`LOUIS VUITTON`, `LOUISVUITTON`, `louis vuitton`): not reported yet, possible brand-filter split.
- Re-run with `scripts/qa030-bug-workbook.py`.

## 2026-12-02: brand spelling (QA-034)
- Brand is typed by hand: 44 brands have several spellings (246 products). Case differences are mostly merged by the filter; spacing, punctuation and typos are not (LOUISVUITTON, louis vutton, tiffany&Co, stella mc cartney).
- Brand ("designer") pages in the Designers menu miss 56 products: 20 explained by spelling, 36 with correct spelling (Celine 16 of 18, Saint Laurent 8 of 8 missing): brand-page rule worth checking.
- Re-run with `scripts/maxpawn-brand-spelling-scan.py`.

## 2026-12-02: price-sanity scan (EZPAWN 25,000 feed-capped, Max Pawn 3,456)
- No $0 or placeholder prices; no discounts over 70%.
- Real error found: Xbox One at $52,999 on EZPAWN (QA-035). Most other outliers are genuine (heavy gold chains, designer bags, a real Chevrolet car at $20,000.99 in "Vehicles").
- EZPAWN items without a brand use vendor "EZPAWN", so brand medians are meaningless there; category medians work better. Tune the outlier rule before automating it.
- "Was" price is usually equal to (EZPAWN) or 1 cent below (Max Pawn) the price; themes hide it, so no shopper impact. 10 EZPAWN items have a much lower "was" price (QA-036).

## 2026-12-03: third-party code review (QA-037..039)
- Both sites have a solid header baseline (HSTS, XFO DENY, nosniff, CSP upgrade-insecure). Risk sits in third-party scripts.
- EZPAWN carries leftovers: an inactive app script hosted on another store (QA-037), an unpinned unpkg script (QA-038),
  end-of-life AngularJS from ezpawn.com (QA-039), the polyfill tag (QA-008). Max Pawn uses known vendors only.
- Shopify app scripts (ScriptTag) stay after an app is disabled; review the list when apps are removed.

## 2026-12-17: EZPAWN page speed baseline
- Desktop is fast (main content 0.6-1.8 s). Phone on slow 4G is poor: main content 4.5-13 s on all pages except Cart (2 s).
- Pages weigh 2.2-3.5 MB with 210-280 requests on desktop: the biggest lever for phone speed.
- Search results: layout shift 0.47 desktop / 0.69 phone. Results area starts empty and grows when Wizzy loads; a placeholder grid hides most of it, but Google still counts it.
- This runner blocks tracking/chat scripts, so real shoppers are slower than these numbers.
