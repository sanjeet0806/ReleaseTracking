# QA-008 [Shopify]: third-party polyfill script on every EZPAWN page (re-checked 2026-12-02)

Theme `t/75` loads, in the page head right after `lazysizes.min.js`:

    <script src="//polyfill-fastly.net/v3/polyfill.min.js?unknown=polyfill&features=fetch,...,IntersectionObserverEntry" defer></script>

- Present on Home, Cart, Jewelry collection and FAQ (every page checked). Not present on Max Pawn.
- No `integrity` attribute (the file is generated per browser, so it cannot have one).
- The host is not Shopify and not EZPAWN. Its name looks like Fastly's public polyfill mirror, but QA could not confirm who owns it. The QA runner's network blocks the host, so the script content could not be inspected.
- Background: in June 2024 the polyfill.io domain changed owner and served malicious code to sites that loaded it (widely reported). Any script loaded this way runs with full access to the page, including the cart.
- Checkout runs on Shopify-hosted pages (not the theme), so this tag is not on the checkout pages.
- The listed features (fetch, classList, Object.assign, IntersectionObserver ...) are built into all current browsers.

## Security review (2026-12-02, on EC-366)
The host is operated by Fastly (official polyfill.io replacement announced Feb 2024; shared certificate with polyfill-fastly.io issued by Fastly's CA; Fastly DNS). It serves the standard open-source polyfill v3.111.0, identical to polyfill-fastly.io, with no signs of the 2024 attack. Severity lowered to Low on 2026-12-03; removing the tag in a normal theme release is still recommended.
