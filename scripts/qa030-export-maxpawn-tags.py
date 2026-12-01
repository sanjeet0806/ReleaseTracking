"""QA-030: full list of Max Pawn products with incomplete tag setup.

Reads https://maxpawn.com/products.json (public, read-only, 1 request/second).
Writes CSV + XLSX to the output folder. Serial-number tags are never written.
Usage: python3 -I qa030_export.py <outdir>
"""
import csv, json, os, sys, time, urllib.request
from datetime import datetime, timezone

out = sys.argv[1]
os.makedirs(out, exist_ok=True)
UA = {'User-Agent': 'Mozilla/5.0 (compatible; EZQA-Automation/0.1)'}
products = []
for page in range(1, 101):
    req = urllib.request.Request(f'https://maxpawn.com/products.json?limit=250&page={page}', headers=UA)
    batch = json.load(urllib.request.urlopen(req, timeout=60))['products']
    if not batch:
        break
    products += batch
    time.sleep(1)

def is_serial(t):
    return t.replace(' ', '').lower().startswith('serial')

rows = []
for p in products:
    tags = [t for t in p['tags'] if not is_serial(t)]
    cats = [t for t in tags if t.startswith('Category_') and len(t) > len('Category_')]
    undef = [t for t in tags if t.lower().startswith('undefined_')]
    pending = 'pendingtagsetup' in [t.lower() for t in tags]
    if not (pending or undef or not cats):
        continue
    skus = sorted({v.get('sku') or '' for v in p.get('variants', [])} - {''})
    prices = sorted({v.get('price') for v in p.get('variants', [])})
    available = any(v.get('available') for v in p.get('variants', []))
    store = [t.split('_', 1)[1] for t in tags if t.startswith('Store_')]
    rows.append({
        'sku': ', '.join(skus),
        'product_id': p['id'],
        'title': p['title'],
        'url': f"https://maxpawn.com/products/{p['handle']}",
        'store': ', '.join(store),
        'price': ', '.join(prices),
        'in_stock': 'Yes' if available else 'No',
        'no_category': 'Yes' if not cats else '',
        'category': ', '.join(c.split('_', 1)[1] for c in cats),
        'undefined_tags': ' | '.join(undef),
        'pendingtagsetup': 'Yes' if pending else '',
        'published': (p.get('published_at') or '')[:10],
        'updated': (p.get('updated_at') or '')[:10],
    })

COLS = list(rows[0].keys()) if rows else []
HEAD = {'sku': 'SKU', 'product_id': 'Shopify product ID', 'title': 'Product title', 'url': 'Product link', 'store': 'Store tag',
        'price': 'Price', 'in_stock': 'In stock', 'no_category': 'No category', 'category': 'Category',
        'undefined_tags': 'Tags named undefined_', 'pendingtagsetup': 'Tagged pendingtagsetup', 'published': 'Published', 'updated': 'Last updated'}
groups = {
    'No category': [r for r in rows if r['no_category']],
    'undefined_ tags': [r for r in rows if r['undefined_tags']],
    'pendingtagsetup': [r for r in rows if r['pendingtagsetup']],
}
stamp = datetime.now(timezone.utc).strftime('%Y-%m-%d %H:%M UTC')

with open(f'{out}/QA-030-maxpawn-tag-setup-all.csv', 'w', newline='', encoding='utf-8') as f:
    w = csv.DictWriter(f, fieldnames=COLS); w.writeheader(); w.writerows(rows)

from openpyxl import Workbook
from openpyxl.styles import Font, PatternFill, Alignment
from openpyxl.utils import get_column_letter
wb = Workbook()
ws = wb.active; ws.title = 'Summary'
ws.append(['QA-030: Max Pawn products with incomplete tag setup']); ws['A1'].font = Font(bold=True, size=14)
ws.append([f'Source: https://maxpawn.com/products.json (public product data), read {stamp}. Serial-number tags are excluded on purpose (see QA-004).'])
ws.append([])
ws.append(['Check', 'Products', 'Share of catalog', 'In stock']); [setattr(c, 'font', Font(bold=True)) for c in ws[4]]
total = len(products)
for name, g in groups.items():
    ws.append([name, len(g), f'{len(g) / total:.1%}', sum(1 for r in g if r['in_stock'] == 'Yes')])
ws.append(['Any of the above', len(rows), f'{len(rows) / total:.1%}', sum(1 for r in rows if r['in_stock'] == 'Yes')])
ws.append(['Catalog size', total, '', ''])
ws.append([])
ws.append(['Meaning'])
ws.append(['No category', 'No tag starting "Category_" - product may be missing from category pages and the CATEGORIES filter.'])
ws.append(['undefined_ tags', 'Tags whose name part was never filled in, e.g. "undefined_14K (.585)" instead of "Karat_14K (.585)".'])
ws.append(['pendingtagsetup', 'Product still carries the "pendingtagsetup" marker, which suggests tag setup was not completed.'])
ws.column_dimensions['A'].width = 22; ws.column_dimensions['B'].width = 12; ws.column_dimensions['C'].width = 16; ws.column_dimensions['D'].width = 10
fill = PatternFill('solid', start_color='0B2E59')
widths = {'sku': 16, 'product_id': 16, 'title': 60, 'url': 50, 'store': 10, 'price': 10, 'in_stock': 9, 'no_category': 11,
          'category': 18, 'undefined_tags': 40, 'pendingtagsetup': 14, 'published': 11, 'updated': 12}
for name, g in [('All affected', rows), *groups.items()]:
    s = wb.create_sheet(name[:31])
    s.append([HEAD[c] for c in COLS])
    for c in s[1]:
        c.font = Font(bold=True, color='FFFFFF'); c.fill = fill; c.alignment = Alignment(vertical='center')
    for r in g:
        s.append([r[c] for c in COLS])
        cell = s.cell(row=s.max_row, column=COLS.index('url') + 1); cell.hyperlink = r['url']; cell.font = Font(color='0563C1', underline='single')
    for i, c in enumerate(COLS, 1):
        s.column_dimensions[get_column_letter(i)].width = widths[c]
    s.freeze_panes = 'A2'; s.auto_filter.ref = s.dimensions
wb.save(f'{out}/QA-030-maxpawn-tag-setup.xlsx')
print(f'catalog {total}; affected {len(rows)}; ' + '; '.join(f'{k}: {len(v)}' for k, v in groups.items()))
print('rows without SKU:', sum(1 for r in rows if not r['sku']))
