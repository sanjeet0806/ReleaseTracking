import { TestInfo } from '@playwright/test';
import { test } from '../src/fixtures';
import { verify } from '../src/findings/finding';
import { CatalogProduct, catalogPage, catalogPagePath } from '../src/shopify/catalog';
import { SiteClient } from '../src/http/client';

/**
 * Price sanity: every item for sale in the public catalog feed (/products.json, all pages Shopify
 * serves: at most 100 x 250 = 25,000 products) must have a real price.
 *
 *   1. price present and above $0
 *   2. price not a placeholder ($1.00 or less)
 *   3. discount not over 70% (compare-at "was" price vs price)
 *
 * One fetch of the whole feed is shared by the three tests (serial mode = same worker).
 * The feed is read at the site's request interval (1 per second), so EZPAWN takes about 2 minutes.
 */
const PLACEHOLDER_MAX = 1.0;
const MAX_DISCOUNT = 0.7;
const MAX_PAGES = 100;
const EXAMPLES = 10;

interface PricedItem { sku: string; title: string; url: string; price: number | null; was: number | null }

const feedCache = new Map<string, Promise<{ items: PricedItem[]; products: number; capped: boolean }>>();

function readFeed(client: SiteClient): Promise<{ items: PricedItem[]; products: number; capped: boolean }> {
  const key = client.site.id;
  let hit = feedCache.get(key);
  if (!hit) {
    hit = (async () => {
      const products: CatalogProduct[] = [];
      let page = 1;
      for (; page <= MAX_PAGES; page++) {
        const batch = await catalogPage(client, page);
        if (!batch.length) break;
        products.push(...batch);
      }
      const items: PricedItem[] = [];
      for (const p of products) {
        for (const v of p.variants) {
          if (!v.available) continue;
          const price = v.price === '' || v.price === null || v.price === undefined ? null : Number(v.price);
          const wasRaw = v.compare_at_price;
          const was = wasRaw === null || wasRaw === undefined || wasRaw === '' || Number(wasRaw) === 0 ? null : Number(wasRaw);
          items.push({ sku: v.sku ?? '', title: p.title, url: client.url(`/products/${encodeURIComponent(p.handle)}`), price, was });
        }
      }
      return { items, products: products.length, capped: page > MAX_PAGES };
    })();
    feedCache.set(key, hit);
    hit.catch(() => feedCache.delete(key));
  }
  return hit;
}

const money = (n: number | null): string => (n === null || Number.isNaN(n) ? 'missing' : `$${n.toFixed(2)}`);

test.describe('price sanity', () => {
  test.describe.configure({ mode: 'serial' });
  test.setTimeout(600_000);

  async function check(
    ti: TestInfo,
    client: SiteClient,
    name: string,
    bad: (i: PricedItem) => boolean,
    describe: (i: PricedItem) => string,
    finding: { title: string; expected: string; severity: 'High' | 'Medium' },
  ): Promise<void> {
    const { items, products, capped } = await readFeed(client);
    ti.annotations.push({
      type: 'coverage',
      description: `${name}: ${items.length} items for sale checked from ${products} products in the public feed${capped ? ' (feed capped at 25,000 products by Shopify)' : ''}.`,
    });
    verify(ti, items.length > 0, {
      area: 'Pricing', url: client.url(catalogPagePath(1)), severity: 'High', owner: 'QA',
      title: 'Price sanity: no items for sale found in the catalog feed', expected: 'At least 1 item for sale', actual: '0 items',
    });
    const hits = items.filter(bad);
    verify(ti, hits.length === 0, {
      area: 'Pricing', severity: finding.severity, owner: 'Ecommerce dev / catalog',
      title: finding.title, expected: finding.expected,
      url: hits.slice(0, 3).map((h) => h.url).join(' '),
      actual: `${hits.length} of ${items.length} items for sale. Examples: ${hits.slice(0, EXAMPLES).map((h) => `${h.sku || '(no SKU)'} ${h.title}: ${describe(h)}`).join(' | ')}`,
      steps: `Read ${client.url('/products.json?limit=250&page=1')} and following pages; check every available variant.`,
    });
  }

  test('every item for sale has a price above $0 @sanity @price', async ({ client }, ti) => {
    await check(ti, client, 'Missing or $0 price', (i) => i.price === null || Number.isNaN(i.price) || i.price <= 0,
      (i) => money(i.price),
      { title: 'Item for sale with a missing or $0 price', expected: 'Every item for sale has a price above $0', severity: 'High' });
  });

  test('no item for sale has a placeholder price ($1 or less) @sanity @price', async ({ client }, ti) => {
    await check(ti, client, 'Placeholder price', (i) => i.price !== null && i.price > 0 && i.price <= PLACEHOLDER_MAX,
      (i) => money(i.price),
      { title: 'Item for sale with a placeholder price ($1 or less)', expected: 'No item for sale priced at $1.00 or less', severity: 'High' });
  });

  test('no item for sale is discounted more than 70% @sanity @price', async ({ client }, ti) => {
    await check(ti, client, 'Discount over 70%',
      (i) => i.price !== null && i.was !== null && i.was > i.price && (i.was - i.price) / i.was > MAX_DISCOUNT,
      (i) => `was ${money(i.was)}, now ${money(i.price)} (${Math.round(((i.was! - i.price!) / i.was!) * 100)}% off)`,
      { title: 'Item for sale discounted more than 70%', expected: 'No discount over 70% off the "was" price', severity: 'Medium' });
  });
});
