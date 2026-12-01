import fs from 'fs';
import path from 'path';
import AxeBuilder from '@axe-core/playwright';
import { test } from '../src/fixtures';
import { loadSites, snapshotSlug } from '../src/config/load';
import { recordFinding, verify } from '../src/findings/finding';

/**
 * Accessibility: scans each key page (desktop) with axe against WCAG 2.0/2.1
 * (sighted-shopper rules only; see IN_SCOPE_RULES)
 * A and AA, and compares with the approved baseline in
 * baselines/<site>/a11y.json (rule → impact, affected elements per page).
 *
 *   Capture / accept:  npm run a11y:baseline   (writes the baseline; commit to approve)
 *   Check:             npm run test:a11y
 *
 * New rules, or more affected elements for an existing rule, are findings:
 * High for critical/serious impact, Needs review otherwise. Issues already in
 * the baseline are listed as known so they stay visible until fixed.
 * Read-only: pages are opened and scanned; nothing is clicked or submitted.
 */

const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];
/**
 * Scope set by the QA owner (2026-12-01): screen-reader (blind shopper) checks are
 * out of scope for now. Only rules that affect sighted shoppers run:
 * zoom on mobile, text contrast, and keyboard access. To bring screen-reader
 * checks back, remove this list and the .withRules() call below.
 */
const IN_SCOPE_RULES = ['meta-viewport', 'meta-viewport-large', 'color-contrast', 'scrollable-region-focusable', 'frame-focusable-content'];
type PageIssues = Record<string, { impact: string; count: number; help: string }>;
type Baseline = Record<string, PageIssues>;

for (const s of loadSites()) {
  const file = path.join(__dirname, '..', 'baselines', s.id, 'a11y.json');
  const pages = [
    ...s.keyPages.filter((p) => (p.expectStatus ?? 200) === 200).map((p) => ({ name: p.name, path: p.path as string | undefined, collection: undefined as string | undefined })),
    ...(s.snapshot?.productSamples ?? []).map((p) => ({ name: p.name, path: undefined, collection: p.collection })),
  ];

  test.describe(`accessibility ${s.id}`, () => {
    test.skip(({ site }) => site.id !== s.id, 'Belongs to another site');

    test('key pages have no new accessibility issues @a11y', async ({ page, site }, ti) => {
      test.setTimeout(pages.length * 60_000);
      const update = ti.config.updateSnapshots === 'all' || ti.config.updateSnapshots === 'changed';
      const baseline: Baseline = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {};
      const current: Baseline = {};

      for (const p of pages) {
        await test.step(p.name, async () => {
          let url = p.path ? site.baseUrl + p.path : '';
          if (!url && p.collection) {
            const res = await page.request.get(`${site.baseUrl}/collections/${p.collection}/products.json?limit=1`);
            const handle = res.ok() ? (await res.json()).products?.[0]?.handle : undefined;
            if (!handle) return;
            url = `${site.baseUrl}/products/${handle}`;
          }
          await page.goto(url, { waitUntil: 'load', timeout: 45_000 }).catch(() => undefined);
          await page.waitForLoadState('networkidle', { timeout: 8_000 }).catch(() => undefined);
          const result = await new AxeBuilder({ page }).withTags(TAGS).withRules(IN_SCOPE_RULES).analyze();
          const issues: PageIssues = {};
          for (const v of result.violations) issues[v.id] = { impact: v.impact ?? 'unknown', count: v.nodes.length, help: v.help };
          const slug = snapshotSlug(p.name);
          current[slug] = issues;
          if (update) return;

          const base = baseline[slug];
          if (!verify(ti, !!base, {
            area: 'Accessibility', title: `${p.name} has no accessibility baseline`, url, severity: 'Needs review',
            expected: path.relative(process.cwd(), file), actual: 'No baseline yet; run npm run a11y:baseline against production',
          })) return;
          const ignored = new Map((site.a11yIgnoreRules ?? []).map((r) => [r.rule, r.reason]));
          for (const [rule, v] of Object.entries(issues)) {
            if (ignored.has(rule)) continue;
            const before = base[rule];
            const finding = {
              area: 'Accessibility', url, fingerprint: `a11y:${slug}:${rule}`,
              steps: `Open ${url} and run an axe scan (WCAG 2.1 AA), rule "${rule}".`,
              notes: `${v.help}. See https://dequeuniversity.com/rules/axe/4.10/${rule}`,
            };
            if (!before || v.count > before.count) {
              verify(ti, false, {
                ...finding, title: `${p.name}: ${before ? 'more' : 'new'} "${rule}" accessibility issues (${v.impact})`,
                severity: v.impact === 'critical' || v.impact === 'serious' ? 'High' : 'Needs review',
                expected: before ? `At most ${before.count} element(s), as in the baseline` : 'No issues for this rule',
                actual: `${v.count} element(s) affected`,
              });
            } else {
              recordFinding(ti, {
                ...finding, title: `${p.name}: "${rule}" accessibility issue (${v.impact}, in baseline)`, knownFinding: 'A11Y-BASELINE',
                severity: v.impact === 'critical' || v.impact === 'serious' ? 'High' : 'Medium',
                expected: 'No issues for this rule', actual: `${v.count} element(s) affected (baseline ${before.count})`,
              });
            }
          }
        });
      }

      if (update) {
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fs.writeFileSync(file, JSON.stringify(current, null, 2) + '\n');
      }
      const all = Object.values(current).flatMap((i) => Object.values(i));
      const by = (imp: string) => all.filter((v) => v.impact === imp).reduce((n, v) => n + v.count, 0);
      for (const r of site.a11yIgnoreRules ?? []) ti.annotations.push({ type: 'coverage', description: `Accessibility rule "${r.rule}" ignored: ${r.reason}` });
      ti.annotations.push({ type: 'coverage', description: `Accessibility: ${Object.keys(current).length} pages scanned; elements affected: critical ${by('critical')}, serious ${by('serious')}, moderate ${by('moderate')}, minor ${by('minor')}` });
    });
  });
}
