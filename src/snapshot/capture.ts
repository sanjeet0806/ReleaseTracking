import type { BrowserContextOptions, Page } from '@playwright/test';
import { devices } from '@playwright/test';
import { SnapshotConfig } from '../config/types';

export interface Viewport { id: 'desktop' | 'mobile'; options: BrowserContextOptions }

/** Screenshots are compared pixel by pixel, so device scale is fixed at 1. */
export const VIEWPORTS: Viewport[] = [
  { id: 'desktop', options: { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 } },
  {
    id: 'mobile',
    options: {
      viewport: devices['iPhone 13'].viewport, isMobile: true, hasTouch: true, deviceScaleFactor: 1,
      userAgent: `${devices['iPhone 13'].userAgent} EZQA-Automation/0.1`,
    },
  },
];

/**
 * Network errors caused by the runner, not the site (blocked by a proxy or
 * firewall). They are listed in the record but never compared, so a run from a
 * restricted network does not report them as site defects.
 */
const ENVIRONMENT_ERRORS = /ERR_TUNNEL_CONNECTION_FAILED|ERR_PROXY|ERR_NAME_NOT_RESOLVED|ERR_INTERNET_DISCONNECTED|ERR_ABORTED/;

/** What a rendered page looks like to a visitor, minus the parts that change daily. */
export interface PageRecord {
  /** Fields compared with the baseline. */
  structure: {
    status: number | null;
    /** Final path after redirects (host removed so environments compare). */
    finalPath: string;
    title: string;
    metaDescription: string;
    canonicalPath: string;
    robots: string;
    headings: string[];
    /** Visible button labels in the main content, e.g. "Add to cart". */
    buttons: string[];
    headerLinks: string[];
    footerLinks: string[];
    forms: string[];
    jsonLdTypes: string[];
    components: Record<string, 'visible' | 'hidden' | 'missing'>;
  };
  /** Fields compared with tolerances or as sets. */
  technical: {
    consoleErrors: string[];
    /** Hosts whose requests failed for a site reason (4xx/5xx or non-network error). */
    failedRequests: string[];
    brokenImages: number;
    loadMs: number;
    /** Hosts the runner could not reach; informational only. */
    environmentBlockedHosts: string[];
  };
  /** Not compared: varies between runs. Kept so a reviewer can see what was captured. */
  info: { url: string; capturedAt: string; sampleProduct?: string };
}

/** Strips the host and volatile query parameters from a URL so environments compare. */
export function comparablePath(href: string, origin: string): string {
  try {
    const u = new URL(href, origin);
    const external = u.origin !== new URL(origin).origin;
    // On this site, keep only the search term: other parameters are page state that apps such as
    // Wizzy rewrite on every visit (session tokens, sort and filter lists, store ids).
    if (!external) for (const k of [...u.searchParams.keys()]) if (k !== 'q') u.searchParams.delete(k);
    const q = u.searchParams.toString();
    return (external ? u.host : '') + u.pathname.replace(/\/$/, '') + (q ? `?${q}` : '') || '/';
  } catch {
    return href;
  }
}

/** Removes numbers, hashes and URLs from a console message so the same error matches across runs. */
export function normalizeMessage(msg: string, origin: string): string {
  return msg
    .split(origin).join('')
    .replace(/https?:\/\/[^\s)'"]+/g, (u) => { try { return new URL(u).host; } catch { return 'URL'; } })
    .replace(/\b[0-9a-f]{8,}\b/gi, '#')
    .replace(/\d+/g, 'N')
    .slice(0, 200);
}

/**
 * Opens `url` in `page`, waits for it to settle and records it. The page is
 * only browsed: nothing is clicked, typed or submitted.
 */
export async function capturePage(page: Page, url: string, cfg: SnapshotConfig): Promise<PageRecord> {
  const origin = new URL(url).origin;
  const consoleErrors = new Set<string>();
  const failed = new Set<string>();
  const blocked = new Set<string>();
  page.on('console', (m) => {
    // "Failed to load resource" repeats what failedRequests records with the URL, so it is skipped here.
    if (m.type() === 'error' && !ENVIRONMENT_ERRORS.test(m.text()) && !m.text().startsWith('Failed to load resource')) {
      consoleErrors.add(normalizeMessage(m.text(), origin));
    }
  });
  page.on('pageerror', (e) => consoleErrors.add(normalizeMessage(`Uncaught: ${e.message}`, origin)));
  page.on('requestfailed', (r) => {
    const host = new URL(r.url()).host;
    const err = r.failure()?.errorText ?? '';
    if (ENVIRONMENT_ERRORS.test(err)) blocked.add(host);
    else failed.add(`${host} ${err}`);
  });
  page.on('response', (r) => {
    // Only same-site and Shopify CDN failures; third-party trackers fail often and are not ours to fix.
    const u = new URL(r.url());
    if (r.status() >= 400 && (u.origin === origin || u.host === 'cdn.shopify.com')) failed.add(`${u.host}${comparablePath(u.pathname, origin)} ${r.status()}`);
  });

  const t0 = Date.now();
  let status: number | null = null;
  try {
    const res = await page.goto(url, { waitUntil: 'load', timeout: 45_000 });
    status = res?.status() ?? null;
  } catch (e) {
    consoleErrors.add(`Navigation: ${(e as Error).message.split('\n')[0].slice(0, 120)}`);
  }
  const loadMs = Date.now() - t0;
  await page.waitForLoadState('networkidle', { timeout: 8_000 }).catch(() => undefined);

  // Scroll through the page so lazy images and below-the-fold widgets load, then return to the top.
  await page.evaluate(async () => {
    const step = window.innerHeight;
    for (let y = 0; y < document.documentElement.scrollHeight && y < 20_000; y += step) {
      window.scrollTo(0, y);
      await new Promise((r) => setTimeout(r, 150));
    }
    window.scrollTo(0, 0);
  });
  await page.waitForLoadState('networkidle', { timeout: 5_000 }).catch(() => undefined);
  // Load every lazy image (lazysizes themes and native loading="lazy"), then wait for them. Otherwise
  // which images loaded during the scroll varies, and with it the page height.
  await page.evaluate(() => {
    const ls = (window as unknown as { lazySizes?: { cfg: { lazyClass: string }; loader: { unveil(e: Element): void } } }).lazySizes;
    if (ls?.loader) document.querySelectorAll(`.${ls.cfg.lazyClass}`).forEach((e) => ls.loader.unveil(e));
    document.querySelectorAll('img[loading="lazy"]').forEach((i) => { (i as HTMLImageElement).loading = 'eager'; });
  }).catch(() => undefined);
  await page.waitForFunction(() => {
    const ls = (window as unknown as { lazySizes?: { cfg: { lazyClass: string; loadingClass: string } } }).lazySizes;
    const pending = ls ? document.querySelector(`.${ls.cfg.lazyClass}, .${ls.cfg.loadingClass}`) : null;
    return !pending && [...document.images].every((i) => i.complete);
  }, undefined, { timeout: 15_000 }).catch(() => undefined);
  await page.waitForTimeout(1_000);

  const dom = await page.evaluate(({ masks, components }) => {
    const maskSel = masks.join(',');
    const inMask = (el: Element) => !!maskSel && !!el.closest(maskSel);
    const clean = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim();
    const visible = (el: Element) => {
      const r = (el as HTMLElement).getBoundingClientRect();
      const s = getComputedStyle(el);
      return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none';
    };
    const meta = (sel: string) => clean(document.querySelector(sel)?.getAttribute('content'));
    // First selector that matches wins, so a small <footer> inside a popup is not mistaken for the page footer.
    const links = (scopes: string[]) => {
      const root = scopes.map((sc) => document.querySelector(sc)).find(Boolean);
      if (!root) return [] as Array<[string, string]>;
      return [...root.querySelectorAll('a[href]')].filter((a) => !inMask(a))
        .map((a) => [clean(a.textContent || a.getAttribute('aria-label')), a.getAttribute('href') ?? ''] as [string, string]);
    };
    const jsonLdTypes: string[] = [];
    document.querySelectorAll('script[type="application/ld+json"]').forEach((s) => {
      try {
        const walk = (o: unknown): void => {
          if (Array.isArray(o)) o.forEach(walk);
          else if (o && typeof o === 'object') {
            const t = (o as Record<string, unknown>)['@type'];
            if (t) jsonLdTypes.push(String(t));
            Object.values(o).forEach((v) => { if (v && typeof v === 'object') walk(v); });
          }
        };
        walk(JSON.parse(s.textContent ?? ''));
      } catch { jsonLdTypes.push('(invalid JSON-LD)'); }
    });
    const comp: Record<string, 'visible' | 'hidden' | 'missing'> = {};
    for (const [name, sel] of Object.entries(components)) {
      const els = [...document.querySelectorAll(sel)];
      comp[name] = els.length === 0 ? 'missing' : els.some(visible) ? 'visible' : 'hidden';
    }
    return {
      title: clean(document.title),
      metaDescription: meta('meta[name="description"]'),
      canonical: document.querySelector('link[rel="canonical"]')?.getAttribute('href') ?? '',
      robots: meta('meta[name="robots"]'),
      headings: [...document.querySelectorAll('h1, h2')].filter((h) => !inMask(h) && visible(h))
        .map((h) => `${h.tagName.toLowerCase()}: ${clean(h.textContent)}`).filter((h) => !h.endsWith(': ')),
      headerLinks: links(['#shopify-section-header', '.shopify-section-group-header-group', 'header']),
      footerLinks: links(['#shopify-section-footer', '.shopify-section-group-footer-group', 'body > footer', 'footer.footer', 'footer']),
      buttons: [...document.querySelectorAll('main button, main [type=submit], main a[class*=btn], main a[class*=Button]')]
        .filter((b) => !inMask(b) && visible(b)).map((b) => clean((b as HTMLElement).innerText)).filter((t) => t && t.length < 60),
      forms: [...document.querySelectorAll('form')].filter((f) => !inMask(f)).map((f) => {
        const fields = [...f.querySelectorAll('input[name], select[name], textarea[name]')]
          .filter((i) => (i as HTMLInputElement).type !== 'hidden').map((i) => i.getAttribute('name')).sort();
        return [f.getAttribute('action') ?? '', fields.join('|')] as [string, string];
      }),
      jsonLdTypes: [...new Set(jsonLdTypes)].sort(),
      components: comp,
      brokenImages: [...document.images].filter((i) => i.complete && i.naturalWidth === 0 && visible(i) && !!i.currentSrc).length,
    };
  }, { masks: cfg.masks, components: cfg.components });

  // Result and item counts change with the catalog, not with a release.
  const counts = (t: string) => t.replace(/\b\d[\d,]*(?=\s+(results?|items?|products?)\b)/gi, 'N');
  dom.title = counts(dom.title);
  dom.headings = dom.headings.map(counts);
  const link = ([text, href]: [string, string]) => `${text || '(no text)'} → ${comparablePath(href, origin)}`;
  const uniq = (a: string[]) => [...new Set(a)];
  return {
    structure: {
      status,
      finalPath: comparablePath(page.url(), origin),
      title: dom.title,
      metaDescription: dom.metaDescription,
      canonicalPath: dom.canonical ? comparablePath(dom.canonical, origin) : '',
      robots: dom.robots,
      headings: uniq(dom.headings),
      buttons: uniq(dom.buttons).sort(),
      headerLinks: uniq(dom.headerLinks.map(link)),
      footerLinks: uniq(dom.footerLinks.map(link)),
      forms: uniq(dom.forms.map(([a, f]) => `${comparablePath(a || page.url(), origin)} [${f}]`)).sort(),
      jsonLdTypes: dom.jsonLdTypes,
      components: dom.components,
    },
    technical: {
      consoleErrors: [...consoleErrors].sort(),
      failedRequests: [...failed].sort(),
      brokenImages: dom.brokenImages,
      loadMs,
      environmentBlockedHosts: [...blocked].sort(),
    },
    info: { url: page.url(), capturedAt: new Date().toISOString() },
  };
}

/**
 * Replaces one product's handle and title with placeholders, so a sample
 * product page compares as a template whichever product was picked.
 */
export function templatize(record: PageRecord, handle: string, title: string): PageRecord {
  let json = JSON.stringify(record.structure);
  const esc = (v: string) => JSON.stringify(v).slice(1, -1);
  // Themes sometimes shorten the title (SEO title, truncation), so replace the
  // longest leading part of it that appears, down to 15 characters.
  for (let k = title.length; title && k >= 15; k--) {
    const part = esc(title.slice(0, k));
    if (json.includes(part)) { json = json.split(part).join('{product title}'); break; }
  }
  json = json.split(esc(handle)).join('{handle}');
  return { ...record, structure: JSON.parse(json) };
}

/** Console errors and failed requests seen on any baseline page of a site. */
export interface SiteWideTechnical { consoleErrors: Set<string>; failedRequests: Set<string> }

export function siteWideTechnical(records: PageRecord[]): SiteWideTechnical {
  return {
    consoleErrors: new Set(records.flatMap((r) => r.technical.consoleErrors)),
    failedRequests: new Set(records.flatMap((r) => r.technical.failedRequests)),
  };
}

export interface Difference {
  field: string;
  kind: 'structure' | 'technical';
  /** true = likely a defect (blocks acceptance); false = a change to review. */
  blocking: boolean;
  summary: string;
}

const LOAD_TOLERANCE = { ratio: 1.2, minMs: 1_500 };

/** Compares a page record with its baseline and lists what changed, in plain language. */
export function compareRecords(base: PageRecord, cur: PageRecord, siteWide?: SiteWideTechnical): Difference[] {
  const out: Difference[] = [];
  const b = base.structure;
  const c = cur.structure;
  const scalar = (field: keyof PageRecord['structure'], label: string, blocking = false) => {
    if (JSON.stringify(b[field]) !== JSON.stringify(c[field])) {
      out.push({ field, kind: 'structure', blocking, summary: `${label}: "${b[field] ?? ''}" → "${c[field] ?? ''}"` });
    }
  };
  const list = (field: keyof PageRecord['structure'], label: string, blockingOnRemove = false) => {
    const bl = b[field] as string[];
    const cl = c[field] as string[];
    const removed = bl.filter((x) => !cl.includes(x));
    const added = cl.filter((x) => !bl.includes(x));
    if (!removed.length && !added.length) return;
    const show = (a: string[]) => a.slice(0, 5).map((x) => `"${x.slice(0, 80)}"`).join(', ') + (a.length > 5 ? ` (+${a.length - 5} more)` : '');
    const parts = [removed.length ? `removed ${show(removed)}` : '', added.length ? `added ${show(added)}` : ''].filter(Boolean);
    out.push({ field, kind: 'structure', blocking: blockingOnRemove && removed.length > 0, summary: `${label}: ${parts.join('; ')}` });
  };
  if (b.status !== c.status) out.push({ field: 'status', kind: 'structure', blocking: c.status !== 200, summary: `HTTP status: ${b.status} → ${c.status}` });
  scalar('finalPath', 'Lands on', b.finalPath !== c.finalPath);
  scalar('title', 'Page title');
  scalar('metaDescription', 'Meta description');
  scalar('canonicalPath', 'Canonical URL', true);
  scalar('robots', 'Robots meta', /noindex/i.test(c.robots) && !/noindex/i.test(b.robots));
  list('headings', 'Headings');
  list('buttons', 'Buttons', true);
  list('headerLinks', 'Header links', true);
  list('footerLinks', 'Footer links', true);
  list('forms', 'Forms', true);
  list('jsonLdTypes', 'Structured data types', true);
  for (const [name, state] of Object.entries(b.components)) {
    const now = c.components[name] ?? 'missing';
    if (now !== state) out.push({ field: 'components', kind: 'structure', blocking: state === 'visible', summary: `Component "${name}": ${state} → ${now}` });
  }
  for (const name of Object.keys(c.components).filter((n) => !(n in b.components))) {
    out.push({ field: 'components', kind: 'structure', blocking: false, summary: `Component "${name}" is new (${c.components[name]})` });
  }

  const bt = base.technical;
  const ct = cur.technical;
  // Some errors are intermittent (timing races, favicon fetches) and appear on a different page each run,
  // so anything seen on any baseline page of the site is not "new".
  const newErrors = ct.consoleErrors.filter((e) => !bt.consoleErrors.includes(e) && !siteWide?.consoleErrors.has(e));
  if (newErrors.length) out.push({ field: 'consoleErrors', kind: 'technical', blocking: true, summary: `New browser console errors: ${newErrors.slice(0, 3).map((e) => `"${e}"`).join('; ')}${newErrors.length > 3 ? ` (+${newErrors.length - 3} more)` : ''}` });
  const newFails = ct.failedRequests.filter((e) => !bt.failedRequests.includes(e) && !siteWide?.failedRequests.has(e));
  if (newFails.length) out.push({ field: 'failedRequests', kind: 'technical', blocking: true, summary: `New failed requests: ${newFails.slice(0, 5).join('; ')}` });
  if (ct.brokenImages > bt.brokenImages) out.push({ field: 'brokenImages', kind: 'technical', blocking: true, summary: `Broken images: ${bt.brokenImages} → ${ct.brokenImages}` });
  if (ct.loadMs > bt.loadMs * LOAD_TOLERANCE.ratio && ct.loadMs - bt.loadMs > LOAD_TOLERANCE.minMs) {
    out.push({ field: 'loadMs', kind: 'technical', blocking: false, summary: `Slower page load: ${bt.loadMs} ms → ${ct.loadMs} ms` });
  }
  return out;
}
