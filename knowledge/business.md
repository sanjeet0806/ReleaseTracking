# How the two storefronts work (business view)

Last reviewed: 2026-12-01. Facts marked *(inferred)* are QA's reading of the site, not confirmed by the business.

## Naming
- **[Shopify]** = EZPAWN Online Catalog, https://shop.ezpawn.com (QA owner's name for this store).
- **[Maxpawn]** = Max Pawn Luxury, https://maxpawn.com.
- Both are EZCORP brands on Shopify; QA tickets go to Jira project **EC (E-Commerce), "EC board"**, epic **EC-357**.

## EZPAWN Online Catalog ([Shopify])
- **What it is:** an online window into the inventory of physical EZPAWN stores plus an online-only range. Tagline "family of stores": EZPAWN, Value Pawn & Jewelry, USA Pawn, Cash Pawn, Easy Cash Pawn.
- **Two ways to buy** (shown as chips under the search bar):
  - **Online Exclusive** (`/collections/online-exclusives`): buy online, shipping included, Add to cart, discounts shown (e.g. 15-30% off, "Black Friday week" extra 10%). Not eligible for EZ+ Rewards points.
  - **Store Inventory** (`/collections/all`): one-of-a-kind items held at a specific store. Product page says "PURCHASE AT STORE ONLY", button **"I'm Interested"** (lead to the store), "Single-item inventory", store card with address/phone/hours/directions, FREE pickup, valid photo ID required at pickup, return within 1 day.
- **Layaway:** shown on product pages ("$X down + $5 layaway fee - 3-month layaway"; "up to 10 months to pay", 10% down plus fee). Take-today lease options via third parties.
- **Location matters:** header "Set zip" panel (radius 1-100 mi, default 25) and a "Shop By Locations" search filter (10-60 mi, default 35). Zip 78701 (Austin): 9 stores within 10 mi, 15 within 50, 62 within 100. Search results filter by store ("Location" facet, e.g. "Austin 8409 N Lamar Blvd (940)").
- **Catalog size:** more than 25,000 products (the public feed caps at 25,000). Big categories: Accessories & Shoes, Power Tools, Video Games, Audio & Headphones, Handbags, Computers & Tablets, TVs.
- **Accounts:** new Shopify customer accounts (one-time code by email). Wishlist (Swym) requires sign-in.
- **EZ+ Rewards:** in-store loyalty; online-exclusive purchases do not earn or redeem points.
- **Sell to us:** "Got something to sell? Get an instant offer in 60 seconds" banner on home.

## Max Pawn Luxury ([Maxpawn])
- **What it is:** a luxury resale store (pre-owned designer handbags, jewelry, watches, accessories, art & collectibles, instruments, electronics). About **3,400 products**, all live items in stock.
- **Stores (footer):** 6040 W. Sahara Ave, 4050 S. Decatur Blvd, 6410 S. Durango Dr (Las Vegas, NV); 1452 Washington Ave (Miami Beach, FL). Product tags `Store_11901`, `Store_14401`, `Store_14402`, `Store_14403` *(store-id-to-address mapping not confirmed)*.
- **Trust:** Entrupy authentication (certificate shown in photos, "Entrupy #" in descriptions), Authenticity page (Entrupy, Authentic Detective, diamond testers).
- **10x10x10 Layaway** page; Shop Pay ("Buy with shop") on product pages; guest wishlist (Swym); Podium "Text us" chat; Bambuser live shopping; mailing list (Mailchimp).
- **Product titles** end with an internal item code (e.g. `Eb0826lxxzde`); SKU like `144020052472` (first digits look like the store id, e.g. 14402) *(inferred)*.
- **Jewelry** dominates the catalog (1,236 items); handbags ~1,170.

## Who the shoppers are
- QA owner decision (2026-12-01): **screen-reader (blind) shoppers are not a target audience for now**. Zoom, contrast and keyboard access still matter.
- Mobile shoppers are a large share (pawn and resale browsing is phone-first *(inferred)*); journeys should be checked on mobile too.
