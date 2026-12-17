import fs from 'fs';
import path from 'path';
import { Browser, BrowserContext, TestInfo } from '@playwright/test';
import { test, noteFallback } from '../src/fixtures';
import { verify } from '../src/findings/finding';
import { useVendoredScripts } from '../src/browser/vendor';
import { SiteConfig } from '../src/config/types';

/**
 * Page speed for shop.ezpawn.com (EZPAWN only; the QA owner asked for this site, 2026-12-17).
 *
 * One shopper at a time, never load testing. Each page is opened PERF_RUNS times (default 3) on:
 *   desktop  1366x768, no throttling
 *   mobile   390x844, "slow 4G" (150 ms round trip, 1.6 Mbps down, 750 kbps up) and 4x slower CPU,
 *            the same settings Google Lighthouse uses for its mobile score
 * and the median of each metric is kept.
 *
 * Pass/fail = no regression against the saved baseline (baselines/ezpawn/performance.json):
 * a metric fails only when it is BOTH more than 25% AND more than a fixed amount worse
 * (LCP +500 ms, TBT +200 ms, CLS +0.05, page weight +300 KB). Google's thresholds
 * (good / needs improvement / poor) are reported for information.
 *
 * Without a baseline the test records the numbers and passes; set UPDATE_PERF_BASELINE=1 to save them
 * as the baseline (baseline = today's production, accepted by the QA owner).
 *
 * Caveat: this runner blocks many third-party hosts (tracking, chat), so numbers are somewhat faster
 * than real shoppers see. They are reliable for spotting changes between releases.
 */
const RUNS = Math.max(1, Number(process.env.PERF_RUNS || 3));
const BASELINE_FILE = path.join(__dirname, '..', 'baselines', 'ezpawn', 'performance.json');
const REPORT_FILE = path.join(__dirname, '..', 'reports', 'perf-ezpawn.json');

type Profile = 'desktop' | 'mobile';
interface Metrics { ttfbMs: number; fcpMs: number; lcpMs: number; cls: number; tbtMs: number; loadMs: number; requests: number; kb: number; thirdPartyKb: number; thirdPartyRequests: number }
interface PageSpec { name: string; path?: string; productFrom?: string }

const PAGES: PageSpec[] = [
  { name: 'Home', path: '/' },
  { name: 'Online exclusives', path: '/collections/online-exclusives' },
  { name: 'Jewelry collection', path: '/collections/jewelry' },
  { name: 'Search results', path: '/pages/search?q=ring' },
  { name: 'Product page', productFrom: 'online-exclusives' },
  { name: 'Cart', path: '/cart' },
];

// Regression rule: worse by more than BOTH the ratio and the absolute amount.
const LIMITS: Record<'lcpMs' | 'tbtMs' | 'cls' | 'kb', { ratio: number; abs: number; label: string; unit: string }> = {
  lcpMs: { ratio: 1.25, abs: 500, label: 'Main content appears (LCP)', unit: 'ms' },
  tbtMs: { ratio: 1.25, abs: 200, label: 'Page frozen to taps (TBT)', unit: 'ms' },
  cls: { ratio: 1.25, abs: 0.05, label: 'Layout jumping (CLS)', unit: '' },
  kb: { ratio: 1.25, abs: 300, label: 'Page weight', unit: 'KB' },
};
// Google's Core Web Vitals thresholds (good / poor), for information.
const GOOGLE = { lcpMs: [2500, 4000], cls: [0.1, 0.25], tbtMs: [200, 600] } as const;
const rate = (k: keyof typeof GOOGLE, v: number) => (v <= GOOGLE[k][0] ? 'good' : v <= GOOGLE[k][1] ? 'needs improvement' : 'poor');

const median = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b); const m = Math.floor(s.length / 2); return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const round = (m: Metrics): Metrics => Object.fromEntries(Object.entries(m).map(([k, v]) => [k, k === 'cls' ? Math.round(v * 1000) / 1000 : Math.round(v)])) as unknown as Metrics;

// Collected in the page: paints, LCP, layout shifts and long tasks.
const OBSERVERS = `(() => {
  const p = window.__perf = { lcp: 0, cls: 0, long: [], fcp: 0 };
  try { new PerformanceObserver((l) => { for (const e of l.getEntries()) p.lcp = Math.max(p.lcp, e.renderTime || e.loadTime || e.startTime); }).observe({ type: 'largest-contentful-paint', buffered: true }); } catch (e) {}
  try { new PerformanceObserver((l) => { for (const e of l.getEntries()) if (!e.hadRecentInput) p.cls += e.value; }).observe({ type: 'layout-shift', buffered: true }); } catch (e) {}
  try { new PerformanceObserver((l) => { for (const e of l.getEntries()) p.long.push([e.startTime, e.duration]); }).observe({ type: 'longtask', buffered: true }); } catch (e) {}
  try { new PerformanceObserver((l) => { for (const e of l.getEntries()) if (e.name === 'first-contentful-paint') p.fcp = e.startTime; }).observe({ type: 'paint', buffered: true }); } catch (e) {}
})();`;

async function newContext(browser: Browser, profile: Profile, ti: TestInfo): Promise<BrowserContext> {
  const ctx = await browser.newContext(profile === 'mobile'
    ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, userAgent: 'Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36' }
    : { viewport: { width: 1366, height: 768 } });
  await useVendoredScripts(ctx, (url) => noteFallback(ti, url));
  await ctx.addInitScript(OBSERVERS);
  return ctx;
}

async function measureOnce(browser: Browser, site: SiteConfig, url: string, profile: Profile, ti: TestInfo): Promise<Metrics> {
  const ctx = await newContext(browser, profile, ti);
  const page = await ctx.newPage();
  const cdp = await ctx.newCDPSession(page);
  await cdp.send('Network.enable');
  await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
  if (profile === 'mobile') {
    await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 150, downloadThroughput: (1.6 * 1024 * 1024) / 8, uploadThroughput: (750 * 1024) / 8 });
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  }
  try {
    await page.goto(url, { waitUntil: 'load', timeout: 90_000 });
    await page.waitForTimeout(5_000); // let late content and LCP settle
    const own = new URL(site.baseUrl).host;
    return await page.evaluate((ownHost) => {
      const p = (window as unknown as { __perf: { lcp: number; cls: number; long: number[][]; fcp: number } }).__perf;
      const nav = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming;
      const res = performance.getEntriesByType('resource') as PerformanceResourceTiming[];
      const isOwn = (u: string) => { const h = new URL(u).host; return h === ownHost || h.endsWith('shopify.com') || h.endsWith('shopifycdn.com') || h.endsWith('shopifycloud.com'); };
      const bytes = (r: PerformanceResourceTiming) => r.transferSize || r.encodedBodySize || 0;
      const third = res.filter((r) => !isOwn(r.name));
      const tbt = p.long.filter(([s]) => s >= p.fcp).reduce((a, [, d]) => a + Math.max(0, d - 50), 0);
      return {
        ttfbMs: nav.responseStart, fcpMs: p.fcp, lcpMs: p.lcp || p.fcp, cls: p.cls, tbtMs: tbt, loadMs: nav.loadEventEnd || nav.duration,
        requests: res.length + 1, kb: (res.reduce((a, r) => a + bytes(r), 0) + (nav.transferSize || 0)) / 1024,
        thirdPartyKb: third.reduce((a, r) => a + bytes(r), 0) / 1024, thirdPartyRequests: third.length,
      };
    }, own);
  } finally {
    await ctx.close();
  }
}

async function resolveUrl(site: SiteConfig, spec: PageSpec, request: import('@playwright/test').APIRequestContext): Promise<string> {
  if (spec.path) return new URL(spec.path, site.baseUrl).toString();
  // Single-item inventory changes daily: take the first item for sale in the collection.
  const res = await request.get(new URL(`/collections/${spec.productFrom}/products.json?limit=10`, site.baseUrl).toString());
  const products = ((await res.json()) as { products: Array<{ handle: string; variants: Array<{ available: boolean }> }> }).products;
  const p = products.find((x) => x.variants.some((v) => v.available)) ?? products[0];
  if (!p) throw new Error(`No product found in collection ${spec.productFrom}`);
  return new URL(`/products/${p.handle}`, site.baseUrl).toString();
}

const readJson = (f: string): Record<string, Record<Profile, Metrics>> => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return {}; } };

test.describe('performance', () => {
  test.setTimeout(20 * 60_000);

  for (const spec of PAGES) {
    test(`${spec.name}: page speed (desktop + mobile) @perf`, async ({ browser, site, request }, ti) => {
      test.skip(site.id !== 'ezpawn', 'Performance tests run for another site (EZPAWN only)');
      const url = await resolveUrl(site, spec, request);
      const result = {} as Record<Profile, Metrics>;
      for (const profile of ['desktop', 'mobile'] as Profile[]) {
        const runs: Metrics[] = [];
        for (let i = 0; i < RUNS; i++) runs.push(await measureOnce(browser, site, url, profile, ti));
        const keys = Object.keys(runs[0]) as Array<keyof Metrics>;
        result[profile] = round(Object.fromEntries(keys.map((k) => [k, median(runs.map((r) => r[k]))])) as unknown as Metrics);
      }

      // Save this run for the dashboard / comparisons.
      const report = readJson(REPORT_FILE);
      report[spec.name] = result;
      fs.mkdirSync(path.dirname(REPORT_FILE), { recursive: true });
      fs.writeFileSync(REPORT_FILE, JSON.stringify(report, null, 1));

      const baseline = readJson(BASELINE_FILE);
      if (process.env.UPDATE_PERF_BASELINE === '1') {
        baseline[spec.name] = result;
        fs.writeFileSync(BASELINE_FILE, JSON.stringify(baseline, null, 1) + '\n');
      }
      const base = baseline[spec.name];
      for (const profile of ['desktop', 'mobile'] as Profile[]) {
        const m = result[profile];
        ti.annotations.push({
          type: 'performance',
          description: `${profile}: LCP ${m.lcpMs} ms (${rate('lcpMs', m.lcpMs)}), TBT ${m.tbtMs} ms (${rate('tbtMs', m.tbtMs)}), CLS ${m.cls} (${rate('cls', m.cls)}), ${m.kb} KB in ${m.requests} requests (third-party ${m.thirdPartyKb} KB / ${m.thirdPartyRequests}), load ${m.loadMs} ms`,
        });
        if (!base) continue;
        for (const [k, lim] of Object.entries(LIMITS) as Array<[keyof typeof LIMITS, (typeof LIMITS)[keyof typeof LIMITS]]>) {
          const before = base[profile][k]; const now = m[k];
          const worse = now > before * lim.ratio && now - before > lim.abs;
          verify(ti, !worse, {
            area: 'Performance', url, severity: k === 'lcpMs' || k === 'tbtMs' ? 'Medium' : 'Low', owner: 'Ecommerce dev',
            title: `${spec.name} (${profile}): ${lim.label} slower than baseline`,
            expected: `At most ${Math.round(Math.max(before * lim.ratio, before + lim.abs) * 1000) / 1000}${lim.unit ? ' ' + lim.unit : ''} (baseline ${before}${lim.unit ? ' ' + lim.unit : ''})`,
            actual: `${now}${lim.unit ? ' ' + lim.unit : ''} (median of ${RUNS} loads)`,
            steps: `Open ${url} on ${profile === 'mobile' ? 'a simulated phone on slow 4G with 4x slower CPU' : 'desktop'}, ${RUNS} times, cache off.`,
          });
        }
      }
      if (!base) ti.annotations.push({ type: 'coverage', description: 'No performance baseline yet for this page: numbers recorded, no comparison made (UPDATE_PERF_BASELINE=1 saves them).' });
    });
  }
});
