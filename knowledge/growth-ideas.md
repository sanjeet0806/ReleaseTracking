# Ideas that could increase sales (QA perspective, evidence-based)

These are suggestions for the business to weigh, each tied to something QA measured. Status: proposed (none decided). Estimates are directional, not forecasts.

## Make inventory findable (fastest wins)
1. **Fix jewelry tags so filters work** (QA-031). 1,141 of 1,236 Max Pawn jewelry items are invisible to the KARAT filter and most to STONE. Shoppers who filter "14K diamond" see a fraction of the stock. Fixing the tag mapping exposes ~10x more items to filtering shoppers.
2. **Put the 249 uncategorized Max Pawn items into categories** (QA-030): about 120 are designer bags missing from the Handbags page entirely.
3. **Ring size you can trust** (QA-032): show quarter sizes and "EU 62 / US 10" on designer rings; add a ring-size filter. Wrong-size fear is a classic reason not to buy jewelry online.

## Trust (luxury and pre-owned buyers need it)
4. **Add a visible "Entrupy authenticated" badge** on search cards and product pages (Max Pawn). Showing serials is accepted by the business; a badge turns authentication into a selling point beyond the photos.
5. **One spelling per brand** (QA-034): a picklist instead of free text puts every Louis Vuitton, Celine and Saint Laurent item on its designer page and in one filter option.

## Reduce friction
6. **Guest wishlist on EZPAWN** (Max Pawn already has it): today a guest tapping the heart is sent to sign in, which loses many casual browsers. Saved items can feed "price drop" or "still available" emails (Exponea is already on both sites).
7. **One radius control on EZPAWN** (QA-003/QA-014): the header (up to 100 mi) and filter (max 60 mi) disagree; show "N items within X miles of 78701" so shoppers see how much is near them.
8. **Make "I'm Interested" count:** for store-only items, confirm what happens after the tap (store call-back time, hold for 24 h?) and show it on the button; track interest-to-visit conversion per store.

## Cross-brand and merchandising
9. **Show Max Pawn luxury items to EZPAWN shoppers searching luxury brands** (EZPAWN already lists 1,688 handbags) and vice versa for everyday categories. One EZCORP family, one bigger shelf.
10. **Retire stale promotions** (QA-006) and refresh with event-led drops (Bambuser live shopping is already installed on Max Pawn).

## Speed and reach
11. **Lighter pages** (QA-011: 425-950 KB of HTML before images) for faster mobile loads.
12. **Fix SEO basics** (QA-001 doubled URLs) so product pages rank and share cleanly.

## Unique angle for EZCORP
- **"Near you, today" commerce:** EZPAWN's real advantage is thousands of one-of-a-kind items within driving distance. Lead with location everywhere (default zip from browser, "available at a store 4 mi away", same-day pickup) rather than competing with generic marketplaces on shipping.
- **Authenticity as a product:** Max Pawn can make Entrupy verification a visible, filterable feature ("Authenticated" filter), which few resale competitors surface at listing level.
