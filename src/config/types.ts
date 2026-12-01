/** One onboarded Shopify storefront. Each site is a JSON file in sites/. */
export interface SiteConfig {
  id: string;
  name: string;
  baseUrl: string;
  environment: 'production' | 'staging';
  features: {
    zipRadiusSearch: boolean;
    fulfillment: Array<'shipping' | 'pickup'>;
    searchApp: string;
  };
  keyPages: KeyPage[];
  keyCollections: string[];
  sampling: {
    /** Products checked per run, picked from the public catalog. */
    productsPerRun: number;
    /** Shopify serves /products.json pages 1-100 only. */
    maxCatalogPage: number;
    /** Optional rotating sample of store or location pages. */
    storePages?: { pattern: string; perRun: number };
  };
  catalog: {
    /** Product fields that must be non-blank. */
    requiredProductFields: ProductField[];
    /** Each product must carry at least one tag with each prefix, e.g. "Store_". */
    requiredTagPrefixes: string[];
    /** Tag prefixes that must not appear in public product data, e.g. "Serial#". Matched ignoring case and spaces. */
    forbiddenTagPrefixes: string[];
    /** ISO currency and locale used to format prices, e.g. USD / en-US. */
    currency: string;
    locale: string;
    /** false for themes that render the price with JavaScript (skips the price-in-HTML check). */
    priceInHtml: boolean;
  };
  structuredData: {
    /** false = flag aggregateRating/review markup on product pages. */
    allowRatings: boolean;
  };
  search: {
    /** Brand or category terms that should always have matches. */
    terms: string[];
    noResultTerm: string;
    /** Misspelled terms and the word the suggestions must still contain. */
    misspellings?: Array<{ term: string; expect: string }>;
  };
  /**
   * Open, untriaged issues: a finding whose title contains `match` is written as
   * a "Known open (<id>)" row and does not fail the run. Remove once triaged.
   */
  knownIssues?: Array<{ match: string; id: string }>;
  /**
   * Regexes (case-insensitive) removed from page text before comparing it with
   * the baseline, for parts that change on purpose (dates, counters).
   */
  contentMasks?: string[];
  /**
   * Accessibility (axe) rules the QA owner has accepted for this site; they are
   * left out of the comparison and reported once per run as ignored.
   */
  a11yIgnoreRules?: Array<{ rule: string; reason: string }>;
  /** Browser snapshots compared with the production baseline (tests/snapshot.spec.ts). */
  snapshot?: SnapshotConfig;
  /** Interactive journeys (tests/e2e.spec.ts). */
  e2e?: E2EConfig;
  /** Regexes (case-insensitive) for page handles that look like leftovers. */
  leftoverPagePatterns: string[];
  /** Page handles that match a leftover pattern but are legitimate. */
  leftoverPageAllow?: string[];
  run: {
    minRequestIntervalMs: number;
    userAgent: string;
    /** A page slower than this (server response, not full load) is a finding. */
    maxResponseMs: number;
  };
}

export interface KeyPage {
  name: string;
  path: string;
  /** Defaults to 200. */
  expectStatus?: number;
  /** For an expected redirect: the path it must land on. */
  expectRedirectTo?: string;
  /** Compare the page's text with an approved baseline. */
  contentBaseline?: boolean;
  /**
   * ID of an open, untriaged finding about this page (e.g. "QA-009"). The check
   * still runs and writes a "Known open" row each run until the ID is removed.
   */
  knownFinding?: string;
  /** Text that must appear on the page (header, footer or body), e.g. nav labels. */
  expectText?: string[];
}

export type ProductField = 'title' | 'handle' | 'vendor' | 'product_type' | 'body_html' | 'images' | 'price' | 'sku';

/**
 * Rendered-page snapshots. Every keyPage that answers 200 is captured at each
 * viewport, plus one sample product page per entry in `productSamples`.
 */
export interface SnapshotConfig {
  /**
   * CSS selectors for parts that change without a release (product cards,
   * prices, rotating banners). Masked in screenshots and left out of the
   * page-structure record.
   */
  masks: string[];
  /** Named page components; the record notes whether each is present and visible. */
  components: Record<string, string>;
  /**
   * Product pages to capture. `collection` picks the first product of that
   * collection on the site under test, so the template is compared even when
   * the catalog differs between environments.
   */
  productSamples: Array<{ name: string; collection: string }>;
}

/**
 * Interactive journeys (tests/e2e.spec.ts). Allowed on production: search,
 * filters, sorting, zip/radius, add to cart / update / remove. Never checkout,
 * orders or form submissions.
 */
export interface E2EConfig {
  /** Terms typed into the search box; each must return results. */
  searchTerms: string[];
  /** Term used for the sorting and filter journeys. */
  sortTerm: string;
  /** Facet heading (as shown) whose first option is applied in the filter journey. */
  filterFacet: string;
  selectors: {
    searchInput: string;
    autocomplete: string;
    resultCard: string;
    cardTitle: string;
    cardPrice: string;
    productTitle: string;
  };
  location?: {
    zip: string;
    /** Radii set in order on the slider; the store count must not go down. */
    radii: number[];
    trigger: string;
    input: string;
    slider: string;
    radiusValue: string;
    storeCountText: string;
    apply: string;
    chip: string;
    /** Radius control of the search filter (label and slider), compared with the chosen radius. */
    filterRadius?: { label: string; slider: string };
  };
  /**
   * Wishlist. "guest": a shopper can save items without signing in (add, see in the
   * wishlist panel, remove). "sign-in": saving sends a guest to sign in.
   */
  wishlist?: {
    mode: 'guest' | 'sign-in';
    /** Heart on a search result card. */
    heart: string;
    /** Header icon that opens the wishlist panel (guest mode). */
    headerIcon?: string;
    /** Item row inside the wishlist panel (guest mode). */
    panelItem?: string;
    /** Remove control inside the wishlist panel (guest mode). */
    panelRemove?: string;
    /** Text of the menu item to confirm removal, when the remove control opens a menu. */
    panelRemoveConfirmText?: string;
  };
  cart: {
    /** Collection to pick an available product from. */
    collection: string;
    addToCart: string;
    productPrice: string;
    cartLine: string;
    /** "+" control, if the cart allows changing quantity. */
    increase?: string;
    remove: string;
    checkout: string;
  };
}
