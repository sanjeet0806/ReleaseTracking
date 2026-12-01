import type { Locator, Page, TestInfo } from '@playwright/test';
import { test, expect } from '../src/fixtures';
import { checkStep } from '../src/findings/steps';
import { recordFinding, verify } from '../src/findings/finding';
import { E2EConfig, SiteConfig } from '../src/config/types';

/**
 * Interactive shopper journeys on each site. Approved on production by the QA
 * owner: search, autocomplete, filters, sorting, zip/radius, add to cart,
 * change quantity, remove. Never checkout, orders, sign-up or form submissions.
 *
 *   npm run test:e2e                     (both sites)
 *   SITES=maxpawn npm run test:e2e
 */

const RESULTS_TEXT = /([\d,]+)\s+Results?\s+found/i;

function cfgOf(site: SiteConfig): E2EConfig {
  test.skip(!site.e2e, `No e2e settings in sites/${site.id}.json`);
  return site.e2e!;
}

const norm = (s: string) => s.replace(/\s+/g, ' ').trim().toLowerCase();
const money = (s: string): number | null => {
  const m = /\$\s?([\d,]+(?:\.\d{1,2})?)/.exec(s);
  return m ? Number(m[1].replace(/,/g, '')) : null;
};

async function resultCount(page: Page): Promise<number | null> {
  const m = RESULTS_TEXT.exec(await page.locator('body').innerText());
  return m ? Number(m[1].replace(/,/g, '')) : null;
}

async function visibleCards(page: Page, cfg: E2EConfig): Promise<Locator[]> {
  const all = await page.locator(cfg.selectors.resultCard).all();
  const out: Locator[] = [];
  for (const c of all) if (await c.isVisible()) out.push(c);
  return out;
}

/** Title, price and link of the first `n` visible result cards. */
async function readCards(page: Page, cfg: E2EConfig, n = 12) {
  const cards = (await visibleCards(page, cfg)).slice(0, n);
  return Promise.all(cards.map(async (c) => ({
    title: norm((await c.locator(cfg.selectors.cardTitle).first().innerText().catch(() => '')) || (await c.getAttribute('title')) || ''),
    price: money(await c.locator(cfg.selectors.cardPrice).first().innerText().catch(() => '')),
    href: (await c.locator('a[href*="/products/"]').first().getAttribute('href').catch(() => null)) ?? '',
  })));
}

/** Waits until result cards are visible (Wizzy renders them after load). */
async function waitForResults(page: Page, cfg: E2EConfig): Promise<void> {
  await expect.poll(async () => (await visibleCards(page, cfg)).length, { timeout: 20_000, message: 'visible result cards' }).toBeGreaterThan(0);
}

/** Waits until the first card or the result count changes after a sort or filter. */
async function waitForChange(page: Page, cfg: E2EConfig, before: { first: string; count: number | null }): Promise<void> {
  await expect.poll(async () => {
    const cards = await readCards(page, cfg, 1);
    return (cards[0]?.title ?? '') !== before.first || (await resultCount(page)) !== before.count;
  }, { timeout: 15_000 }).toBe(true).catch(() => undefined);
  await page.waitForTimeout(1_500);
}

async function search(page: Page, site: SiteConfig, cfg: E2EConfig, term: string, ti: TestInfo): Promise<boolean> {
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  const box = page.locator(cfg.selectors.searchInput).first();
  await box.click();
  await box.pressSequentially(term, { delay: 90 });
  const ac = await page.locator(cfg.selectors.autocomplete).first().waitFor({ state: 'visible', timeout: 10_000 }).then(() => true, () => false);
  verify(ti, ac, {
    area: 'Search', title: `Autocomplete does not open while typing "${term}"`, url: page.url(), severity: 'Medium',
    steps: `Open ${site.baseUrl}/, type "${term}" in the search box.`, expected: 'Suggestions panel opens', actual: 'No suggestions panel within 10 s',
  });
  await box.press('Enter');
  await page.waitForURL(new RegExp(`[?&]q=${encodeURIComponent(term)}`, 'i'), { timeout: 20_000 });
  try {
    await waitForResults(page, cfg);
  } catch {
    verify(ti, false, {
      area: 'Search', title: `Search for "${term}" shows no products`, url: page.url(), severity: 'High',
      steps: `Search for "${term}" and press Enter.`, expected: 'Product results visible', actual: `0 visible products; page says ${await resultCount(page)} results`,
    });
    return false;
  }
  return true;
}

async function chooseSort(page: Page, label: string): Promise<void> {
  const direct = page.getByText(label, { exact: true }).locator('visible=true').first();
  if (!(await direct.isVisible().catch(() => false))) await page.locator('.wizzy-common-select-selector:visible').first().click();
  await page.getByText(label, { exact: true }).locator('visible=true').first().click();
}

test.describe('shopper journeys', () => {
  test('search: autocomplete, results and opening a product @e2e', async ({ page, site }, ti) => {
    const cfg = cfgOf(site);
    test.setTimeout(240_000);
    for (const term of cfg.searchTerms) {
      await checkStep(ti, `Search "${term}"`, 'Search', async () => {
        if (!(await search(page, site, cfg, term, ti))) return;
        const count = await resultCount(page);
        verify(ti, (count ?? 0) > 0, { area: 'Search', title: `Search for "${term}" has no result count`, url: page.url(), severity: 'Medium', expected: '"N Results found"', actual: String(count) });
        const cards = await readCards(page, cfg);
        const bad = cards.filter((c) => !c.title || !c.price || !c.href);
        verify(ti, bad.length === 0, {
          area: 'Search', title: `Search results for "${term}" have incomplete product cards`, url: page.url(), severity: 'High',
          expected: 'Every card shows a title, price and product link', actual: `${bad.length} of ${cards.length} cards incomplete, e.g. ${JSON.stringify(bad[0])}`,
        });
        const relevant = cards.filter((c) => c.title.includes(term.toLowerCase())).length;
        verify(ti, relevant >= Math.ceil(cards.length / 2), {
          area: 'Search', title: `Search results for "${term}" look irrelevant`, url: page.url(), severity: 'Medium',
          expected: `At least half of the first ${cards.length} titles contain "${term}"`, actual: `${relevant} of ${cards.length}`,
        });
        ti.annotations.push({ type: 'coverage', description: `Search "${term}": ${count} results, ${relevant}/${cards.length} top titles contain the term` });

        // Open the first product and check the product page matches the card.
        const first = cards[0];
        await (await visibleCards(page, cfg))[0].locator('a[href*="/products/"]').first().click();
        await page.waitForURL(/\/products\//, { timeout: 20_000 });
        const h1 = norm(await page.locator(cfg.selectors.productTitle).first().innerText().catch(() => ''));
        const prefix = first.title.replace(/[….]+$/, '').slice(0, 25);
        const pdpPrice = money(await page.locator(cfg.cart.productPrice).first().innerText().catch(() => ''));
        verify(ti, pdpPrice === null || first.price === null || Math.abs(pdpPrice - first.price) < 0.01, {
          area: 'Pricing', title: 'Product page price differs from the search result price', url: page.url(), severity: 'High',
          steps: `Search "${term}", note the first product's price, open it.`, expected: `$${first.price} (search result)`, actual: `$${pdpPrice} on the product page`,
        });
        verify(ti, !!h1 && h1.startsWith(prefix), {
          area: 'Search', title: `Product page title does not match the search result for "${term}"`, url: page.url(), severity: 'Medium',
          expected: `Title starting "${prefix}"`, actual: h1 || '(no title)',
        });
      });
    }
  });

  test('search: sort by price @e2e', async ({ page, site }, ti) => {
    const cfg = cfgOf(site);
    test.setTimeout(180_000);
    if (!(await search(page, site, cfg, cfg.sortTerm, ti))) return;
    for (const [label, dir] of [['Price: Low to High', 1], ['Price: High to Low', -1]] as const) {
      await checkStep(ti, `Sort ${label}`, 'Sorting', async () => {
        const before = { first: (await readCards(page, cfg, 1))[0]?.title ?? '', count: await resultCount(page) };
        await chooseSort(page, label);
        await waitForChange(page, cfg, before);
        const prices = (await readCards(page, cfg)).map((c) => c.price).filter((p): p is number => p !== null);
        const breaks = prices.slice(1).map((p, i) => [prices[i], p]).filter(([a, b]) => (b - a) * dir < 0);
        verify(ti, prices.length >= 2 && breaks.length === 0, {
          area: 'Sorting', title: `"${label}" does not order products by price`, url: page.url(), severity: 'High',
          steps: `Search "${cfg.sortTerm}", choose "${label}", read the prices of the first ${prices.length} products.`,
          expected: dir > 0 ? 'Each price ≥ the one before' : 'Each price ≤ the one before',
          actual: prices.length < 2 ? `Only ${prices.length} prices readable` : `Out of order: ${breaks.slice(0, 3).map(([a, b]) => `$${a} then $${b}`).join(', ')}; prices: ${prices.join(', ')}`,
        });
      });
    }
  });

  test('search: apply and clear a filter @e2e', async ({ page, site }, ti) => {
    const cfg = cfgOf(site);
    test.setTimeout(180_000);
    if (!(await search(page, site, cfg, cfg.sortTerm, ti))) return;
    await checkStep(ti, `Filter by ${cfg.filterFacet}`, 'Filters', async () => {
      const total = await resultCount(page);
      const block = page.locator('.wizzy-filters-facet-block:visible').filter({ has: page.locator('.wizzy-facet-head', { hasText: new RegExp(`^\\s*${cfg.filterFacet}\\s*$`, 'i') }) }).first();
      if (!verify(ti, await block.isVisible().catch(() => false), {
        area: 'Filters', title: `Filter "${cfg.filterFacet}" is missing`, url: page.url(), severity: 'High', expected: `Filter group "${cfg.filterFacet}"`, actual: 'Not shown',
      })) return;
      const option = block.locator('.wizzy-facet-list-item').first();
      if (!(await option.isVisible())) await block.locator('.wizzy-facet-head').click();
      const label = norm(await option.locator('.wizzy-facet-list-item-label').first().innerText().catch(() => option.innerText()));
      const countText = await option.locator('.wizzy-facet-list-item-count').first().textContent().catch(() => '');
      const expected = Number((/([\d,]+)/.exec(countText ?? '')?.[1] ?? '').replace(/,/g, '')) || null;
      const before = { first: (await readCards(page, cfg, 1))[0]?.title ?? '', count: total };
      await option.click();
      await waitForChange(page, cfg, before);
      const filtered = await resultCount(page);
      verify(ti, (await visibleCards(page, cfg)).length > 0, { area: 'Filters', title: `No products after filtering by "${label}"`, url: page.url(), severity: 'High', expected: 'Products shown', actual: 'None' });
      verify(ti, filtered !== null && expected !== null && filtered === expected, {
        area: 'Filters', title: `Result count after filter "${cfg.filterFacet}" does not match the filter's count`, url: page.url(), severity: 'Medium',
        steps: `Search "${cfg.sortTerm}", open "${cfg.filterFacet}", select "${label}".`, expected: `${expected} results (the number shown next to the option)`, actual: `${filtered} results`,
      });
      ti.annotations.push({ type: 'coverage', description: `Filter "${label}": ${total} → ${filtered} results` });

      const afterFilter = { first: (await readCards(page, cfg, 1))[0]?.title ?? '', count: filtered };
      const selected = block.locator('.wizzy-facet-list-item').filter({ hasText: label }).first();
      await (await selected.isVisible().catch(() => false) ? selected : option).click();
      await waitForChange(page, cfg, afterFilter);
      const cleared = await resultCount(page);
      verify(ti, cleared === total, {
        area: 'Filters', title: `Clearing filter "${cfg.filterFacet}" does not restore the results`, url: page.url(), severity: 'High',
        expected: `${total} results`, actual: `${cleared} results`,
      });
    });
  });

  test('location: zip code and search radius @e2e', async ({ page, site }, ti) => {
    const cfg = cfgOf(site);
    const loc = cfg.location;
    test.skip(!loc, 'Site has no zip / radius search');
    test.setTimeout(180_000);
    await page.goto('/collections/all', { waitUntil: 'domcontentloaded' });
    await waitForResults(page, cfg).catch(() => undefined);
    await checkStep(ti, `Zip ${loc!.zip}, radius ${loc!.radii.join(' → ')} mi`, 'Location', async () => {
      await page.locator(loc!.trigger).first().click();
      await page.locator(loc!.input).fill(loc!.zip);
      await page.locator(loc!.input).press('Enter');
      const stores = async () => Number(/(\d+)\s+stores?/i.exec(await page.locator(loc!.storeCountText).innerText())?.[1] ?? NaN);
      await expect.poll(stores, { timeout: 15_000 }).toBeGreaterThan(-1);
      const seen: Array<[number, number]> = [];
      for (const r of loc!.radii) {
        const prev = await stores();
        await page.locator(loc!.slider).fill(String(r));
        await expect(page.locator(loc!.radiusValue)).toContainText(`${r}`, { timeout: 5_000 });
        await expect.poll(stores, { timeout: 10_000 }).not.toBe(NaN);
        await page.waitForTimeout(2_000); // the count updates after the radius lookup returns
        seen.push([r, await stores()]);
        void prev;
      }
      const drops = seen.slice(1).filter(([, n], i) => n < seen[i][1]);
      verify(ti, drops.length === 0 && seen[seen.length - 1][1] > 0, {
        area: 'Location', title: 'Store count does not grow with the search radius', url: page.url(), severity: 'High',
        steps: `Set zip ${loc!.zip}, move the radius slider ${loc!.radii.join(' → ')} mi.`, expected: 'Store count never goes down as the radius grows', actual: seen.map(([r, n]) => `${r} mi: ${n}`).join(', '),
      });
      ti.annotations.push({ type: 'coverage', description: `Zip ${loc!.zip}: ${seen.map(([r, n]) => `${r} mi = ${n} stores`).join(', ')}` });

      await page.locator(loc!.apply).click();
      await expect(page.locator(loc!.chip).first()).toContainText(loc!.zip, { timeout: 10_000 });
      const ok = await waitForResults(page, cfg).then(() => true, () => false);
      verify(ti, ok, { area: 'Location', title: `No products after setting zip ${loc!.zip}`, url: page.url(), severity: 'High', expected: 'Products from nearby stores', actual: 'None visible' });
      const chosen = loc!.radii[loc!.radii.length - 1];
      if (loc!.filterRadius) {
        // The search filter has its own radius control (label + slider). After Apply its label should
        // show the chosen radius; the slider should be able to show it too.
        const label = page.locator(`${loc!.filterRadius.label}:visible`).first();
        const slider = page.locator(`${loc!.filterRadius.slider}:visible`).first();
        const labelOk = await expect(label).toContainText(`${chosen}`, { timeout: 15_000 }).then(() => true, () => false);
        const labelText = (await label.innerText().catch(() => '')).replace(/\s+/g, ' ').trim();
        verify(ti, labelOk, {
          area: 'Location', title: 'Search filter does not show the radius the shopper chose', url: page.url(), severity: 'High',
          steps: `Set zip ${loc!.zip} and ${chosen} mi in the header location panel, Apply, then look at the "Search Radius" filter.`,
          expected: `${chosen} mi`, actual: labelText || '(no radius label)',
        });
        const value = Number(await slider.inputValue().catch(() => 'NaN'));
        const max = Number(await slider.getAttribute('max').catch(() => 'NaN'));
        if (value !== chosen) {
          recordFinding(ti, {
            area: 'Location', title: 'Search filter radius slider cannot show the radius the shopper chose', url: page.url(), severity: 'Medium', knownFinding: 'QA-003',
            steps: `Set zip ${loc!.zip} and ${chosen} mi in the header location panel, Apply, then look at the "Search Radius" filter.`,
            expected: `Label and slider both at ${chosen} mi`, actual: `Label "${labelText}", slider at ${value} mi (slider range ${await slider.getAttribute('min')}-${max} mi)`,
            notes: 'Moving this slider can only choose up to its maximum, silently replacing the radius chosen in the header.',
          });
        }
      }
    });
  });

  test('wishlist: save and remove an item @e2e', async ({ page, site }, ti) => {
    const cfg = cfgOf(site);
    const w = cfg.wishlist;
    test.skip(!w, 'Site has no wishlist settings');
    test.setTimeout(150_000);
    if (!(await search(page, site, cfg, cfg.sortTerm, ti))) return;
    const card = (await visibleCards(page, cfg))[0];
    const title = norm((await card.getAttribute('title')) || (await card.locator(cfg.selectors.cardTitle).first().innerText()));
    const heart = card.locator(w!.heart).first();

    if (w!.mode === 'sign-in') {
      await checkStep(ti, 'Wishlist asks a guest to sign in', 'Wishlist', async () => {
        const toAccount = page.waitForRequest((r) => r.isNavigationRequest() && /\/account/.test(r.url()), { timeout: 15_000 }).then((r) => r.url(), () => null);
        await heart.click();
        const url = await toAccount;
        verify(ti, !!url, {
          area: 'Wishlist', title: 'Wishlist heart does nothing for a guest', url: page.url(), severity: 'High',
          steps: `Search "${cfg.sortTerm}", press the heart on the first product without signing in.`, expected: 'Sent to sign in (wishlist needs an account)', actual: 'No sign-in page opened',
        });
        if (url) ti.annotations.push({ type: 'coverage', description: `Wishlist needs sign-in: guest sent to ${new URL(url).host}${new URL(url).pathname.replace(/\d+/g, 'N')}` });
      });
      return;
    }

    let saved = false;
    try {
      await checkStep(ti, 'Save to wishlist (guest)', 'Wishlist', async () => {
        const recorded = page.waitForResponse((r) => /recordWishlistAction/.test(r.url()), { timeout: 15_000 }).then((r) => r.ok(), () => false);
        await heart.click();
        const ok = await recorded;
        const pressed = await expect(heart).toHaveAttribute('aria-label', /remove/i, { timeout: 10_000 }).then(() => true, () => false);
        saved = ok || pressed;
        verify(ti, ok && pressed, {
          area: 'Wishlist', title: 'Saving to the wishlist does not work for a guest', url: page.url(), severity: 'High',
          steps: `Search "${cfg.sortTerm}", press the heart on "${title}".`, expected: 'Saved (heart switches to "Remove from Wishlist")',
          actual: `Wishlist service ${ok ? 'accepted' : 'did not accept'} the save; heart ${pressed ? 'switched' : 'did not switch'}`,
        });
        await page.locator('.swym-consent-popup-close:visible').first().click({ timeout: 3_000 }).catch(() => undefined);
      });

      await checkStep(ti, 'Wishlist panel lists the item, then remove it', 'Wishlist', async () => {
        await page.locator(w!.headerIcon!).first().click();
        const item = page.locator(`${w!.panelItem!}:visible`).filter({ hasText: new RegExp(title.slice(0, 20).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i') }).first();
        const listed = await item.waitFor({ state: 'visible', timeout: 10_000 }).then(() => true, () => false);
        verify(ti, listed, {
          area: 'Wishlist', title: 'Saved item is not in the wishlist panel', url: page.url(), severity: 'High',
          expected: `"${title}" listed`, actual: 'Not listed',
        });
        if (!listed) return;
        await item.locator(w!.panelRemove!).first().click();
        if (w!.panelRemoveConfirmText) {
          const confirm = page.getByText(w!.panelRemoveConfirmText, { exact: true }).locator('visible=true').first();
          await confirm.click({ timeout: 5_000 }).catch(() => undefined);
        }
        const gone = await item.waitFor({ state: 'hidden', timeout: 10_000 }).then(() => true, () => false);
        verify(ti, gone, { area: 'Wishlist', title: 'Removing an item from the wishlist panel does not work', url: page.url(), severity: 'High', expected: 'Item removed', actual: 'Still listed' });
        if (gone) saved = false;
      });
    } finally {
      // Leave the guest wishlist empty, whatever happened above.
      if (saved && /remove/i.test((await heart.getAttribute('aria-label').catch(() => '')) ?? '')) await heart.click({ timeout: 5_000 }).catch(() => undefined);
    }
  });

  test('cart: add, change quantity, remove @e2e', async ({ page, site }, ti) => {
    const cfg = cfgOf(site);
    test.setTimeout(180_000);
    const cartJs = async () => page.evaluate(async () => (await (await fetch('/cart.js', { cache: 'no-store' })).json()) as { item_count: number; items: Array<{ quantity: number; final_price: number; original_price: number; handle: string; title: string }> });
    try {
      const res = await page.request.get(`${site.baseUrl}/collections/${cfg.cart.collection}/products.json?limit=10`);
      const product = ((await res.json()).products as Array<{ handle: string; title: string; variants: Array<{ available: boolean; price: string; compare_at_price: string | null }> }>)
        .find((p) => p.variants.some((v) => v.available));
      if (!verify(ti, !!product, { area: 'Cart', title: `No available product in "${cfg.cart.collection}"`, url: res.url(), severity: 'High', expected: 'An in-stock product', actual: 'None' })) return;

      await checkStep(ti, 'Add to cart', 'Cart', async () => {
        await page.goto(`/products/${product!.handle}`, { waitUntil: 'domcontentloaded' });
        const shown = money(await page.locator(cfg.cart.productPrice).first().innerText().catch(() => ''));
        await page.locator(cfg.cart.addToCart).first().click();
        await expect.poll(async () => (await cartJs()).item_count, { timeout: 15_000, message: 'cart item count' }).toBe(1);
        const line = (await cartJs()).items[0];
        verify(ti, line.handle === product!.handle, { area: 'Cart', title: 'Wrong product added to cart', url: page.url(), severity: 'Critical', expected: product!.handle, actual: line.handle });
        const inCart = line.final_price / 100;
        verify(ti, shown === null || Math.abs(inCart - shown) < 0.01, {
          area: 'Cart', title: 'Cart price differs from the product page price', url: page.url(), severity: 'Needs review',
          steps: `Open ${page.url()}, note the price, add to cart, open /cart.`, expected: `$${shown} (product page)`, actual: `$${inCart} in cart (catalog price $${product!.variants[0].price}, compare-at ${product!.variants[0].compare_at_price ?? '-'})`,
          notes: 'May be intended if the discount applies at checkout; confirm with the product owner.',
        });
      });

      await checkStep(ti, 'Cart page', 'Cart', async () => {
        await page.goto('/cart', { waitUntil: 'domcontentloaded' });
        const prefix = norm(product!.title).slice(0, 25);
        const listed = norm(await page.locator('main').innerText()).includes(prefix);
        verify(ti, listed, { area: 'Cart', title: 'Added product is not listed on the cart page', url: page.url(), severity: 'Critical', expected: `Line for "${product!.title}"`, actual: 'Not found in cart page text' });
        const checkout = page.locator(cfg.cart.checkout).first();
        verify(ti, await checkout.isVisible().catch(() => false) && await checkout.isEnabled().catch(() => false), {
          area: 'Cart', title: 'Checkout button missing or disabled with an item in the cart', url: page.url(), severity: 'Critical', expected: 'Visible, enabled Checkout button (not clicked)', actual: 'Missing or disabled',
        });
      });

      if (cfg.cart.increase) {
        await checkStep(ti, 'Change quantity', 'Cart', async () => {
          const plus = page.locator(cfg.cart.increase!).first();
          if (!verify(ti, await plus.isVisible().catch(() => false), { area: 'Cart', title: 'Quantity "+" control missing in cart', url: page.url(), severity: 'Medium', expected: 'A "+" control', actual: 'Not found' })) return;
          await plus.click();
          await page.waitForLoadState('domcontentloaded');
          await page.waitForTimeout(2_000);
          const qty = (await cartJs()).items[0]?.quantity;
          const notice = (await page.locator('main').innerText()).match(/(only|maximum|available|stock)[^.\n]{0,80}/i)?.[0];
          ti.annotations.push({ type: 'coverage', description: `Quantity +1 on a one-of-a-kind item: cart quantity ${qty}${notice ? `, message "${notice}"` : ', no message'}` });
          if (qty !== 1) {
            recordFinding(ti, {
              area: 'Cart', title: 'One-of-a-kind item can be set to quantity 2 in the cart', url: page.url(), severity: 'Needs review',
              steps: 'Add a pre-owned item to the cart, open /cart, press "+".', expected: 'Quantity stays 1 with a stock message (single item)', actual: `Quantity ${qty}${notice ? `; message "${notice}"` : ''}`,
              notes: 'Confirm whether these items are stocked as 1; if so, checkout would fail or oversell.',
            });
          }
        });
      }

      await checkStep(ti, 'Remove from cart', 'Cart', async () => {
        await page.locator(cfg.cart.remove).first().click();
        await expect.poll(async () => (await cartJs()).item_count, { timeout: 15_000, message: 'cart item count after remove' }).toBe(0);
        await page.goto('/cart', { waitUntil: 'domcontentloaded' });
        const empty = /cart is empty|cart is currently empty|your cart is empty|no items/i.test(await page.locator('main').innerText());
        verify(ti, empty, { area: 'Cart', title: 'Cart page does not say it is empty after removing the item', url: page.url(), severity: 'Medium', expected: 'Empty-cart message', actual: 'No empty-cart message' });
      });
    } finally {
      // Leave no cart behind, whatever happened above.
      await page.evaluate(() => fetch('/cart/clear.js', { method: 'POST' })).catch(() => undefined);
    }
  });
});
