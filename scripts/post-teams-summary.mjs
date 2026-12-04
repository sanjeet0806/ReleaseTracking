#!/usr/bin/env node
/**
 * Posts the latest QA run summary to Microsoft Teams through a Workflows webhook
 * ("Send webhook alerts to a channel / chat"), as an Adaptive Card.
 *
 *   npm run notify:teams                 # post the newest run in dashboard/runs/
 *   node scripts/post-teams-summary.mjs --dry-run       # print the payload, send nothing
 *   node scripts/post-teams-summary.mjs --only-on-issues  # post only if a test failed or a finding is new
 *   node scripts/post-teams-summary.mjs --note "text"     # add a highlighted line at the top (e.g. a correction)
 *
 * Headline totals use the same rule as the dashboard (latest result of every test across all runs);
 * today's daily check is shown separately below them.
 *
 * The webhook URL is a secret: read from TEAMS_WEBHOOK_URL (environment variable or a git-ignored .env).
 * Never commit it. The message carries counts, test names and finding titles only: no serial
 * numbers, personal data or security details (security findings are shown as a count).
 */
import fs from 'fs';
import path from 'path';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const args = process.argv.slice(2);
const DRY = args.includes('--dry-run');
const ONLY_ISSUES = args.includes('--only-on-issues');
const DASHBOARD_URL = process.env.QA_DASHBOARD_URL || 'https://ezshow.app/sanjeet_tiwari/shopify-maxpawn-qa';

function parseCsv(text) {
  const rows = []; let row = []; let f = ''; let q = false;
  text = text.replace(/^﻿/, '');
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"' && text[i + 1] === '"') { f += '"'; i++; } else if (c === '"') q = false; else f += c; }
    else if (c === '"') q = true;
    else if (c === ',') { row.push(f); f = ''; }
    else if (c === '\n') { row.push(f); rows.push(row); row = []; f = ''; }
    else if (c !== '\r') f += c;
  }
  if (f !== '' || row.length) { row.push(f); rows.push(row); }
  const [head, ...body] = rows.filter((r) => r.length > 1 || r[0] !== '');
  return body.map((r) => Object.fromEntries(head.map((h, i) => [h, r[i] ?? ''])));
}

function webhookUrl() {
  if (process.env.TEAMS_WEBHOOK_URL) return process.env.TEAMS_WEBHOOK_URL.trim();
  const envFile = path.join(ROOT, '.env');
  if (fs.existsSync(envFile)) {
    const m = /^TEAMS_WEBHOOK_URL=(.+)$/m.exec(fs.readFileSync(envFile, 'utf8'));
    if (m) return m[1].trim().replace(/^['"]|['"]$/g, '');
  }
  return '';
}

// Newest run file = this run.
const runsDir = path.join(ROOT, 'dashboard', 'runs');
const runFile = fs.readdirSync(runsDir).filter((f) => f.endsWith('.csv')).sort().at(-1);
if (!runFile) throw new Error('No run files in dashboard/runs/');
const run = parseCsv(fs.readFileSync(path.join(runsDir, runFile), 'utf8'));
const runId = run[0]?.run_id ?? runFile;

// Newest findings CSV from the same run (reports/findings-*.csv), if present.
const reportsDir = path.join(ROOT, 'reports');
const findingsFile = fs.existsSync(reportsDir) ? fs.readdirSync(reportsDir).filter((f) => /^findings-.*\.csv$/.test(f)).sort().at(-1) : undefined;
const runFindings = findingsFile ? parseCsv(fs.readFileSync(path.join(reportsDir, findingsFile), 'utf8')) : [];
const newFindings = runFindings.filter((r) => /^new$/i.test(r.Status || ''));

// Open findings tracked by QA (dashboard/findings.csv).
const tracked = parseCsv(fs.readFileSync(path.join(ROOT, 'dashboard', 'findings.csv'), 'utf8'))
  .filter((f) => !/^(closed|deferred)/i.test(f.status));
const bySev = (s) => tracked.filter((f) => f.severity === s && !/security/i.test(f.area)).length;
const securityOpen = tracked.filter((f) => /security/i.test(f.area)).length;

// Overall status, same rule as the dashboard: the latest result per site + test across all saved runs.
const allRuns = fs.readdirSync(runsDir).filter((f) => f.endsWith('.csv')).sort();
const latest = new Map();
for (const f of allRuns) for (const r of parseCsv(fs.readFileSync(path.join(runsDir, f), 'utf8'))) latest.set(`${r.site}|${r.test}`, r);
const overallRows = [...latest.values()];
const NOTE = (() => { const i = args.indexOf('--note'); return i >= 0 ? args[i + 1] : ''; })();

const sites = [...new Set([...overallRows.map((r) => r.site), ...run.map((r) => r.site)])];
const overall = sites.map((site) => {
  const rows = overallRows.filter((r) => r.site === site);
  const passed = rows.filter((r) => r.status === 'Passed').length;
  const failedRows = rows.filter((r) => r.status === 'Failed');
  const counted = passed + failedRows.length;
  return { site, passed, failed: failedRows.length, counted, pct: counted ? Math.round((passed / counted) * 100) : 0, failedRows };
});
const per = sites.map((site) => {
  const rows = run.filter((r) => r.site === site);
  const n = (s) => rows.filter((r) => r.status === s).length;
  return { site, passed: n('Passed'), failed: n('Failed'), skipped: rows.length - n('Passed') - n('Failed'), failedTests: rows.filter((r) => r.status === 'Failed') };
});
const totalFailed = per.reduce((a, p) => a + p.failed, 0);
const totalPassed = per.reduce((a, p) => a + p.passed, 0);

if (ONLY_ISSUES && totalFailed === 0 && newFindings.length === 0) {
  console.log(`No failures and no new findings in ${runId}: nothing posted (--only-on-issues).`);
  process.exit(0);
}

const tag = (site) => (site === 'EZPAWN' ? 'EZPAWN [Shopify]' : site === 'Max Pawn' ? 'Max Pawn [Maxpawn]' : site);
const allPassed = overall.reduce((a, o) => a + o.passed, 0);
const allCounted = overall.reduce((a, o) => a + o.counted, 0);
const allFailed = overall.reduce((a, o) => a + o.failed, 0);
const ok = allFailed === 0 && totalFailed === 0;
const body = [];
if (NOTE) body.push({ type: 'TextBlock', text: NOTE, wrap: true, color: 'Attention', weight: 'Bolder' });
body.push(
  { type: 'TextBlock', size: 'Large', weight: 'Bolder', text: `${ok ? '✅' : '⚠️'} QA status: ${allPassed} of ${allCounted} tests passing (${allCounted ? Math.round((allPassed / allCounted) * 100) : 0}%)`, wrap: true },
  { type: 'TextBlock', isSubtle: true, spacing: 'None', text: `EZPAWN and Max Pawn production · same totals as the QA dashboard (latest result of every test)`, wrap: true },
  { type: 'FactSet', facts: overall.map((o) => ({ title: tag(o.site), value: `${o.passed} of ${o.counted} passing (${o.pct}%)${o.failed ? ` · ${o.failed} failing` : ''}` })) },
);
const overallFailedLines = overall.flatMap((o) => o.failedRows.map((t) => `- **${tag(o.site)}** · ${t.feature}: ${t.test} (last run ${t.run_at})`));
if (overallFailedLines.length) {
  body.push({ type: 'TextBlock', weight: 'Bolder', text: 'Currently failing', spacing: 'Medium' });
  body.push({ type: 'TextBlock', text: overallFailedLines.slice(0, 10).join('\n') + (overallFailedLines.length > 10 ? `\n- …and ${overallFailedLines.length - 10} more` : ''), wrap: true });
}
body.push({ type: 'TextBlock', weight: 'Bolder', text: `Today's daily check (smoke + price sanity) · ${runId}`, spacing: 'Medium', wrap: true });
body.push({ type: 'FactSet', facts: per.map((p) => ({ title: tag(p.site), value: `${p.passed} passed · ${p.failed} failed${p.skipped ? ` · ${p.skipped} not run` : ''}` })) });
const failedLines = per.flatMap((p) => p.failedTests.map((t) => `- **${tag(p.site)}** · ${t.feature}: ${t.test}`));
if (failedLines.length) {
  body.push({ type: 'TextBlock', weight: 'Bolder', text: 'Failed today', spacing: 'Medium' });
  body.push({ type: 'TextBlock', text: failedLines.slice(0, 10).join('\n') + (failedLines.length > 10 ? `\n- …and ${failedLines.length - 10} more` : ''), wrap: true });
}
body.push({ type: 'TextBlock', weight: 'Bolder', text: 'New findings today', spacing: 'Medium' });
body.push({
  type: 'TextBlock', wrap: true,
  text: newFindings.length
    ? newFindings.slice(0, 8).map((f) => `- **${f.Site}** · ${f['Suggested severity'] || ''} · ${f.Title}`).join('\n') + (newFindings.length > 8 ? `\n- …and ${newFindings.length - 8} more` : '')
    : 'None',
});
body.push({
  type: 'TextBlock', isSubtle: true, wrap: true, spacing: 'Medium',
  text: `Open findings tracked by QA: High ${bySev('High')} · Medium ${bySev('Medium')} · Low ${bySev('Low')}` + (securityOpen ? ` · Security ${securityOpen} (details shared separately)` : ''),
});
const card = {
  $schema: 'http://adaptivecards.io/schemas/adaptive-card.json', type: 'AdaptiveCard', version: '1.4', body,
  actions: [{ type: 'Action.OpenUrl', title: 'Open QA dashboard', url: DASHBOARD_URL }],
};
const payload = { type: 'message', attachments: [{ contentType: 'application/vnd.microsoft.card.adaptive', contentUrl: null, content: card }] };

if (DRY) { console.log(JSON.stringify(payload, null, 2)); process.exit(0); }
const url = webhookUrl();
if (!url) { console.error('TEAMS_WEBHOOK_URL is not set (environment variable or .env): nothing posted.'); process.exit(2); }
const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
const host = new URL(url).host;
if (!res.ok) { console.error(`Teams webhook returned ${res.status} from ${host}: ${(await res.text()).slice(0, 200)}`); process.exit(1); }
console.log(`Posted to Teams (${res.status}): overall ${allPassed}/${allCounted} passing; today ${totalPassed} passed, ${totalFailed} failed; ${newFindings.length} new findings.`);
