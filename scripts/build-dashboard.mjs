#!/usr/bin/env node
/**
 * Builds the single-file QA dashboard (reports/dashboard.html) for EZShow.
 *
 *   npm run dashboard            # add the last run (reports/results.json) and build
 *   node scripts/build-dashboard.mjs --no-import   # build from saved runs only
 *
 * Inputs (all in dashboard/):
 *   runs/<run>.csv   one file per run; the latest result per site + test wins
 *   coverage.csv     feature coverage plan per site (status, what is checked, gap)
 *   findings.csv     open findings
 *   template.html    the page; data is injected at DATA_PLACEHOLDER
 */
import fs from 'fs';
import path from 'path';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const DIR = path.join(ROOT, 'dashboard');
const RUNS = path.join(DIR, 'runs');
const SITE = { ezpawn: 'EZPAWN', maxpawn: 'Max Pawn' };
const SPEC_FEATURE = { health: 'Site health', catalog: 'Catalog & product data', content: 'Content & policies', search: 'Search', snapshot: 'Visual & page structure', a11y: 'Accessibility', price: 'Price sanity', perf: 'Performance' };
const E2E_FEATURE = [
  ['search: autocomplete', 'Search'], ['search: sort', 'Sorting'], ['search: apply and clear', 'Filters'],
  ['location:', 'Zip & radius'], ['wishlist:', 'Wishlist'], ['cart:', 'Cart'],
];
const COLUMNS = ['run_id', 'run_at', 'site', 'feature', 'suite', 'test', 'status', 'seconds', 'note'];

// --- CSV -------------------------------------------------------------------
function parseCsv(text) {
  const rows = []; let row = []; let f = ''; let q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"' && text[i + 1] === '"') { f += '"'; i++; } else if (c === '"') q = false; else f += c;
    } else if (c === '"') q = true;
    else if (c === ',') { row.push(f); f = ''; }
    else if (c === '\n') { row.push(f); rows.push(row); row = []; f = ''; }
    else if (c !== '\r') f += c;
  }
  if (f !== '' || row.length) { row.push(f); rows.push(row); }
  const [head, ...body] = rows.filter((r) => r.length > 1 || r[0] !== '');
  return body.map((r) => Object.fromEntries(head.map((h, i) => [h, r[i] ?? ''])));
}
const cell = (v) => (/[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v ?? ''));
const toCsv = (rows, cols) => [cols.join(','), ...rows.map((r) => cols.map((c) => cell(r[c])).join(','))].join('\n') + '\n';

// --- Import the last Playwright run (reports/results.json) ------------------
function importResults(file) {
  if (!fs.existsSync(file)) return null;
  const report = JSON.parse(fs.readFileSync(file, 'utf8'));
  const started = new Date(report.stats?.startTime ?? fs.statSync(file).mtime);
  const runAt = started.toISOString().slice(0, 16).replace('T', ' ');
  const runId = `${runAt} UTC`;
  const rows = [];
  const walk = (suite, titles) => { // titles: describe blocks (not used in names, which stay stable across runs)
    const t = suite.title ? [...titles, suite.title] : titles;
    for (const spec of suite.specs ?? []) {
      const specName = path.basename(spec.file ?? suite.file ?? '').replace('.spec.ts', '');
      if (specName === '00-config' || specName === 'unit-helpers') continue;
      for (const test of spec.tests ?? []) {
        const siteId = test.projectName;
        if (!test.results?.length) continue; // listed but not run (e.g. playwright test --list)
        const last = test.results?.at(-1);
        const skipReason = [...(test.annotations ?? []), ...(last?.annotations ?? [])].find((a) => a.type === 'skip')?.description ?? '';
        if (/another site/i.test(skipReason)) continue; // cross-site placeholder, not a real test
        const name = spec.title.replace(/\s*@\w+/g, '').trim();
        let feature = SPEC_FEATURE[specName] ?? 'Other';
        let testName = name;
        if (specName === 'e2e') feature = E2E_FEATURE.find(([k]) => name.startsWith(k))?.[1] ?? 'Other';
        if (specName === 'snapshot') testName = `${name.replace(' matches the baseline', '')}: desktop + mobile match baseline`;
        const status = { expected: 'Passed', flaky: 'Passed', unexpected: 'Failed', skipped: skipReason ? 'Not applicable' : 'Skipped' }[test.status] ?? test.status;
        rows.push({
          run_id: runId, run_at: runAt.slice(0, 10), site: SITE[siteId] ?? siteId, feature,
          suite: specName === 'e2e' ? 'Shopper journeys (E2E)' : specName === 'snapshot' ? 'Visual & page structure' : specName === 'a11y' ? 'Accessibility (axe, WCAG 2.1 AA)' : 'Regression checks',
          test: testName.charAt(0).toUpperCase() + testName.slice(1), status,
          seconds: last?.duration ? (last.duration / 1000).toFixed(1) : '',
          note: test.status === 'flaky' ? 'Passed on retry' : skipReason,
        });
      }
    }
    for (const s of suite.suites ?? []) walk(s, t);
  };
  for (const s of report.suites ?? []) walk(s, []);
  if (!rows.length) return null;
  const out = path.join(RUNS, `${runAt.replace(/[: ]/g, '-')}.csv`);
  fs.mkdirSync(RUNS, { recursive: true });
  fs.writeFileSync(out, toCsv(rows, COLUMNS));
  return { out, count: rows.length };
}

// --- Build ------------------------------------------------------------------
const args = process.argv.slice(2);
if (!args.includes('--no-import')) {
  const imported = importResults(path.join(ROOT, 'reports', 'results.json'));
  if (imported) console.log(`Imported ${imported.count} results into ${path.relative(ROOT, imported.out)}`);
}
const runFiles = fs.existsSync(RUNS) ? fs.readdirSync(RUNS).filter((f) => f.endsWith('.csv')).sort() : [];
if (!runFiles.length) throw new Error('No runs in dashboard/runs/. Run the tests first.');
const latest = new Map();
for (const f of runFiles) for (const r of parseCsv(fs.readFileSync(path.join(RUNS, f), 'utf8'))) latest.set(`${r.site}|${r.test}`, r);
const tests = [...latest.values()];

const coverage = parseCsv(fs.readFileSync(path.join(DIR, 'coverage.csv'), 'utf8')).map((c) => ({
  ...c, tests_run: tests.filter((t) => t.site === c.site && t.feature === c.feature && (t.status === 'Passed' || t.status === 'Failed')).length,
}));
const findings = parseCsv(fs.readFileSync(path.join(DIR, 'findings.csv'), 'utf8'));
// Jira tickets under the QA epic (dashboard/jira.csv, refreshed from Jira); a ticket is linked to a
// finding by "[QA-xxx]" in its title.
const jiraFile = path.join(DIR, 'jira.csv');
const jira = fs.existsSync(jiraFile) ? parseCsv(fs.readFileSync(jiraFile, 'utf8')) : [];
const JIRA_BASE = 'https://ezcorp.atlassian.net/browse/';
for (const f of findings) {
  const t = jira.find((j) => j.finding_id === f.id || (j.finding_id || '').split(/[ ;/]+/).includes(f.id));
  f.ticket = t ? t.key : '';
  f.ticket_status = t ? t.status : '';
}
// Depth: distinct checks in place per feature (dashboard/checks.csv, sites = Shopify | Maxpawn | Both).
const checksFile = path.join(DIR, 'checks.csv');
const checks = fs.existsSync(checksFile) ? parseCsv(fs.readFileSync(checksFile, 'utf8')) : [];
// Plain-language explanations for failed tests (dashboard/failure-notes.json), with images built into the page.
const notesFile = path.join(DIR, 'failure-notes.json');
const failureNotes = fs.existsSync(notesFile) ? JSON.parse(fs.readFileSync(notesFile, 'utf8')).map((n) => ({
  ...n,
  images: (n.images || []).filter((i) => fs.existsSync(path.join(DIR, i.file))).map((i) => ({
    caption: i.caption,
    src: `data:image/${i.file.endsWith('.png') ? 'png' : 'jpeg'};base64,${fs.readFileSync(path.join(DIR, i.file)).toString('base64')}`,
  })),
})) : [];
// Page speed (EZPAWN): keep each run's numbers in dashboard/runs/perf-<run>.json (committed with the run files),
// and show the newest next to the baseline.
const perfReport = path.join(ROOT, 'reports', 'perf-ezpawn.json');
if (fs.existsSync(perfReport)) {
  const stamp = new Date(fs.statSync(perfReport).mtime).toISOString().slice(0, 16).replace(/[:T]/g, '-');
  const target = path.join(RUNS, `perf-${stamp}.json`);
  if (!fs.existsSync(target) && !fs.readdirSync(RUNS).some((f) => f.startsWith('perf-') && fs.readFileSync(path.join(RUNS, f), 'utf8') === fs.readFileSync(perfReport, 'utf8'))) fs.copyFileSync(perfReport, target);
}
const perfRuns = fs.readdirSync(RUNS).filter((f) => /^perf-.*\.json$/.test(f)).sort();
const perfBaselineFile = path.join(ROOT, 'baselines', 'ezpawn', 'performance.json');
const performance = perfRuns.length ? {
  site: 'EZPAWN',
  run: perfRuns.at(-1).replace(/^perf-|\.json$/g, '').replace(/^(\d{4}-\d{2}-\d{2})-(\d{2})-(\d{2})$/, '$1 $2:$3 UTC'),
  latest: JSON.parse(fs.readFileSync(path.join(RUNS, perfRuns.at(-1)), 'utf8')),
  baseline: fs.existsSync(perfBaselineFile) ? JSON.parse(fs.readFileSync(perfBaselineFile, 'utf8')) : {},
} : null;
const data = { builtAt: new Date().toISOString(), jiraBase: JIRA_BASE, tests, coverage, findings, jira, checks, failureNotes, performance };

const template = fs.readFileSync(path.join(DIR, 'template.html'), 'utf8');
if (!template.includes('/*DATA_PLACEHOLDER*/null')) throw new Error('template.html has no /*DATA_PLACEHOLDER*/null');
const html = template.replace('/*DATA_PLACEHOLDER*/null', () => JSON.stringify(data).replace(/</g, '\\u003c'));
const outFile = path.join(ROOT, 'reports', 'dashboard.html');
fs.mkdirSync(path.dirname(outFile), { recursive: true });
fs.writeFileSync(outFile, html);
const n = (s) => tests.filter((t) => t.status === s).length;
console.log(`Dashboard: ${path.relative(ROOT, outFile)} (${tests.length} tests from ${runFiles.length} run file(s): ${n('Passed')} passed, ${n('Failed')} failed; ${(html.length / 1024).toFixed(0)} KB)`);
