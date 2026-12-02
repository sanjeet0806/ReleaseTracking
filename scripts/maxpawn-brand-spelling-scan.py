"""QA-034 [Maxpawn]: the same brand is spelled several ways (vendor field and Manufacturer_/Brand_ tags).

Shopper impact: the DESIGNER/BRAND filters list a brand more than once, and brand ("designer") pages
miss products. Reads the public catalog and collections (read-only, 1 request/second).
Usage: python3 -I scripts/maxpawn-brand-spelling-scan.py <out.xlsx> [cached-catalog.json]
"""
import collections, json, re, sys, time, urllib.request
from openpyxl import Workbook
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.utils import get_column_letter

out = sys.argv[1]
UA = {'User-Agent': 'Mozilla/5.0 (compatible; EZQA-Automation/0.1)'}
get = lambda u: json.load(urllib.request.urlopen(urllib.request.Request(u, headers=UA), timeout=60))

def paged(url, key):
    rows = []
    for page in range(1, 101):
        d = get(f'{url}{"&" if "?" in url else "?"}limit=250&page={page}')[key]
        if not d:
            break
        rows += d
        time.sleep(1)
    return rows

prods = json.load(open(sys.argv[2])) if len(sys.argv) > 2 else paged('https://maxpawn.com/products.json', 'products')
ALIAS = {'louisvutton': 'louisvuitton', 'stellamccartney': 'stellamccartney'}
def key(s):
    k = re.sub(r'[^a-z0-9]', '', s.lower().replace('&', 'and'))
    return ALIAS.get(k, k)

by = collections.defaultdict(list)
for p in prods:
    if p.get('vendor'):
        by[key(p['vendor'])].append(p)
multi = {k: v for k, v in by.items() if len({p['vendor'] for p in v}) > 1}
main = {k: collections.Counter(p['vendor'] for p in v).most_common(1)[0][0] for k, v in multi.items()}

def row(p):
    return [p['variants'][0].get('sku') or '', p['id'], p['title'], f"https://maxpawn.com/products/{p['handle']}",
            p['variants'][0]['price'], 'Yes' if any(v['available'] for v in p['variants']) else 'No']

spell_rows, prod_rows = [], []
for k, v in sorted(multi.items(), key=lambda kv: -len(kv[1])):
    for s, n in collections.Counter(p['vendor'] for p in v).most_common():
        kind = 'Most used' if s == main[k] else ('Case only' if s.lower() == main[k].lower() else 'Spacing / punctuation / typo')
        spell_rows.append([main[k], s, n, kind])
    for p in v:
        if p['vendor'] != main[k]:
            tags = ' | '.join(t for t in p['tags'] if t.lower().startswith(('manufacturer_', 'brand_')))
            kind = 'Case only' if p['vendor'].lower() == main[k].lower() else 'Spacing / punctuation / typo'
            prod_rows.append(row(p) + [main[k], p['vendor'], kind, tags])

# Brand ("designer") pages: compare each brand collection with the catalog.
cols = paged('https://maxpawn.com/collections.json', 'collections')
page_rows, checked = [], 0
for c in cols:
    k = key(c['title'])
    if k not in by or c['handle'] in ('all', 'frontpage'):
        continue
    ids = {x['id'] for x in paged(f"https://maxpawn.com/collections/{c['handle']}/products.json", 'products')}
    if not ids:
        continue
    checked += 1
    top = collections.Counter(p['vendor'] for p in by[k]).most_common(1)[0][0]
    for p in by[k]:
        if p['id'] not in ids:
            cause = 'Spelling (spacing / punctuation / typo)' if p['vendor'].lower() != top.lower() else 'Not identified (spelling matches)'
            page_rows.append([c['title'], f"https://maxpawn.com/collections/{c['handle']}"] + row(p) + [p['vendor'], cause])

wb = Workbook(); ws = wb.active; ws.title = 'Read me'
n_typo = sum(1 for r in prod_rows if r[8] != 'Case only')
lines = [
    ('QA-034 [Maxpawn]: the same brand is spelled several ways', True), ('', False),
    ('What is wrong', True),
    ('The brand of a product is stored in the vendor field and in Manufacturer_ / Brand_ tags. The same brand is typed in '
     'different ways (for example LOUIS VUITTON, LOUISVUITTON, louis vuitton, louis vutton; Tiffany & Co., TIFFANY & CO, '
     'tiffany&Co). The DESIGNER / BRAND filters then list one brand several times, and some products are missing from the '
     'brand page in the Designers menu.', False), ('', False),
    ('Tabs', True),
    (f'1. Brand spellings ({len(multi)} brands, {len(spell_rows)} spellings): every spelling with its product count.', False),
    (f'2. Products to correct ({len(prod_rows)}): products not using the most common spelling. {n_typo} differ by spacing, '
     'punctuation or a typo (these split the filter); the rest differ only by upper/lower case (lower priority: the filter '
     'usually merges case).', False),
    (f'3. Missing from brand page ({len(page_rows)}, {checked} brand pages checked): products of that brand that are not on its '
     'brand page. "Cause" says whether a spelling difference explains it; where it does not, the brand page rule needs checking.', False),
    ('', False),
    ('Source: public catalog https://maxpawn.com/products.json and collections, read by the automated QA suite. '
     'Serial numbers are never included.', False),
]
for text, bold in lines:
    ws.append([text]); c = ws.cell(ws.max_row, 1); c.alignment = Alignment(wrap_text=True, vertical='top')
    if bold:
        c.font = Font(bold=True, size=14 if ws.max_row == 1 else 12)
ws.column_dimensions['A'].width = 130
fill = PatternFill('solid', start_color='0B2E59')
P = ['SKU', 'Shopify product ID', 'Product title', 'Product link', 'Price ($)', 'In stock']
for name, hdr, data, widths, link in [
        ('1 Brand spellings', ['Brand (most used spelling)', 'Spelling found', 'Products', 'Difference'], spell_rows, [28, 28, 10, 30], None),
        ('2 Products to correct', P + ['Most used spelling', 'Current spelling', 'Difference', 'Manufacturer / Brand tags'], prod_rows, [15, 16, 58, 46, 10, 9, 24, 24, 28, 40], 4),
        ('3 Missing from brand page', ['Brand page', 'Brand page link'] + P + ['Vendor spelling', 'Cause'], page_rows, [20, 40, 15, 16, 58, 46, 10, 9, 24, 34], 6)]:
    s = wb.create_sheet(name); s.append(hdr)
    for c in s[1]:
        c.font = Font(bold=True, color='FFFFFF'); c.fill = fill
    for r in data:
        s.append(r)
        if link:
            cell = s.cell(s.max_row, link); cell.hyperlink = r[link - 1]; cell.font = Font(color='0563C1', underline='single')
    for i, w in enumerate(widths, 1):
        s.column_dimensions[get_column_letter(i)].width = w
    s.freeze_panes = 'A2'; s.auto_filter.ref = s.dimensions
wb.save(out)
print('catalog', len(prods), '| brands with >1 spelling', len(multi), '| products to correct', len(prod_rows),
      f'({n_typo} spacing/typo)', '| brand pages checked', checked, '| missing from brand page', len(page_rows),
      collections.Counter(r[-1] for r in page_rows))
