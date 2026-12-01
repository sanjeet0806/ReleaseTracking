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
