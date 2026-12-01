"""QA-031: Max Pawn items missing from the KARAT filter (tag spelled karat_ instead of Karat_).

Reads https://maxpawn.com/products.json (public, read-only, 1 request/second).
Usage: python3 -I scripts/maxpawn-karat-filter-export.py <out.xlsx>
"""
import collections, json, re, sys, time, urllib.request
from openpyxl import Workbook
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.utils import get_column_letter

out = sys.argv[1]
UA = {'User-Agent': 'Mozilla/5.0 (compatible; EZQA-Automation/0.1)'}
prods = []
for page in range(1, 101):
    d = json.load(urllib.request.urlopen(urllib.request.Request(f'https://maxpawn.com/products.json?limit=250&page={page}', headers=UA), timeout=30))['products']
    if not d:
        break
    prods += d
    time.sleep(1)

def base(p):
    cat = next((t.split('_', 1)[1] for t in p['tags'] if t.startswith('Category_') and len(t) > 9), '(none)')
    return [', '.join(sorted({v.get('sku') or '' for v in p['variants']} - {''})), p['id'], p['title'], f"https://maxpawn.com/products/{p['handle']}", cat,
            ', '.join(sorted({v['price'] for v in p['variants']})), 'Yes' if any(v['available'] for v in p['variants']) else 'No']

low_rows, none_rows, vals = [], [], collections.Counter()
for p in prods:
    t = p['tags']
    cap = [x for x in t if x.startswith('Karat_')]
    low = [x for x in t if x.startswith('karat_')]
    if low and not cap:
        for x in low:
            vals[x.split('_', 1)[1]] += 1
        low_rows.append(base(p) + [' | '.join(low), ' | '.join('Karat_' + x.split('_', 1)[1] for x in low)])
    elif not low and not cap and 'Category_Jewelry' in t:
        km = re.search(r'\b(10|14|18|22|24)k\b', p['title'].lower())
        none_rows.append(base(p) + [f'{km.group(1)}K' if km else ''])

wb = Workbook(); ws = wb.active; ws.title = 'Read me'
lines = [
    ('QA-031 [Maxpawn]: items missing from the KARAT filter', True), ('', False),
    ('What is wrong', True),
    ('The KARAT filter on maxpawn.com (Jewelry page and search) only reads product tags spelled "Karat_..." with a capital K. '
     'Most items are tagged "karat_..." with a lowercase k, so they never appear when a shopper filters by 10K, 14K or 18K.', False),
    ('Example: on the Jewelry page, ticking KARAT 14K shows 30 products, but the Jewelry collection holds 559 14K items '
     '(30 tagged "Karat_14K" and 529 tagged "karat_14K").', False), ('', False),
    ('Tabs', True),
    (f'1. Lowercase karat tag ({len(low_rows)} products): tagged "karat_..." and not "Karat_...". Columns show the current tag and the tag the filter expects.', False),
    (f'2. Jewelry with no karat tag ({len(none_rows)} products): jewelry items with neither spelling; the karat found in the title is shown when there is one.', False), ('', False),
    ('Lowercase values found: ' + ', '.join(f'{k} ({n})' for k, n in vals.most_common()), False), ('', False),
    ('Source: public catalog https://maxpawn.com/products.json, read by the automated QA suite. Serial values are never included. '
     'The tag "pendingtagsetup" is intentional and not part of this issue.', False),
]
for text, bold in lines:
    ws.append([text]); c = ws.cell(ws.max_row, 1); c.alignment = Alignment(wrap_text=True, vertical='top')
    if bold:
        c.font = Font(bold=True, size=14 if ws.max_row == 1 else 12)
ws.column_dimensions['A'].width = 130
fill = PatternFill('solid', start_color='0B2E59')
HB = ['SKU', 'Shopify product ID', 'Product title', 'Product link', 'Category', 'Price ($)', 'In stock']
for name, hdr, data in [('Lowercase karat tag', HB + ['Current tag (not read by filter)', 'Tag the filter expects'], low_rows),
                        ('Jewelry with no karat tag', HB + ['Karat in title'], none_rows)]:
    s = wb.create_sheet(name); s.append(hdr)
    for c in s[1]:
        c.font = Font(bold=True, color='FFFFFF'); c.fill = fill
    for r in data:
        s.append(r); cell = s.cell(s.max_row, 4); cell.hyperlink = r[3]; cell.font = Font(color='0563C1', underline='single')
    for i, w in enumerate([15, 16, 58, 46, 16, 10, 9, 30, 26], 1):
        s.column_dimensions[get_column_letter(i)].width = w
    s.freeze_panes = 'A2'; s.auto_filter.ref = s.dimensions
wb.save(out)
print('catalog', len(prods), '| lowercase karat products', len(low_rows), '| jewelry no karat', len(none_rows), '| values', vals.most_common(6))
