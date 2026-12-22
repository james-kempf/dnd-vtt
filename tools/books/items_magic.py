"""Magic items from the OCR'd books -> appended to data/seed/items.json as weapons, armor or gear with magic fields (tools/books/magic_route.py)."""
import json
import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
from common import *  # noqa
from magic_route import MANUAL_ITEMS, known_ids, route_all

ORDER = ['dmg14', 'xgte', 'tcoe', 'erftlw', 'ggr', 'mtof', 'vgtm', 'wge']
RARITIES = ['very rare', 'uncommon', 'common', 'rare', 'legendary', 'artifact']
TYPE = re.compile(r'^[\W_]{0,2}(Armor|Weapon|Wondrous item|Potion|Ring|Rod|Scroll|Staff|Wand)\b[^\n]{0,90}?,?\s*(common|uncommon|rare|very rare|legendary|artifact|rarity varies)\b', re.I)


def type_block(L, i):
    """The type line at i joined with its wrapped continuation (until parentheses balance / two lines)."""
    t = L[i].strip()
    j = i
    while (t.count('(') > t.count(')') or re.search(r'[,(]$|\bor$|\brequires$', t)) and j + 1 < len(L) and j < i + 3:
        j += 1
        if L[j].strip():
            t += ' ' + L[j].strip()
    return t, j


FIX = {
    'Cusic Gate': 'Cubic Gate', 'Deeck of Many Things': 'Deck of Many Things', 'Hoty Avenger': 'Holy Avenger', 'Immovable Rop': 'Immovable Rod',
    'Tron Bands of Bilarro': 'Iron Bands of Bilarro', 'Manual of Bopily Health': 'Manual of Bodily Health', 'Rop of Lordly Might': 'Rod of Lordly Might',
    'Rop of Resurrection': 'Rod of Resurrection', 'Od of Rulership': 'Rod of Rulership', 'Rop of Security': 'Rod of Security',
    'Stone of Goop Luck (luckstone)': 'Stone of Good Luck (Luckstone)', 'Sworpd of Life Stealing': 'Sword of Life Stealing',
    'Viicious Weapon': 'Vicious Weapon', 'Wand of Maagic Detection': 'Wand of Magic Detection', 'Wand of Segrets': 'Wand of Secrets',
    'Sworrd of Kas': 'Sword of Kas', 'Talisman of Pure Goop': 'Talisman of Pure Good', 'Gem of Seeing Gem of Seeing': 'Gem of Seeing',
    'Blooopd Fury Tattoo': 'Blood Fury Tattoo', 'M1zz1um Morrtar': 'Mizzium Mortar', "Dyyrrn's Tentacle Whip": "Dyrrn's Tentacle Whip",
    "Kyyrzin's Ooze": "Kyrzin's Ooze", 'Imbued Woop Focus': 'Imbued Wood Focus', 'Imbued Woop': 'Imbued Wood Focus',
    'Ammunition, +l, +2, or +3': 'Ammunition, +1, +2, or +3', 'Weapon, +l, +2, or +3': 'Weapon, +1, +2, or +3',
    'Banb of Lovalty': 'Band of Loyalty', 'Bac of Bounty': 'Bag of Bounty', 'Inouisitive S Goggles': "Inquisitive's Goggles",
    'Wanb Sheath': 'Wand Sheath', 'Ops of Shielding': 'Orb of Shielding',
}
DROP = {'Wand of Orrcus', 'Eye and Hand of Vecna', 'A Colony That Has Access to a Nautiloid Uses It As a'}  # Scimitar of Speed scans empty: magic_route.MANUAL_ITEMS supplies it


def parse(book, fx):
    L = md_lines(book)
    heads = []
    for i, ln in enumerate(L):
        if TYPE.match(ln.strip()):
            t, end = type_block(L, i)
            k = i - 1
            while k >= 0 and not L[k].strip():
                k -= 1
            name_lines = []
            while k >= 0 and L[k].strip() and len(name_lines) < 3 and (L[k].strip().isupper() or (not name_lines and re.match(r'^[A-Z][A-Za-z\u2019\' ,\-+0-9()/]{2,60}$', L[k].strip()))):
                name_lines.insert(0, L[k].strip())
                k -= 1
            if not name_lines:
                continue
            heads.append(dict(name=' '.join(name_lines), type_line=t, start=i, end=end, name_i=k + 1))
    out, bad = [], []
    for n, h in enumerate(heads):
        stop = heads[n + 1]['name_i'] if n + 1 < len(heads) else min(len(L), h['end'] + 120)
        body = [l for l in L[h['end'] + 1:stop]]
        # cut at a following all-caps section heading that is not an item (e.g. chapter titles)
        for x, l in enumerate(body):
            if re.fullmatch(r'[A-Z][A-Z \u2019\'\-]{5,}', l.strip()) and x > 0 and not body[x - 1].strip() and x + 1 < len(body) and not body[x + 1].strip():
                body = body[:x]
                break
        t = h['type_line']
        low = t.lower()
        m = re.search(r'(very rare|uncommon|common|rare|legendary|artifact)', low)
        rar = m.group(1) if m else 'rare'
        itype = re.split(r',\s*(?:very rare|uncommon|common|rare|legendary|artifact|rarity varies)', t, maxsplit=1, flags=re.I)[0].strip()
        itype = itype[:1].upper() + itype[1:]
        attune = 'requires attunement' in low
        areq = re.search(r'requires attunement\s+(by [^)]*)\)', t, re.I)
        name = h['name'].replace('\u2019', "'")
        name = title(re.sub(r'\s+', ' ', name))
        name = name.replace("'S ", "'s ")
        if not re.fullmatch(r"[A-Za-z][A-Za-z' ,\-+0-9()/]+", name):
            bad.append((book, name))
            continue
        desc = join_lines(body)
        desc = fx.text(desc).replace('\u2019', "'").strip()
        if len(desc) < 20:
            bad.append((book, name + ' (empty)'))
            continue
        name = FIX.get(name, name)
        if name in DROP:
            continue
        d = dict(id=slug(name), name=name, rarity=rar, itemType=itype, attunement=attune, description=desc[:6000], book=book)
        if areq:
            d['attunementReq'] = areq.group(1).strip()
        out.append(d)
    return out, bad


if __name__ == '__main__':
    fx = Fixer()
    seed = ROOT / 'data' / 'seed'
    items = json.load(open(seed / 'items.json'))
    have = known_ids(items)
    base = {k: {x['id']: x for x in items[k] if 'rarity' not in x} for k in ('weapons', 'armor')}
    res, allbad = [], []
    for bk in ORDER:
        r, bad = parse(bk, fx)
        print(bk, len(r), 'items', len(bad), 'bad', file=sys.stderr)
        allbad += bad
        for m in r:
            if m['id'] in have:
                continue
            have.add(m['id'])
            res.append(m)
    res += [m for m in MANUAL_ITEMS if m['id'] not in have]
    append_seed('items.json', route_all(res, base), sys.argv[1] if len(sys.argv) > 1 else None)
    print(len(res), 'new magic items; bad:', allbad, file=sys.stderr)
