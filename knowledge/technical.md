# How the storefronts are built (technical view)

Last reviewed: 2026-12-01.

## Platform and apps
| | EZPAWN [Shopify] | Max Pawn [Maxpawn] |
|---|---|---|
| Theme | Warehouse (`warehouse--v1` body class), heavily customised (`ez-*` classes) | Prestige v4 |
| Search, filters, autocomplete | Wizzy (`/pages/search?q=`), also Shopify `/search` | Wizzy (`/pages/search?q=`), also Shopify `/search` |
| Wishlist | Swym, **sign-in required** (guest is sent to Shopify account login) | Swym, **guest wishlist works** (heart, panel, "Remove from list" two-step) |
| Accounts | New Shopify customer accounts (`shopify.com/36560601132/account`, email code) | Classic `/account/login` (email + password) |
| Other scripts | jQuery 3.5.1 from cdnjs (**required**: without it the desktop product grid stays hidden), Google Maps (store locator), Exponea/Bloomreach, Clarity, Lucky Orange, Speedien, Avada SEO, hCaptcha, polyfill-fastly.net (QA-008; operated by Fastly per security review 2026-12-02, not needed by modern browsers) | lazysizes (`Image--lazyLoad`), Podium chat, Bambuser, Mailchimp, Exponea, Clarity, Facebook, Bing, Pinterest, GTM |
| Location API | `nv0lfbt1zk.execute-api.us-east-1.amazonaws.com/geocode?zip=&radius=` | none |

## Product data model (what drives what)
- **Tags are `Name_Value` pairs** and drive Wizzy filters and collections: `Category_`, `Store_`, `Karat_`, `Material Type_`, `Stone_`, `Color_`, `Style_`, `Manufacturer_`, `Model Number_`, `Serial#_`, plus EZPAWN `state_`, `city_`.
  - **The KARAT filter is case-sensitive:** `Karat_14K` is filterable, `karat_14K` is not (verified 2026-12-01, bug EC-360). The STONE filter does read lowercase `stone_`. Check each facet separately.
  - A wrong name breaks filtering: `undefined_14K` instead of `Karat_14K` hides the item from the KARAT filter (QA-031); no `Category_` hides it from category pages (QA-030).
- **Spec table** (what shoppers read on the product page) lives inside the product description (`body_html`): Max Pawn `<table class="tblSpecs">`, EZPAWN "Item Details". It is separate from tags; the page can be right while tags are wrong (and vice versa).
- **Meta tags:** `og:description` and `twitter:description` are built from the description, so anything in the spec table (including Serial#) appears in social and search previews.
- **`pendingtagsetup`** (Max Pawn): deliberate marker for manual review in the tag portal. **Never check or report it.**
- Public, read-only data sources used by QA: `/products.json?limit=250&page=N` (max 100 pages = 25,000 products), `/collections/<handle>/products.json`, `/products/<handle>.js`, `/cart.js`, sitemaps.

## Things that make tests flaky (and how the suite handles them)
| Cause | Handling |
|---|---|
| cdnjs blocked on some runners | `src/browser/vendor.ts` serves a checksum-verified jQuery only if the CDN fails |
| Wizzy rewrites URLs with per-visit tokens | compare paths by path + `q` only |
| Rotating hero slideshows (EZPAWN `ez-home-hero`, Max Pawn `Slideshow__Carousel`) and announcement bars | masked in screenshots |
| Lazy images (lazysizes) | all lazy images unveiled before capture |
| Infinite scroll on search grids | search-result pages compared above the fold |
| Max Pawn typewriter search placeholder | search inputs masked |
| Intermittent console errors (favicon 404, `loadSecondaryStyles`) | compared site-wide, not per page |
