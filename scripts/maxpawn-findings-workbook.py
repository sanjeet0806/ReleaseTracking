"""One Excel workbook with every Max Pawn QA finding and the affected products.

Reads dashboard/findings.csv, dashboard/jira.csv, findings/evidence/QA-032/*.csv and the
public catalog feed https://maxpawn.com/products.json (read-only, 1 request/second).
Serial-number values are never written.

Usage: python3 -I scripts/maxpawn-findings-workbook.py <repo> <out.xlsx>
"""
import csv, json, os, re, sys, time, urllib.request
from datetime import datetime, timezone
from openpyxl import Workbook
from openpyxl.styles import Font, PatternFill, Alignment
from openpyxl.utils import get_column_letter

repo, out = sys.argv[1], sys.argv[2]
UA = {'User-Agent': 'Mozilla/5.0 (compatible; EZQA-Automation/0.1)'}
SEV = {'Critical': 0, 'High': 1, 'Medium': 2, 'Low': 3, 'Needs review': 4}

def read(path):
    return list(csv.DictReader(open(path, encoding='utf-8-sig'))) if os.path.exists(path) else []

findings = [f for f in read(f'{repo}/dashboard/findings.csv') if f['site'] in ('Max Pawn', 'Both')]
jira = {j['finding_id']: j for j in read(f'{repo}/dashboard/jira.csv') if j.get('finding_id')}

products = []
for page in range(1, 101):
    batch = json.load(urllib.request.urlopen(urllib.request.Request(f'https://maxpawn.com/products.json?limit=250&page={page}', headers=UA), timeout=60))['products']
    if not batch:
        break
    products += batch
    time.sleep(1)
read_at = datetime.now(timezone.utc).strftime('%Y-%m-%d %H:%M UTC')

def base(p):
    cat = next((t.split('_', 1)[1] for t in p['tags'] if t.startswith('Category_') and len(t) > 9), '')
    return {'SKU': ', '.join(sorted({v.get('sku') or '' for v in p['variants']} - {''})), 'Shopify product ID': p['id'], 'Product title': p['title'],
            'Product link': f"https://maxpawn.com/products/{p['handle']}", 'Category': cat or '(none)',
            'Price': ', '.join(sorted({v.get('price') for v in p['variants']})), 'In stock': 'Yes' if any(v.get('available') for v in p['variants']) else 'No',
            'Published': (p.get('published_at') or '')[:10]}

def serial_row(body):
    m = re.search(r'tblSpecs[^>]*>(.*?)</table>', body or '', re.S)
    if not m:
        return None
    for tr in re.findall(r'<tr[^>]*>(.*?)</tr>', m.group(1), re.S):
        c = [re.sub(r'<[^>]+>', '', x).strip() for x in re.findall(r'<td[^>]*>(.*?)</td>', tr, re.S)]
        if len(c) >= 2 and c[0].replace(' ', '').lower().startswith('serial'):
            return c[1]
    return None

PH = re.compile(r'^(unidentified|can ?not find|cannot find|not found|unknown|n/?a|none|-+)$', re.I)
detail = {}
# QA-030: incomplete tags (no category / undefined_ tags); pendingtagsetup is intentional and not reported
rows = []
for p in products:
    undef = [t for t in p['tags'] if t.lower().startswith('undefined_')]
    nocat = not any(t.startswith('Category_') and len(t) > 9 for t in p['tags'])
    if undef or nocat:
        rows.append({**base(p), 'No category': 'Yes' if nocat else '', 'Tags named undefined_': ' | '.join(undef)})
detail['QA-030'] = ('QA-030 incomplete tags', rows)
# QA-031: jewelry not findable by KARAT filter
rows = []
for p in products:
    t = p['tags']
    if 'Category_Jewelry' not in t or any(x.startswith('Karat_') for x in t):
        continue
    u = [x for x in t if x.startswith('undefined_') and ('K (' in x or x.endswith('K'))]
    km = re.search(r'\b(10|14|18|22|24)k\b', p['title'].lower())
    rows.append({**base(p), 'Karat in title': f'{km.group(1)}K' if km else '', 'Karat only in undefined_ tag': ' | '.join(u),
                 'Has Stone_ tag': 'Yes' if any(x.startswith('Stone_') for x in t) else 'No',
                 'Awaiting manual review': 'Yes' if 'pendingtagsetup' in t else ''})
detail['QA-031'] = ('QA-031 not in KARAT filter', rows)
# QA-033: serial row shown on product page (value never written)
rows = []
for p in products:
    v = serial_row(p.get('body_html'))
    if v is not None and v.strip() and not PH.match(v.strip()):
        rows.append({**base(p), 'Serial# row shown': 'Yes (value withheld)'})
detail['QA-033'] = ('QA-033 serial shown on page', rows)
# QA-032: from the spec-table scan
for key, name in [('wrong_attribute', 'QA-032 wrong attribute'), ('title_mismatch', 'QA-032 title vs table'),
                  ('duplicate_row', 'QA-032 listed twice'), ('placeholder', 'QA-032 placeholder values')]:
    # One row per product: a product with several problem rows (e.g. two Voltage rows) is listed once,
    # with every attribute = value and reason combined.
    grouped = {}
    for r in read(f'{repo}/findings/evidence/QA-032/{key}.csv'):
        g = grouped.setdefault(r['product_id'], {'SKU': r['sku'], 'Shopify product ID': r['product_id'], 'Product title': r['title'],
                                                 'Product link': r['url'], 'Category': r['category'], 'In stock': r['in_stock'],
                                                 'Issues on the page (attribute = value)': [], 'Why flagged': []})
        g['Issues on the page (attribute = value)'].append(f"{r['attribute']} = {r['value'] or '(blank)'}")
        if r['detail'] not in g['Why flagged']:
            g['Why flagged'].append(r['detail'])
    rows = []
    for g in grouped.values():
        g['Number of issues'] = len(g['Issues on the page (attribute = value)'])
        g['Issues on the page (attribute = value)'] = ' | '.join(g['Issues on the page (attribute = value)'])
        g['Why flagged'] = ' | '.join(g['Why flagged'])
        rows.append(g)
    detail[f'QA-032:{key}'] = (name, rows)

counts = {'QA-030': len(detail['QA-030'][1]), 'QA-031': len(detail['QA-031'][1]), 'QA-033': len(detail['QA-033'][1]),
          'QA-032': len({r['Shopify product ID'] for k, (n, rs) in detail.items() if k.startswith('QA-032') for r in rs})}

wb = Workbook()
navy = PatternFill('solid', start_color='0B2E59')
def header(ws, cols):
    ws.append(cols)
    for c in ws[ws.max_row]:
        c.font = Font(bold=True, color='FFFFFF'); c.fill = navy; c.alignment = Alignment(vertical='center', wrap_text=True)

ws = wb.active; ws.title = 'All Max Pawn findings'
ws.append(['Max Pawn (maxpawn.com): QA findings']); ws['A1'].font = Font(bold=True, size=14)
ws.append([f'Production, automated QA suite. Product lists read from the public catalog at {read_at}. Severity is a QA suggestion; the "Your decision" column is for the product owner. Serial-number values are never included.'])
ws.append([])
cols = ['ID', 'Suggested severity', 'Status', 'Site', 'Area', 'Finding', 'Products affected', 'Detail tab', 'Jira ticket', 'Found on', 'Your decision', 'Notes']
header(ws, cols)
def order(f):
    closed = bool(re.match(r'(closed|deferred)', f['status'], re.I))
    return (closed, SEV.get(f['severity'], 9), f['id'])
tabs = {'QA-030': detail['QA-030'][0], 'QA-031': detail['QA-031'][0], 'QA-033': detail['QA-033'][0], 'QA-032': 'QA-032 (4 tabs)'}
for f in sorted(findings, key=order):
    j = jira.get(f['id'])
    ws.append([f['id'], f['severity'], f['status'], f['site'], f['area'], f['title'], counts.get(f['id'], ''), tabs.get(f['id'], ''),
               f"{j['key']} ({j['status']})" if j else '', f['found_on'], '', ''])
    if re.match(r'(closed|deferred)', f['status'], re.I):
        for c in ws[ws.max_row]:
            c.font = Font(color='808080')
for i, w in enumerate([9, 11, 26, 10, 18, 90, 11, 26, 16, 11, 18, 30], 1):
    ws.column_dimensions[get_column_letter(i)].width = w
for row in ws.iter_rows(min_row=5):
    for c in row:
        c.alignment = Alignment(vertical='top', wrap_text=True)
ws.freeze_panes = 'A5'; ws.auto_filter.ref = f'A4:{get_column_letter(len(cols))}{ws.max_row}'

for key, (name, rows) in detail.items():
    s = wb.create_sheet(name[:31])
    if not rows:
        s.append(['No products affected at the time of reading.']); continue
    cols = list(rows[0].keys()); header(s, cols)
    for r in rows:
        s.append([r[c] for c in cols])
        if 'Product link' in cols:
            cell = s.cell(row=s.max_row, column=cols.index('Product link') + 1); cell.hyperlink = r['Product link']; cell.font = Font(color='0563C1', underline='single')
    for i, c in enumerate(cols, 1):
        s.column_dimensions[get_column_letter(i)].width = {'Product title': 58, 'Product link': 46, 'Why flagged': 50, 'Tags named undefined_': 40,
                                                          'Karat only in undefined_ tag': 26, 'Issues on the page (attribute = value)': 46}.get(c, 15)
    s.freeze_panes = 'A2'; s.auto_filter.ref = s.dimensions

wb.save(out)
print(f'{len(findings)} findings; ' + ', '.join(f'{k}: {v} products' for k, v in counts.items()) + f'; catalog {len(products)}')
