# QA-030 / QA-031: impact on Max Pawn search filters (2026-12-01)

The product page "Overview" table is correct (it comes from the product's detail
fields). The defect is in the product **tags**, which the Wizzy search filters read.

## Proof on one product
Ring SKU 144020052472 (tags `undefined_14K (.585)`, `undefined_Diamond`):
searching its exact title shows filters PRICE, CATEGORIES (Jewelry), SUB CATEGORY
(Rings), MATERIAL (Gold), COLOR (Yellow), BRAND, and **no KARAT or STONE filter**.
A shopper filtering by 14K or Diamond does not see this ring.
Screenshot: search-filters-affected-ring.png.

## Whole jewelry catalog (1,236 items, Category_Jewelry)
| Karat tag | Items | Awaiting manual review (pendingtagsetup) | Not awaiting review |
|---|---|---|---|
| `Karat_...` (filterable) | 95 | 82 | 13 |
| only `undefined_...K` | 280 | 0 | 280 |
| none | 861 | 18 | 843 |

Only 54 jewelry items have a `Stone_` tag.
Examples with karat in the title but no karat tag: SKU 144020057491, 144020052311, 144020052312.

## Update (same day): the main cause is letter case
Re-checked by tag spelling. Of 1,240 jewelry items:

| Karat tag | Items | In KARAT filter? |
|---|---|---|
| `Karat_...` (capital K) | 100 | Yes (KARAT filter totals 10K 13 + 14K 54 + 18K 24 = 91) |
| `karat_...` (lowercase k) | **1,018** | **No** |
| none | 122 | No |

Live test: searching the 14k wedding set SKU 144020057491 (tag `karat_14K (.585)`) shows no
KARAT filter; searching the bangle SKU 144020057274 (tag `Karat_14K (.585)`) shows it.
Screenshots: karat-filter-lowercase-tag-not-shown.png, karat-filter-capital-tag-shown.png.

Stone: 1,179 jewelry items use `stone_` (lowercase), about 54 use `Stone_`, but the STONE filter does read the lowercase tag (it lists Yes/No values that only exist in `stone_`), so STONE is not affected.
Other lowercase names on jewelry: `material_` 1,132, `stonetype_` 841, `store_` 1,103,
`manufacturer_` 413, `quality_` 62. The earlier "no karat tag 861" figure only looked for the
capital spelling and is replaced by this table. The 280 items with `undefined_` tags also carry a
lowercase `karat_` tag.

## Filter applied on the Jewelry page (2026-12-01)
https://maxpawn.com/collections/jewelry, KARAT filter options: 10K (.417) (2), 14K (.585) (29),
18K (.750) (18). The Jewelry collection holds 559 14K items (30 tagged `Karat_14K`, 529 tagged
`karat_14K`). Ticking 14K returns 29 items: only the capital-K tags are counted.
Screenshot: karat-filter-14k-applied-jewelry-page.png.
