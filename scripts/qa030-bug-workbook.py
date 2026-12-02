"""QA-030 [Maxpawn] bug workbook: products whose tags break category pages and filters.

Reads https://maxpawn.com/products.json (public, read-only, 1 request/second), or a cached
catalog JSON if one is given. Serial-number tags are never written. The tag "pendingtagsetup"
is intentional (manual review in the tag portal): it is shown as a flag only, never as an issue.

Usage: python3 -I scripts/qa030-bug-workbook.py <out.xlsx> [cached-catalog.json]
"""
import collections, json, re, sys, time, urllib.request
from openpyxl import Workbook
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.utils import get_column_letter

out = sys.argv[1]
UA = {'User-Agent': 'Mozilla/5.0 (compatible; EZQA-Automation/0.1)'}
if len(sys.argv) > 2:
    prods = json.load(open(sys.argv[2]))
else:
    prods = []
    for page in range(1, 101):
        d = json.load(urllib.request.urlopen(urllib.request.Request(
            f'https://maxpawn.com/products.json?limit=250&page={page}', headers=UA), timeout=60))['products']
        if not d:
            break
        prods += d
        time.sleep(1)
for p in prods:
    p['tags'] = [t for t in p['tags'] if not t.replace(' ', '').lower().startswith('serial')]

def base(p):
    v = p['variants']
    return [', '.join(sorted({x.get('sku') or '' for x in v} - {''})), p['id'], p['title'],
            f"https://maxpawn.com/products/{p['handle']}", p.get('vendor', ''), p.get('product_type', '') or '(blank)',
            ', '.join(sorted({x['price'] for x in v})), 'Yes' if any(x['available'] for x in v) else 'No',
            (p.get('published_at') or '')[:10], 'Yes' if 'pendingtagsetup' in p['tags'] else 'No']

JEWEL = re.compile(r'\b(ring|necklace|bracelet|earrings?|pendant|chain|bangle|charm|anklet|brooch)\b', re.I)
def suggest(p):
    if p.get('product_type') == 'Luxury Handbags':
        return 'Handbags'
    if JEWEL.search(p['title']):
        return 'Jewelry (check)'
    return '(needs review)'

COLORS = {'white', 'yellow', 'rose', 'blue', 'pink', 'purple', 'black', 'green', 'red', 'light blue', 'two-tone', 'tri-color'}
def guess(value):
    v = value.lower()
    if re.match(r'^\d{2}k\b', v): return 'Karat'
    if v in COLORS: return 'Color'
    if v in {'gold', 'silver', 'platinum', 'stainless', 'stainless steel'}: return 'Material Type'
    if 'diamond' in v or v in {'pearl', 'sapphire', 'ruby', 'emerald', 'citrine'}: return 'Stone / stonetype'
    if re.match(r'^[\d.]+$', v): return 'Weight (in grams) / Ring Size / Length'
    if v.endswith('%'): return 'Quality'
    return ''

nocat, undef, merged, numeric = [], [], [], []
for p in prods:
    t = p['tags']
    if not any(x.startswith('Category_') and len(x) > 9 for x in t):
        style = next((x.split('_', 1)[1] for x in t if x.startswith('Style_')), '')
        volt = ' | '.join(x for x in t if x.startswith('Voltage_'))
        nocat.append(base(p) + [suggest(p), style, volt, 'Yes' if any(x.startswith('Store_') for x in t) else 'No'])
    u = [x for x in t if x.lower().startswith('undefined_')]
    if u:
        named = collections.defaultdict(set)
        for x in t:
            if '_' in x and not x.lower().startswith('undefined_'):
                n, v = x.split('_', 1)
                named[v.lower()].add(n)
        for x in u:
            v = x.split('_', 1)[1]
            twin = ' / '.join(sorted(named.get(v.lower(), [])))
            undef.append(base(p) + [x, twin or '(none)', twin or guess(v),
                                    'Yes' if any(y.startswith('Store_') for y in t) else 'No',
                                    ' | '.join(y for y in t if y.startswith('store_'))])
    m = [x for x in t if ' and ' in x and x.count('_') > 1]
    if m:
        merged.append(base(p) + [' | '.join(m)])
    n = [x for x in t if x[:1].isdigit() and '_' in x]
    if n:
        numeric.append(base(p) + [' | '.join(n)])

undef_products = len({r[1] for r in undef})
wb = Workbook(); ws = wb.active; ws.title = 'Read me'
lines = [
    ('QA-030 [Maxpawn]: product tags that break category pages and filters', True), ('', False),
    ('Background', True),
    ('Max Pawn product tags are "Name_Value" pairs (for example Category_Handbags, Karat_14K (.585), Store_14402). '
     'Collections (Handbags, Jewelry, ...) and the Wizzy search filters are built from them. A missing or misnamed tag '
     'hides the product from that page or filter even though the product page itself looks fine.', False), ('', False),
    ('Tabs', True),
    (f'1. No category ({len(nocat)} products): no "Category_" tag. Not on any category page (0 of the Luxury Handbags here '
     'are on /collections/handbags). "Suggested category" is a QA hint from product type / title, not a decision.', False),
    (f'2. undefined_ tags ({len(undef)} tags on {undef_products} products): one row per tag. The attribute name was lost and '
     '"undefined" was written instead. "Same value already in" shows the correctly named tag on the same product that holds '
     'the same value (so the undefined_ tag is usually a broken duplicate). "Likely attribute" is a QA hint.', False),
    (f'3. Two tags merged ({len(merged)} products): two tags written as one string, e.g. '
     '"Category_Jewelry and SubCategory_Jewelry Accessories".', False),
    (f'4. Number as tag name ({len(numeric)} products): tags such as "9521401_9521401" where the name is a number code.', False),
    ('', False),
    ('Column "Awaiting review (pendingtagsetup)": the tag is intentional and is shown only so the team can see which items '
     'are already in the manual review queue. It is not part of the issue.', False), ('', False),
    ('Source: public catalog https://maxpawn.com/products.json, read by the automated QA suite. '
     'Serial numbers are never included.', False),
]
for text, bold in lines:
    ws.append([text]); c = ws.cell(ws.max_row, 1); c.alignment = Alignment(wrap_text=True, vertical='top')
    if bold:
        c.font = Font(bold=True, size=14 if ws.max_row == 1 else 12)
ws.column_dimensions['A'].width = 130
fill = PatternFill('solid', start_color='0B2E59')
HB = ['SKU', 'Shopify product ID', 'Product title', 'Product link', 'Vendor', 'Product type', 'Price ($)', 'In stock',
      'Published', 'Awaiting review (pendingtagsetup)']
W = [15, 16, 58, 46, 18, 16, 10, 9, 11, 14]
for name, extra, xw, data in [
        ('1 No category', ['Suggested category (QA hint)', 'Style tag', 'Voltage_ tags (material in wrong field)', 'Has Store_ tag'], [20, 18, 34, 10], nocat),
        ('2 undefined_ tags', ['undefined_ tag', 'Same value already in', 'Likely attribute (QA hint)', 'Has Store_ tag', 'Lowercase store_ tag'], [26, 26, 26, 10, 16], undef),
        ('3 Two tags merged', ['Merged tag'], [52], merged),
        ('4 Number as tag name', ['Tags'], [40], numeric)]:
    s = wb.create_sheet(name); s.append(HB + extra)
    for c in s[1]:
        c.font = Font(bold=True, color='FFFFFF'); c.fill = fill; c.alignment = Alignment(wrap_text=True, vertical='top')
    for r in data:
        s.append(r); cell = s.cell(s.max_row, 4); cell.hyperlink = r[3]; cell.font = Font(color='0563C1', underline='single')
    for i, w in enumerate(W + xw, 1):
        s.column_dimensions[get_column_letter(i)].width = w
    s.freeze_panes = 'A2'; s.auto_filter.ref = s.dimensions
wb.save(out)
print('catalog', len(prods), '| no category', len(nocat), '| undefined tags', len(undef), 'on', undef_products,
      '| merged', len(merged), '| numeric names', len(numeric))
