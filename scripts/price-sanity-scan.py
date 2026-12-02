"""Price sanity scan for EZPAWN [Shopify] and Max Pawn [Maxpawn].

Reads the public catalog feeds (read-only, 1 request/second). The EZPAWN feed returns at most
25,000 products (Shopify caps /products.json at 100 pages). Set PRICE_SCAN_SITEMAP=1 to also count the
sitemap total (slow on EZPAWN: many sitemap files).

Checks per variant (only variants that are for sale = available):
  missing_or_zero   price missing or 0
  placeholder       price between $0.01 and $1.00
  was_not_higher    compare-at ("was") price set but not higher than the price
  deep_discount     more than 70% off the compare-at price
  low_outlier       under 10% of the median price of the same brand (or category), group >= 10 items
  high_outlier      over 10x that median

Usage: python3 -I scripts/price-sanity-scan.py <outdir>
"""
import collections, csv, json, os, re, statistics, sys, time, urllib.request
from datetime import datetime, timezone
from openpyxl import Workbook
from openpyxl.styles import Font, PatternFill
from openpyxl.utils import get_column_letter

out = sys.argv[1]
os.makedirs(out, exist_ok=True)
UA = {'User-Agent': 'Mozilla/5.0 (compatible; EZQA-Automation/0.1)'}
SITES = [('Shopify', 'EZPAWN', 'https://shop.ezpawn.com'), ('Maxpawn', 'Max Pawn', 'https://maxpawn.com')]

def get(url, raw=False):
    body = urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=60).read().decode('utf-8', 'replace')
    return body if raw else json.loads(body)

def sitemap_total(base):
    try:
        idx = get(f'{base}/sitemap.xml', raw=True)
        n = 0
        for loc in re.findall(r'<loc>([^<]*sitemap_products[^<]*)</loc>', idx):
            n += get(loc.replace('&amp;', '&'), raw=True).count('<url>')
            time.sleep(1)
        return n
    except Exception:
        return None

def tag(p, prefix):
    return next((t.split('_', 1)[1] for t in p['tags'] if t.startswith(prefix) and len(t) > len(prefix)), '')

results, summary = {}, {}
for tagname, name, base in SITES:
    products = []
    for page in range(1, 101):
        batch = get(f'{base}/products.json?limit=250&page={page}')['products']
        if not batch:
            break
        products += batch
        time.sleep(1)
    rows = []
    for p in products:
        brand = (tag(p, 'Manufacturer_') or p.get('vendor') or '').strip().upper()
        cat = tag(p, 'Category_') or '(no category)'
        for v in p['variants']:
            if not v.get('available'):
                continue
            price = float(v['price']) if v.get('price') not in (None, '') else None
            was = float(v['compare_at_price']) if v.get('compare_at_price') not in (None, '', '0.00') else None
            rows.append({'site': tagname, 'sku': v.get('sku') or '', 'product_id': p['id'], 'title': p['title'],
                         'url': f"{base}/products/{p['handle']}", 'category': cat, 'brand': brand,
                         'price': price, 'was_price': was, 'published': (p.get('published_at') or '')[:10]})
    # medians by brand (if >= 10 items) else by category
    by_brand = collections.defaultdict(list); by_cat = collections.defaultdict(list)
    for r in rows:
        if r['price']:
            by_brand[r['brand']].append(r['price']); by_cat[r['category']].append(r['price'])
    med_b = {k: statistics.median(v) for k, v in by_brand.items() if len(v) >= 10 and k}
    med_c = {k: statistics.median(v) for k, v in by_cat.items() if len(v) >= 10}
    flagged = collections.defaultdict(list)
    for r in rows:
        pr, was = r['price'], r['was_price']
        if not pr:
            flagged['missing_or_zero'].append({**r, 'why': 'Price missing or $0 on an item for sale'}); continue
        if pr <= 1.0:
            flagged['placeholder'].append({**r, 'why': f'Price ${pr:.2f} looks like a placeholder'})
        if was is not None and was <= pr:
            flagged['was_not_higher'].append({**r, 'why': f'"Was" ${was:,.2f} is {"equal to" if was == pr else "lower than"} the price ${pr:,.2f}'})
        if was and was > pr and (was - pr) / was > 0.70:
            flagged['deep_discount'].append({**r, 'why': f'{(was - pr) / was:.0%} off (was ${was:,.2f}, now ${pr:,.2f})'})
        group, med = (f"brand {r['brand']}", med_b[r['brand']]) if r['brand'] in med_b else (f"category {r['category']}", med_c.get(r['category']))
        if med and pr < 0.10 * med and pr > 1.0:
            flagged['low_outlier'].append({**r, 'why': f'${pr:,.2f} is {pr / med:.0%} of the {group} median ${med:,.2f}'})
        if med and pr > 10 * med:
            flagged['high_outlier'].append({**r, 'why': f'${pr:,.2f} is {pr / med:.0f}x the {group} median ${med:,.2f}'})
    results[tagname] = flagged
    summary[name] = {'products_in_feed': len(products), 'products_in_sitemap': sitemap_total(base) if os.environ.get('PRICE_SCAN_SITEMAP') == '1' else 'not counted', 'variants_for_sale': len(rows),
                     **{k: len(v) for k, v in flagged.items()}}
    print(name, json.dumps(summary[name]))

NAMES = {'missing_or_zero': 'Missing or $0 price', 'placeholder': 'Placeholder price ($1 or less)', 'was_not_higher': '"Was" price not higher',
         'deep_discount': 'Over 70% off', 'low_outlier': 'Unusually low for brand', 'high_outlier': 'Unusually high for brand'}
COLS = ['site', 'sku', 'product_id', 'title', 'url', 'category', 'brand', 'price', 'was_price', 'published', 'why']
HEAD = {'site': 'Site', 'sku': 'SKU', 'product_id': 'Shopify product ID', 'title': 'Product title', 'url': 'Product link', 'category': 'Category',
        'brand': 'Brand', 'price': 'Price ($)', 'was_price': 'Was price ($)', 'published': 'Published', 'why': 'Why flagged'}
wb = Workbook(); ws = wb.active; ws.title = 'Summary'
ws.append(['Price sanity scan: EZPAWN [Shopify] and Max Pawn [Maxpawn]']); ws['A1'].font = Font(bold=True, size=14)
ws.append([f"Public catalog feeds read {datetime.now(timezone.utc).strftime('%Y-%m-%d %H:%M UTC')}. Only items for sale (available) are checked."])
ws.append([]); ws.append(['Check', *summary.keys()]); [setattr(c, 'font', Font(bold=True)) for c in ws[4]]
ws.append(['Products in public feed', *[s['products_in_feed'] for s in summary.values()]])
ws.append(['Products in sitemap (full catalog)', *[s['products_in_sitemap'] for s in summary.values()]])
ws.append(['Variants for sale checked', *[s['variants_for_sale'] for s in summary.values()]])
for k, label in NAMES.items():
    ws.append([label, *[s.get(k, 0) for s in summary.values()]])
ws.column_dimensions['A'].width = 38; ws.column_dimensions['B'].width = 14; ws.column_dimensions['C'].width = 14
fill = PatternFill('solid', start_color='0B2E59')
for k, label in NAMES.items():
    rows = [r for site in results.values() for r in site.get(k, [])]
    s = wb.create_sheet(label[:31]); s.append([HEAD[c] for c in COLS])
    for c in s[1]:
        c.font = Font(bold=True, color='FFFFFF'); c.fill = fill
    for r in rows:
        s.append([r[c] for c in COLS])
        cell = s.cell(row=s.max_row, column=COLS.index('url') + 1); cell.hyperlink = r['url']; cell.font = Font(color='0563C1', underline='single')
    for i, c in enumerate(COLS, 1):
        s.column_dimensions[get_column_letter(i)].width = {'title': 56, 'url': 44, 'why': 52, 'brand': 18, 'category': 18}.get(c, 12)
    s.freeze_panes = 'A2'; s.auto_filter.ref = s.dimensions
    with open(f'{out}/{k}.csv', 'w', newline='', encoding='utf-8') as f:
        w = csv.DictWriter(f, fieldnames=COLS); w.writeheader(); w.writerows(rows)
wb.save(f'{out}/price-sanity-scan.xlsx')
json.dump(summary, open(f'{out}/summary.json', 'w'), indent=1)
