"""Scan Max Pawn product spec tables (what shoppers see on each product page) for data issues.

Reads the public catalog feed https://maxpawn.com/products.json (read-only, 1 request/second)
and the "tblSpecs" table inside each product description.

Checks:
  1. Attribute that does not belong to the product's category: "Voltage" on anything that is not
     electronics or instruments, or a label used on < 3% of that category's products.
  2. Same attribute listed twice.
  3. Placeholder value shown to shoppers (UNIDENTIFIED, CAN NOT FIND, N/A, undefined, ...).
  4. Title vs. table mismatch for ring size, karat and weight in grams.
  5. "Serial#" row shown on the public page (counted only; values are never written out).

Usage: python3 -I scripts/maxpawn-spec-table-scan.py <outdir>
"""
import collections, csv, html, json, os, re, sys, time, urllib.request
from datetime import datetime, timezone

out = sys.argv[1]
os.makedirs(out, exist_ok=True)
UA = {'User-Agent': 'Mozilla/5.0 (compatible; EZQA-Automation/0.1)'}
PLACEHOLDER = re.compile(r'^(unidentified|can ?not find|cannot find|not found|unknown|n/?a|none|null|undefined|-+|\?+|tbd|see description)$', re.I)
RARE = 0.03

products = []
for page in range(1, 101):
    req = urllib.request.Request(f'https://maxpawn.com/products.json?limit=250&page={page}', headers=UA)
    batch = json.load(urllib.request.urlopen(req, timeout=60))['products']
    if not batch:
        break
    products += batch
    time.sleep(1)

def specs(body):
    m = re.search(r'<table[^>]*tblSpecs[^>]*>(.*?)</table>', body or '', re.S | re.I)
    if not m:
        return []
    rows = []
    for tr in re.findall(r'<tr[^>]*>(.*?)</tr>', m.group(1), re.S | re.I):
        cells = [html.unescape(re.sub(r'<[^>]+>', '', c)).strip() for c in re.findall(r'<td[^>]*>(.*?)</td>', tr, re.S | re.I)]
        if len(cells) >= 2:
            rows.append((re.sub(r'\s+', ' ', cells[0]), re.sub(r'\s+', ' ', cells[1])))
    return rows

def category(p):
    c = [t.split('_', 1)[1] for t in p['tags'] if t.startswith('Category_') and len(t) > 9]
    return c[0] if c else '(no category)'

def is_serial(label):
    return label.replace(' ', '').lower().startswith('serial')

items = []
for p in products:
    rows = specs(p.get('body_html'))
    items.append({'p': p, 'cat': category(p), 'rows': rows})

# label frequency per category (count each label once per product)
freq = collections.defaultdict(collections.Counter)
size = collections.Counter()
for it in items:
    size[it['cat']] += 1
    for lab in {l for l, _ in it['rows']}:
        freq[it['cat']][lab] += 1

def base(it):
    p = it['p']
    return {'sku': ', '.join(sorted({v.get('sku') or '' for v in p['variants']} - {''})), 'product_id': p['id'], 'title': p['title'],
            'url': f"https://maxpawn.com/products/{p['handle']}", 'category': it['cat'],
            'in_stock': 'Yes' if any(v.get('available') for v in p['variants']) else 'No'}

def num(s):
    m = re.search(r'\d+(?:\.\d+)?', s or '')
    return float(m.group()) if m else None

out_rows = {'wrong_attribute': [], 'duplicate_row': [], 'placeholder': [], 'title_mismatch': []}
serial_rows = 0
for it in items:
    rows, cat, title = it['rows'], it['cat'], it['p']['title']
    labels = [l for l, _ in rows]
    for lab, val in rows:
        if is_serial(lab):
            serial_rows += 1
            if PLACEHOLDER.match(val):
                out_rows['placeholder'].append({**base(it), 'attribute': lab, 'value': val, 'detail': 'Serial# row shown with a placeholder value'})
            continue  # never record serial values
        share = freq[cat][lab] / size[cat] if size[cat] else 0
        if lab.lower() == 'voltage' and 'electronic' not in cat.lower() and 'instrument' not in cat.lower():
            out_rows['wrong_attribute'].append({**base(it), 'attribute': lab, 'value': val,
                'detail': f'"Voltage" on a {cat} product; value looks like a material'})
        elif size[cat] >= 20 and share < RARE:
            out_rows['wrong_attribute'].append({**base(it), 'attribute': lab, 'value': val,
                'detail': f'"{lab}" appears on {freq[cat][lab]} of {size[cat]} {cat} products ({share:.1%})'})
        if PLACEHOLDER.match(val):
            out_rows['placeholder'].append({**base(it), 'attribute': lab, 'value': val, 'detail': 'Placeholder value shown to shoppers'})
    for lab, n in collections.Counter(l for l in labels if not is_serial(l)).items():
        if n > 1:
            vals = [v for l, v in rows if l == lab]
            out_rows['duplicate_row'].append({**base(it), 'attribute': lab, 'value': ' | '.join(vals), 'detail': f'"{lab}" listed {n} times'})
    table = {l.lower(): v for l, v in rows}
    t = title.lower()
    m = re.search(r'size\s+(\d+(?:\.\d+)?)', t)
    rs = table.get('ring size')
    if m and rs and num(rs) is not None and abs(float(m.group(1)) - num(rs)) > 0.01:
        out_rows['title_mismatch'].append({**base(it), 'attribute': 'Ring Size', 'value': rs, 'detail': f'Title says size {m.group(1)}, table says {rs}'})
    m = re.search(r'\b(10|14|18|22|24)k\b', t)
    k = table.get('karat')
    if m and k and num(k) is not None and int(num(k)) != int(m.group(1)):
        out_rows['title_mismatch'].append({**base(it), 'attribute': 'Karat', 'value': k, 'detail': f'Title says {m.group(1)}K, table says {k}'})
    m = re.search(r'(\d+(?:\.\d+)?)\s*(?:g|gr|grams?)\b', t)
    w = next((v for l, v in rows if l.lower().startswith('weight')), None)
    if m and w and num(w) is not None and abs(float(m.group(1)) - num(w)) > 0.05:
        out_rows['title_mismatch'].append({**base(it), 'attribute': 'Weight (grams)', 'value': w, 'detail': f'Title says {m.group(1)} g, table says {w}'})

COLS = ['sku', 'product_id', 'title', 'url', 'category', 'in_stock', 'attribute', 'value', 'detail']
HEAD = {'sku': 'SKU', 'product_id': 'Shopify product ID', 'title': 'Product title', 'url': 'Product link', 'category': 'Category',
        'in_stock': 'In stock', 'attribute': 'Attribute (as shown)', 'value': 'Value (as shown)', 'detail': 'Why flagged'}
NAMES = {'wrong_attribute': 'Wrong attribute for category', 'duplicate_row': 'Attribute listed twice',
         'placeholder': 'Placeholder value shown', 'title_mismatch': 'Title vs table mismatch'}
for k, rows in out_rows.items():
    with open(f'{out}/{k}.csv', 'w', newline='', encoding='utf-8') as f:
        w = csv.DictWriter(f, fieldnames=COLS); w.writeheader(); w.writerows(rows)

with_table = sum(1 for it in items if it['rows'])
summary = {
    'read_at': datetime.now(timezone.utc).strftime('%Y-%m-%d %H:%M UTC'), 'products': len(items), 'with_spec_table': with_table,
    'serial_rows_shown': serial_rows,
    **{NAMES[k]: {'rows': len(v), 'products': len({r['product_id'] for r in v})} for k, v in out_rows.items()},
    'wrong_attribute_top': collections.Counter(f"{r['category']}: {r['attribute']}" for r in out_rows['wrong_attribute']).most_common(25),
    'placeholder_top': collections.Counter(f"{r['attribute']} = {r['value']}" for r in out_rows['placeholder']).most_common(15),
    'duplicate_top': collections.Counter(r['attribute'] for r in out_rows['duplicate_row']).most_common(10),
    'mismatch_top': collections.Counter(r['attribute'] for r in out_rows['title_mismatch']).most_common(),
}
json.dump(summary, open(f'{out}/summary.json', 'w'), indent=1)

from openpyxl import Workbook
from openpyxl.styles import Font, PatternFill
from openpyxl.utils import get_column_letter
wb = Workbook(); ws = wb.active; ws.title = 'Summary'
ws.append(['Max Pawn product spec tables: data issues shown to shoppers']); ws['A1'].font = Font(bold=True, size=14)
ws.append([f"Source: https://maxpawn.com/products.json, table 'tblSpecs' in each description, read {summary['read_at']}. Serial values are never included."])
ws.append([]); ws.append(['Check', 'Rows', 'Products']); [setattr(c, 'font', Font(bold=True)) for c in ws[4]]
for k in out_rows:
    ws.append([NAMES[k], summary[NAMES[k]]['rows'], summary[NAMES[k]]['products']])
ws.append(['Serial# row shown on the page', serial_rows, ''])
ws.append(['Products scanned / with a spec table', len(items), with_table])
ws.append([]); ws.append(['Most common wrong attributes (category: attribute)', 'Rows']); ws.cell(ws.max_row, 1).font = Font(bold=True)
for k, n in summary['wrong_attribute_top']:
    ws.append([k, n])
ws.column_dimensions['A'].width = 60; ws.column_dimensions['B'].width = 10; ws.column_dimensions['C'].width = 10
fill = PatternFill('solid', start_color='0B2E59')
widths = {'sku': 15, 'product_id': 16, 'title': 58, 'url': 48, 'category': 18, 'in_stock': 9, 'attribute': 20, 'value': 26, 'detail': 52}
for k, rows in out_rows.items():
    s = wb.create_sheet(NAMES[k][:31]); s.append([HEAD[c] for c in COLS])
    for c in s[1]:
        c.font = Font(bold=True, color='FFFFFF'); c.fill = fill
    for r in rows:
        s.append([r[c] for c in COLS])
        cell = s.cell(row=s.max_row, column=COLS.index('url') + 1); cell.hyperlink = r['url']; cell.font = Font(color='0563C1', underline='single')
    for i, c in enumerate(COLS, 1):
        s.column_dimensions[get_column_letter(i)].width = widths[c]
    s.freeze_panes = 'A2'; s.auto_filter.ref = s.dimensions
wb.save(f'{out}/maxpawn-spec-table-issues.xlsx')
print(json.dumps({k: v for k, v in summary.items() if not k.endswith('_top')}, indent=1))
for k in ('wrong_attribute_top', 'placeholder_top', 'duplicate_top', 'mismatch_top'):
    print(k, summary[k][:12])
