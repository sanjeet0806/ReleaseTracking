# Vendored scripts

Fallback copies of third-party scripts the storefronts load from public CDNs.
They are served to the test browser **only when the real CDN request fails**
(for example a runner whose network blocks the CDN), so pages behave as they
do for shoppers. Each file is checked against its published SHA-256 before use.

| File | Replaces | Source | SHA-256 (SRI) |
|---|---|---|---|
| `jquery-3.5.1.min.js` | `https://cdnjs.cloudflare.com/ajax/libs/jquery/3.5.1/jquery.min.js` (EZPAWN theme) | npm `jquery@3.5.1` `dist/jquery.min.js`, MIT license | `sha256-9/aliU8dGd2tb6OSsuzixeV4y/faTqgFtohetphbbj0=` |

Without jQuery, EZPAWN's desktop product grid stays hidden (search and Store
Inventory collections show no products).
