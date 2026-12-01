import fs from 'fs';
import path from 'path';
import { test, expect, noteFallback } from '../src/fixtures';
import { useVendoredScripts } from '../src/browser/vendor';
import { loadSites, snapshotSlug } from '../src/config/load';
import { recordFinding, verify } from '../src/findings/finding';
import { capturePage, compareRecords, PageRecord, siteWideTechnical, SiteWideTechnical, templatize, VIEWPORTS } from '../src/snapshot/capture';

/**
 * Captures each key page in a real browser (desktop and mobile) and compares it
 * with the approved production baseline in baselines/<site>/snapshots/:
 * a screenshot (dynamic parts masked) and a page record (links, headings,
 * forms, components, structured data, console errors, failed requests).
 *
 *   Capture / accept:  npm run baseline:capture   (writes baselines; commit to approve)
 *   Compare:           TARGET_URL=https://... SITES=ezpawn npm run compare
 *
 * Read-only: pages are opened and scrolled; nothing is clicked or submitted.
 */

const BASELINE_DIR = path.join(__dirname, '..', 'baselines');

for (const s of loadSites().filter((x) => x.snapshot)) {
  const cfg = s.snapshot!;
  const pages = [
    ...s.keyPages.filter((p) => (p.expectStatus ?? 200) === 200).map((p) => ({ name: p.name, path: p.path as string | undefined, collection: undefined as string | undefined })),
    ...cfg.productSamples.map((p) => ({ name: p.name, path: undefined, collection: p.collection })),
  ];

  let siteWide: SiteWideTechnical | undefined;
  const snapDir = path.join(BASELINE_DIR, s.id, 'snapshots');
  const baselineSiteWide = () => siteWide ??= siteWideTechnical(
    fs.existsSync(snapDir) ? fs.readdirSync(snapDir).filter((f) => f.endsWith('.json')).map((f) => JSON.parse(fs.readFileSync(path.join(snapDir, f), 'utf8')) as PageRecord) : [],
  );

  test.describe(`snapshot ${s.id}`, () => {
    test.skip(({ site }) => site.id !== s.id, 'Belongs to another site');

    for (const p of pages) {
      const slug = snapshotSlug(p.name);
      test(`${p.name} matches the baseline @snapshot`, async ({ browser, site }, ti) => {
        test.setTimeout(300_000);
        const update = ti.config.updateSnapshots;
        let target = p.path ? site.baseUrl + p.path : '';
        let sampleProduct: { handle: string; title: string } | undefined;

        for (const vp of VIEWPORTS) {
          await test.step(`${p.name} (${vp.id})`, async () => {
            const ctx = await browser.newContext({ ...vp.options, userAgent: vp.options.userAgent ?? site.run.userAgent });
            await useVendoredScripts(ctx, (url) => noteFallback(ti, url));
            try {
              const page = await ctx.newPage();
              if (!target && p.collection) {
                // Pick the product once so both viewports show the same item.
                const res = await page.request.get(`${site.baseUrl}/collections/${p.collection}/products.json?limit=1`);
                const product = res.ok() ? (await res.json()).products?.[0] : undefined;
                const handle: string | undefined = product?.handle;
                if (!verify(ti, !!handle, {
                  area: 'Snapshot', title: `${p.name}: no product found to capture`, url: res.url(),
                  expected: `At least one product in collection "${p.collection}"`, actual: `HTTP ${res.status()}, no product`, severity: 'High',
                })) return;
                sampleProduct = { handle: handle as string, title: product.title ?? "" };
                target = `${site.baseUrl}/products/${handle}`;
              }

              let record = await capturePage(page, target, cfg);
              if (sampleProduct) {
                record = templatize(record, sampleProduct.handle, sampleProduct.title);
                record.info.sampleProduct = sampleProduct.handle;
              }
              const file = path.join(BASELINE_DIR, site.id, 'snapshots', `${slug}-${vp.id}.json`);
              const exists = fs.existsSync(file);

              // Screenshot (Playwright stores/compares it under the same folder; see snapshotPathTemplate).
              // Search-result grids grow as more products load (infinite scroll), so those pages are
              // compared above the fold only; the page record still covers the rest of the page.
              const fullPage = record.structure.components['Search results grid'] !== 'visible';
              const errorsBefore = ti.errors.length;
              await expect.soft(page).toHaveScreenshot(`${slug}-${vp.id}.png`, {
                fullPage, mask: [page.locator(cfg.masks.join(','))], animations: 'disabled', timeout: 30_000,
              });
              if (ti.errors.length > errorsBefore && exists) {
                recordFinding(ti, {
                  area: 'Visual', title: `${p.name} (${vp.id}) looks different from the baseline`, url: target, fingerprint: `snapshot:${slug}:${vp.id}:visual`, severity: 'Needs review',
                  expected: 'Screenshot matches the baseline (masked areas ignored)', actual: 'Pixel difference above tolerance; see the HTML report for expected / actual / diff images',
                  steps: 'npx playwright show-report reports/html → open this test → compare the images.', owner: 'QA',
                });
              }

              if (update === 'all' || update === 'changed' || (update === 'missing' && !exists)) {
                fs.mkdirSync(path.dirname(file), { recursive: true });
                fs.writeFileSync(file, JSON.stringify(record, null, 2) + '\n');
                return;
              }
              if (!verify(ti, exists, {
                area: 'Snapshot', title: `${p.name} (${vp.id}) has no baseline`, url: target, severity: 'Needs review',
                expected: path.relative(process.cwd(), file), actual: 'No baseline yet; run npm run baseline:capture against production',
              })) return;

              const base = JSON.parse(fs.readFileSync(file, 'utf8')) as PageRecord;
              ti.attachments.push({ name: `${slug}-${vp.id}-record.json`, contentType: 'application/json', body: Buffer.from(JSON.stringify(record, null, 2)) });
              for (const d of compareRecords(base, record, baselineSiteWide())) {
                verify(ti, false, {
                  area: d.kind === 'technical' ? 'Technical' : 'Page structure',
                  title: `${p.name} (${vp.id}): ${d.field} changed`,
                  url: target, fingerprint: `snapshot:${slug}:${vp.id}:${d.field}`, expected: 'Same as production baseline', actual: d.summary,
                  severity: d.blocking ? 'High' : 'Needs review', owner: 'QA',
                  notes: d.blocking ? 'Likely defect: blocks accepting this build as the new baseline.' : 'Change to review: accept if intended.',
                });
              }
            } finally {
              await ctx.close();
            }
          });
        }
      });
    }
  });
}
