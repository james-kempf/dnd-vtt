"""Weapons, armor and gear from the PHB equipment tables (re-OCR'd per page, row-preserving) -> appended to data/seed/items.json."""
import json
import re
import subprocess
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
from common import *  # noqa

TMP = Path('/tmp/claude-1000/s/459843400969/scratchpad/eq')
TMP.mkdir(parents=True, exist_ok=True)


def ocr(page, crop=None, psm=6):
    tag = f'{page}' + (f'-{crop}' if crop is not None else '')
    out = TMP / f'x{tag}'
    if not out.with_suffix('.txt').exists():
        args = ['pdftoppm', '-r', '300', '-f', str(page), '-l', str(page), '-gray']
        if crop is not None:
            args += ['-x', str(crop * 1245), '-y', '0', '-W', '1250', '-H', '3348']
        subprocess.run(args + ['-png', str(pdf('phb14')), str(TMP / f'img{tag}')], check=True)
        img = next(TMP.glob(f'img{tag}-*.png'))
        subprocess.run(['tesseract', str(img), str(out), '--psm', str(psm)], capture_output=True)
        img.unlink()
    return out.with_suffix('.txt').read_text().split('\n')


def money(s):
    s = s.strip().replace('¢', 'c').replace('l', '1').replace('I', '1').replace('S', '5').replace('e', 'c') if re.match(r'^[\dlISe¢,]+\s?[cegps]p', s.strip()) else s.strip()
    m = re.match(r'^([\d,]+)\s?(cp|sp|ep|gp|pp)$', s.strip())
    return f'{m.group(1)} {m.group(2)}' if m else None


def weight(s):
    s = re.sub(r'^T(?=b)', '1 l', s.strip().replace('¥2', ' 1/2').replace('%', ' 1/2'))
    m = re.match(r'^(\d+\s+\d/\d|\d/\d|\d+)\s*(?:Ib|lb|\|b|1b|Tb)\b', s.replace('T ', '1 '))
    if not m:
        return 0 if not re.search(r'\d', s) else None
    v = m.group(1)
    if '/' in v:
        parts = v.split()
        a, b = parts[-1].split('/')
        return (int(parts[0]) if len(parts) > 1 else 0) + int(a) / int(b)
    return int(v)


COST = r'(?:[\dlISe¢,]+\s?[cegps]p)'
ROW = re.compile(r'^(?P<name>[A-Za-z][^\d]*?(?:\([^)]*\))?[^\d\n]*?)\s+(?P<cost>' + COST + r')\s+(?P<wt>.*)$')
GSIZE = {'arcane focus': 5, 'druidic focus': 4, 'holy symbol': 3, 'gaming set': 4, 'musical instrument': 10}
GROUPS = {'arcane focus': 'arcane focus', 'druidic focus': 'druidic focus', 'holy symbol': 'holy symbol', 'gaming set': 'gaming set',
          'musical instrument': 'musical instrument'}


def gear_rows(lines):
    out, grp, left = [], None, 0
    for ln in lines:
        t = ln.strip(' |>_-*“"\'`.,;~')
        t = re.sub(r'^[^A-Za-z(]{1,4}\s*', '', t) if re.match(r'^[^A-Za-z]{1,4}\s*[A-Z]', t) else t
        if not t:
            continue
        low = t.lower()
        if low in GROUPS:
            grp, left = GROUPS[low], GSIZE[GROUPS[low]]
            continue
        if re.fullmatch(r"[A-Za-z' ]+", t) and not ROW.match(t) and low not in ('item cost weight',):
            grp = None if low in ('ammunition', "artisan's tools", 'item') else grp
            if low in ('ammunition', "artisan's tools"):
                grp = None
            continue
        m = ROW.match(t)
        if not m:
            continue
        c = money(m.group('cost'))
        w = weight(m.group('wt'))
        if w is None:
            w = weight(re.sub(r'\s+[a-z!]{1,2}\)?$', '', m.group('wt').strip()))
        if c is None or w is None:
            print('  skip row', repr(t), file=sys.stderr)
            continue
        nm = re.sub(r'^[a-z!]{1,3}\s+(?=[A-Z])', '', m.group('name').strip(' .'))
        if grp and left > 0 and nm.lower() != grp:
            nm = f'{nm} ({grp})'
            left -= 1
        out.append((nm, c, w))
    return out


def norm_money(c):
    return money(c) if c else None


PROP_FIX = [(r'\(range ', '('), (r'\bTwo-handed\b', 'two-handed')]


def weapons():
    out, cat = [], None
    for ln in (TMP / 'ph150.txt').read_text().split('\n'):
        t = ln.strip(' |>_*“"\'`~')
        m = re.match(r'^(Simple|Martial) (Melee|Ranged) Weapons$', t)
        if m:
            cat = f'{m.group(1).lower()} {m.group(2).lower()}'
            continue
        m = re.match(r'^(?P<name>[A-Za-z][A-Za-z, ]*?)\s+(?P<cost>' + COST + r')\s+(?P<dmg>\d+d\d+|\d+)\s+(?P<type>bludgeoning|piercing|slashing)\s+(?P<wt>\S+(?:\s*\|?b\.?|\s*[lI1]b\.?)?)\s*(?P<props>.*)$', t)
        if not m or not cat:
            if re.search(r'\d+ ?[gse]p', t) and cat:
                print('  weapon row not parsed:', repr(t), file=sys.stderr)
            continue
        nm = m.group('name').strip()
        nm = ' '.join(x.capitalize() if not x.isupper() else x for x in nm.split(' ')) if ',' not in nm else nm
        if ',' in nm:
            a, b = [x.strip() for x in nm.split(',', 1)]
            nm = f'{b} {a}'
        name = nm[:1].upper() + nm[1:]
        props = [x.strip().lower() for x in re.split(r',\s*(?![^()]*\))', re.sub(r'^[^A-Za-z]+', '', m.group('props')).strip(' |>_*[]0-9a-z\\')) if x.strip()] if False else None
        raw = m.group('props').lower().replace('(range ', '(').replace('(148)', '(1d8)').replace('(1d1o)', '(1d10)')
        props = re.findall(r'ammunition \([\d/]+\)|finesse|heavy|light|loading|reach|special|thrown \([\d/]+\)|two-handed|versatile \(\d+d\d+\)', raw)
        wt = m.group('wt')
        wm = re.match(r'^(\d+)(?:\s*[Il|1\\]*\s*b|\s*lb)?\.?', wt)
        num = wm.group(1) if wm else '0'
        if re.fullmatch(r'11b\.?', wt):
            num = '1'
        elif re.fullmatch(r'1/4.*', wt):
            num = '0.25'
        w = float(num) if '.' in num else int(num)
        out.append(dict(id=slug(name), name=name, cost=money(m.group('cost')), damage=m.group('dmg'), damageType=m.group('type'),
                        weight=w if w is not None else 0, properties=props, category=cat, book='phb14'))
    return out


def armor():
    out, typ = [], None
    for ln in (TMP / 'ph146.txt').read_text().split('\n'):
        t = ln.strip(' |>_*“"\'`~')
        m = re.match(r'^(Light|Medium|Heavy) Armor$', t)
        if m:
            typ = m.group(1).lower()
            continue
        if t == 'Shield':
            typ = 'shield'
            continue
        m = re.match(r'^(?P<name>[A-Za-z][A-Za-z ]*?)\s+(?P<cost>' + COST + r')\s+(?P<ac>\+?\d+)(?P<dex>\s*\+\s*Dex modifier(?:\s*\(max (?P<max>\d)\))?)?\s*(?P<rest>.*)$', t)
        if not m or not typ:
            continue
        rest = m.group('rest')
        strm = re.search(r'Str\s*(\d+)', rest)
        wt = re.search(r'(\d+)\s*[Il|1]b', rest)
        name = m.group('name').strip()
        if name == 'Shield':
            typ = 'shield'
        a = dict(id=slug(name if typ != 'light' and typ != 'medium' and typ != 'heavy' or name.lower() in ('padded', 'leather', 'studded leather', 'hide', 'chain shirt') or True else name),
                 name={'Padded': 'Padded Armor', 'Leather': 'Leather Armor', 'Hide': 'Hide Armor'}.get(name, name.title()),
                 type=typ, cost=money(m.group('cost')), ac=int(m.group('ac').lstrip('+')),
                 dexCap=(int(m.group('max')) if m.group('max') else None) if m.group('dex') else (None if typ == 'shield' else 0),
                 strReq=int(strm.group(1)) if strm else 0, stealthDisadv='Disadvantage' in rest, weight=int(wt.group(1)) if wt else 0, book='phb14')
        out.append(a)
    return out


def sentence_name(n):
    return n


if __name__ == '__main__':
    fx = Fixer()
    gear = []
    for page, crops in ((151, (0, 1)), (155, (0,))):
        for c in crops:
            gear += gear_rows(ocr(page, c))
    seed = ROOT / 'data' / 'seed'
    eq = json.load(open(seed / 'items.json'))
    have = {k: {x['id'] for x in eq[k]} for k in eq}
    names = {key(x['name']) for k in eq for x in eq[k]}
    out = {'weapons': [], 'armor': [], 'gear': []}
    for k, items in (('weapons', weapons()), ('armor', armor())):
        for it in items:
            if it['id'] in have[k] or key(it['name']) in names:
                continue
            out[k].append(it)
    for nm, c, w in gear:
        nm = nm.replace('\u2019', "'")
        nm = nm[:1].upper() + nm[1:]
        i = slug(nm)
        if i in have['gear'] or i.startswith('rope-hempen') or key(nm) in names or any(g['id'] == i for g in out['gear']):
            continue
        out['gear'].append(dict(id=i, name=nm, cost=c, weight=w, book='phb14'))
    append_seed('items.json', out, sys.argv[1] if len(sys.argv) > 1 else None)
    print({k: len(v) for k, v in out.items()}, file=sys.stderr)
