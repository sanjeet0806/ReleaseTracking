# Security review: third-party code on EZPAWN [Shopify] and Max Pawn [Maxpawn] (2026-12-03)

Passive, read-only review (no attack testing). Six key pages per site (home, collection, product, cart, search, FAQ/contact)
loaded in Chromium; every script, frame and XHR request recorded with its host and how it was added; response headers,
script integrity attributes, http:// resources, exposed keys and dev references checked in the page source.

## Baseline (both sites, good)
HTTPS only; HSTS (max-age about 91 days); X-Frame-Options DENY; X-Content-Type-Options nosniff; CSP with
upgrade-insecure-requests, block-all-mixed-content, frame-ancestors 'none' (no script-src rule: Shopify default);
no http:// resources; no source maps; no private keys or admin tokens in the page source.

## QA-037 [Shopify] Leftover app script served from another company's Shopify store
- Shopify app script list (ScriptTag) on EZPAWN includes
  `https://today-a1.myshopify.com/cdn/shop/t/1/assets/day1month1year2024spz.js?...&shop=ezpawnretail.myshopify.com`
- File = "Super Pinch Zoom" app by GreatsHub (code links apps.shopify.com/super-pinch-zoom). 164 KB, obfuscated in parts,
  hosted as a theme file of a password-protected store (today-a1) that EZPAWN does not own. Last modified 2026-12-01.
- Loaded on the Cart page in the scan (Shopify loads app scripts after page load). The app looks inactive on EZPAWN
  (its settings variables are not defined, so the code exits at the first check), i.e. a leftover from a removed/disabled app.
- No integrity check: whatever that store's owner puts in the file runs on EZPAWN pages.

## QA-038 [Shopify] Unpinned script from unpkg.com (npm) on the home page
- `<script src="https://unpkg.com/@googlemaps/markerclusterer/dist/index.min.js">` in theme t/75 (store locator map).
- No version in the URL, so unpkg serves the newest published version; no integrity check. Any new release of the
  package, including a malicious one from a hijacked maintainer account, runs on EZPAWN automatically.

## QA-039 [Shopify] End-of-life AngularJS 1.8.0 (and a second jQuery) loaded from ezpawn.com on the home page
- `https://ezpawn.com/i/a/angular/angular.min.js` (AngularJS v1.8.0), `angular-route.min.js` (v1.8.0) and
  `https://ezpawn.com/i/a/jquery/dist/jquery.min.js` (v3.7.1), no integrity check. jQuery 3.5.1 from cdnjs is also loaded (with SRI).
- AngularJS reached end of life in Dec 2021 and gets no security fixes; 1.8.x has published vulnerabilities (ReDoS, sanitizer bypass).

## Needs review (not a defect by itself)
- Google Maps JavaScript API key in the page source of every EZPAWN page (normal for Maps; must be restricted to
  EZPAWN domains and the Maps APIs in Google Cloud). QA did not use or test the key. Value not copied here.
- Dev store references in the live theme: `devezpawn.myshopify.com` (no-image placeholder in the product card template)
  -> already QA-007.
- polyfill-fastly.net -> QA-008 / EC-366 (security review on the ticket: operated by Fastly).

## Max Pawn
Third-party scripts come from known vendors only: Google Tag Manager, Facebook, Microsoft Clarity, Bloomreach/Exponea,
Mailchimp (chimpstatic.com and the Mailchimp-owned s3.amazonaws.com/downloads.mailchimp.com form validator), Podium chat,
Bambuser, Awin affiliate (CloudFront), MaxAccess accessibility toolbar, an app embed on CloudFront (mf_embed), Swym, Wizzy.
No unverified hosts, no other-store assets, no end-of-life libraries found. Scripts have no integrity checks (normal for
vendor tags that change per release).
