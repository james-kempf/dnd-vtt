"""Parse spell blocks out of the extracted book text into SpellDef JSON (appended to data/seed/spells.json)."""
import json
import re
import sys
from difflib import get_close_matches

sys.path.insert(0, str(__import__('pathlib').Path(__file__).parent))
from common import *  # noqa

SCHOOLS = ['abjuration', 'conjuration', 'divination', 'enchantment', 'evocation', 'illusion', 'necromancy', 'transmutation']
ORD = {'1': 1, 'l': 1, 'i': 1, '|': 1, '2': 2, 'z': 2, '3': 3, '4': 4, '5': 5, 's': 5, '6': 6, 'b': 6, '7': 7, '8': 8, '9': 9, 'g': 9}
BOOK_ORDER = ['phb14', 'xgte', 'tcoe', 'scag', 'eepc', 'ggr', 'erftlw', 'vgtm', 'wge']
ABIL = {'strength': 'str', 'dexterity': 'dex', 'constitution': 'con', 'intelligence': 'int', 'wisdom': 'wis', 'charisma': 'cha'}


def parse_level(line):
    t = line.strip().strip('\u00b7').strip()
    low = t.lower()
    ritual = 'ritual' in low
    low = re.sub(r'\(.*', '', low).strip()
    flat = re.sub(r'[^a-z0-9|!/~]', '', low)
    sc = None
    for tok in re.findall(r'[a-z]{6,}', low):
        mm = get_close_matches(tok, SCHOOLS, 1, 0.75)
        if mm:
            sc = mm[0]
    if not sc:
        mm = get_close_matches(flat[-12:], SCHOOLS, 1, 0.7)
        if mm:
            sc = mm[0]
    if not sc:
        return None
    if re.search(r'c[a-z]{0,2}[nl][lt]?r[il]p|cantrip|calltrip', low):
        return (0, sc, ritual)
    m = re.match(r'^[^a-z0-9|]*([0-9a-z|])', flat) if flat else None
    if not m:
        return None
    # the ordinal ends in st/nd/rd/th right before "level": require that shape near the start
    if not re.match(r'^[0-9a-z|!~]{1,3}(st|nd|rd|th|s|n)?[-./~]*[a-z!/|1]{0,3}[vy]?[a-z]?[l!i1/]', flat):
        return None
    lv = ORD.get(m.group(1))
    if not lv:
        return None
    return lv, sc, ritual


JUNK = re.compile(r'^(CHAPTER\s+\d+.*|PART\s+\d.*|\d{1,3}|.*SPELLS\s*\d*|SPELL DESCRIPTIONS|\W*)$')


def find_blocks(book):
    L = md_lines(book)
    blocks = []
    for i, ln in enumerate(L):
        if not re.match(r'^Casting\s*Tim', ln, re.I):
            continue
        # level line within the three preceding non-blank lines
        j, seen, lv = i - 1, 0, None
        while j >= 0 and seen < 3:
            if L[j].strip():
                seen += 1
                lv = parse_level(L[j])
                if lv:
                    break
            j -= 1
        if not lv:
            print(f'  [{book}] no level line before line {i + 1}: {L[i][:40]}', file=sys.stderr)
            continue
        k = j - 1
        while k >= 0 and not L[k].strip():
            k -= 1
        name = re.sub(r'^SPELL:\s*', '', L[k].strip()).strip('· ')
        blocks.append(dict(book=book, name=name, lv=lv, start=i, name_idx=k))
    for n, b in enumerate(blocks):
        b['end'] = blocks[n + 1]['name_idx'] if n + 1 < len(blocks) else min(len(L), b['start'] + 90)
        b['lines'] = L[b['start']:b['end']]
    return blocks


def fields(b, fx):
    lines = [l for l in b['lines']]
    labels = ['Casting Tim', 'Range', 'Components', 'Duration']
    vals = {}
    idx = 0
    cur = None
    desc_start = None
    for n, ln in enumerate(lines):
        m = re.match(r'^(Casting\s*Tim\w*|Range|Components?|Dura\w*|Duralion)\s*[:;]\s*(.*)$', ln.strip(), re.I)
        if m:
            lab = m.group(1).lower()
            cur = 'time' if lab.startswith('cast') else 'range' if lab.startswith('range') else 'comp' if lab.startswith('comp') else 'dur'
            vals[cur] = m.group(2).strip()
            last = n
            continue
        if cur and cur != 'dur' and ln.strip() and desc_start is None:
            vals[cur] += ' ' + ln.strip()
            continue
        if cur == 'dur':
            desc_start = n
            break
    if desc_start is None or 'dur' not in vals:
        return None
    desc = [l for l in lines[desc_start:] if not JUNK.match(l.strip())]
    return vals, desc


def clean_value(s, fx):
    s = fx.text(s).strip()
    s = re.sub(r'^[Il|](?=\s)', '1', s)
    s = re.sub(r'^([A-Za-z]\.)+\s*', '', s)
    return re.sub(r'\s+', ' ', s)


def build(b, fx, canon):
    f = fields(b, fx)
    if not f:
        return None
    vals, desc = f
    lvl, school, ritual = b['lv']
    name = canon.get(key(b['name'])) or title(re.sub(r'\bs\b', 's', b['name'].replace('\u2019', "'")))
    text = fx.text(join_lines(desc))
    text = text.strip()
    comp = clean_value(vals.get('comp', ''), fx)
    dur = clean_value(vals['dur'], fx)
    conc = dur.lower().startswith('concentration')
    time = clean_value(vals.get('time', ''), fx)
    rng = clean_value(vals.get('range', ''), fx)
    comp = re.sub(r'^[\\|]+', '', comp)
    comp = re.sub(r'^([VS]), 5\b', r'\1, S', comp)
    comp = re.sub(r'\bV, 5\b', 'V, S', comp)
    comp = re.sub(r'(\w)- (\w)', lambda m: m.group(1) + m.group(2), comp)
    time = re.sub(r'(\w)- (\w)', lambda m: m.group(1) + m.group(2), time)
    m_ = re.search(r'\bRange: (.*)$', time)
    if m_ and not rng:
        rng, time = m_.group(1).strip(), time[:m_.start()].strip()
    ritual = ritual or bool(re.search(r'\britual\b', time, re.I))
    s = dict(id=slug(name), name=name, level=lvl, school=school.capitalize(), castingTime=time, range=rng,
             components=comp, duration=dur[0].upper() + dur[1:] if dur else dur, concentration=conc, ritual=ritual,
             classes=[], description=text, book=b['book'])
    m = re.search(r'(\d+d\d+(?:\s*\+\s*\d+)?)\s+(acid|bludgeoning|cold|fire|force|lightning|necrotic|piercing|poison|psychic|radiant|slashing|thunder)\s+damage', text)
    if m:
        s['damage'] = m.group(1).replace(' ', '')
        s['damageType'] = m.group(2)
    m = re.search(r'regains?\s+(?:a number of hit points equal to\s+)?(\d+d\d+(?:\s*\+\s*\d+)?)', text)
    if m and re.search(r'hit points', text):
        s['healing'] = m.group(1).replace(' ', '')
    m = re.search(r'\b(Strength|Dexterity|Constitution|Intelligence|Wisdom|Charisma) saving throw', text)
    if m:
        s['save'] = ABIL[m.group(1).lower()]
    if re.search(r'(ranged|melee) spell attack', text):
        s['attack'] = True
    m = re.search(r'(\d+)-foot[- ](radius|cone|cube|line|sphere)', rng + ' ' + text[:400])
    if m:
        shape = {'radius': 'circle', 'sphere': 'circle', 'cone': 'cone', 'cube': 'cube', 'line': 'line'}[m.group(2)]
        a = dict(shape=shape, size=int(m.group(1)))
        if shape == 'line':
            w = re.search(r'(\d+) feet wide', text)
            a['width'] = int(w.group(1)) if w else 5
        s['aoe'] = a
    return s


DISPLAY = {}
# headings the OCR still garbles (name, classes); classes from the printed lists, whose names wrap across lines
OVR = {
    'alp': ('Aid', ['cleric', 'paladin']),
    'destructivewave': ('Destructive Wave', ['cleric', 'paladin']),
    'drawmjsinstantsummons': ("Drawmij's Instant Summons", ['wizard']),
    'foccloup': ('Fog Cloud', ['druid', 'ranger', 'sorcerer', 'wizard']),
    'hattorfthorns': ('Hail of Thorns', ['ranger']),
    'mordenkainensfaithfulhound': ("Mordenkainen's Faithful Hound", ['wizard']),
    'mordenkainensmagnificentmansion': ("Mordenkainen's Magnificent Mansion", ['bard', 'wizard']),
    'mordenkainensprivatesanctum': ("Mordenkainen's Private Sanctum", ['wizard']),
    'protectionfromevilandgoop': ('Protection from Evil and Good', ['cleric', 'paladin', 'warlock', 'wizard']),
}
CLASSES = ('bard', 'cleric', 'druid', 'paladin', 'ranger', 'sorcerer', 'warlock', 'wizard', 'artificer')


def class_lists_text(book, path=None):
    """Spell-list sections ('BARD SPELLS' ...) of OCR text: class -> set of name keys (consecutive lines joined too)."""
    L = open(path, encoding='utf8').read().split('\n') if path else md_lines(book)
    out = {}
    cur = None
    started = False
    for i, ln in enumerate(L):
        t = ln.strip(' _\u2018\u2019\'"`|')
        m = re.fullmatch(r'(\w+) SPELLS', t, re.I)
        if m and m.group(1).lower() in CLASSES:
            cur, started = m.group(1).lower(), True
            continue
        if started and re.match(r'^Casting Time', t):
            break
        if not cur or len(t) < 3 or re.match(r'^(\d|[1l]st|2nd|3rd|[4-9]th|ist|QTH)\b.*LEVEL', t, re.I) or re.search(r'cantrips|^\d+\s*$', t, re.I):
            continue
        nxt = [re.sub(r'\s*\(.*', '', u.strip(' _\'')) for u in L[i + 1:i + 4] if u.strip()]
        ks = [key(re.sub(r'\s*\(.*', '', t))] + [key(u) for u in nxt]
        st = out.setdefault(cur, set())
        for n_ in (1, 2):
            st.add(''.join(ks[:n_]))
        DISPLAY.setdefault(ks[0], re.sub(r'\s*\(.*', '', t).strip())
    return out


def finish_name(raw, fx):
    n = raw.replace('\u2019', "'").strip()
    n = re.sub(r"\bS\b", "'S", n) if re.search(r"[A-Z]+ S [A-Z]", n) else n
    n = re.sub(r"'S", "'s", title(n))
    n = re.sub(r'\b([A-Za-z]) ([A-Za-z]{3,})\b', lambda m: m.group(1) + m.group(2) if fx.valid(m.group(1) + m.group(2)) and m.group(1).lower() not in ('a', 'i') else m.group(0), n)
    return title(fx.text(n)).replace(" 'S", "'s")


if __name__ == '__main__':
    fx = Fixer()
    allb = []
    for bk in BOOK_ORDER:
        bl = find_blocks(bk)
        print(bk, len(bl), file=sys.stderr)
        allb += bl
    lists = {}
    XG = '/tmp/claude-1000/s/459843400969/scratchpad/xg/xgte_lists.txt'
    for bk in ('phb14', 'xgte', 'eepc'):
        for c, ks in class_lists_text(bk, XG if bk == 'xgte' else None).items():
            lists.setdefault(c, set()).update(ks)
    tl = md_lines('tcoe')
    i0 = next(i for i, l in enumerate(tl) if l.strip() == 'Level Spell School')
    rows = []
    for l in tl[i0 + 1:i0 + 40]:
        m = re.match(r'^(0|\d(?:st|nd|rd|th)|Ist)[\W_]*\s+(.+?)\s+(Abjuration|Conjuration|Divination|Enchantment|Evocation|Illusion|Necromancy|Transmutation)\s*$', l.strip())
        if m:
            rows.append(m.group(2).strip(' _=~-\u00a9\u2014'))
    ci = next(i for i, l in enumerate(tl) if l.strip().startswith('Ritual Class'))
    crow = [re.sub(r'^No\W*', '', l.strip()) for l in tl[ci + 1:ci + 40] if l.strip().startswith('No')]
    assert len(rows) == len(crow), (len(rows), len(crow))
    for nm, cl in zip(rows, crow):
        nm = nm.replace('\u2019', "'")
        DISPLAY[key(nm)] = nm
        for c in re.split(r',\s*', cl):
            lists.setdefault(re.sub(r'^[^a-z]+', '', c.strip().lower()), set()).add(key(nm))
    allkeys = set().union(*lists.values())
    spells = {}
    dropped = []
    for b in allb:
        s = build(b, fx, {})
        if not s:
            print('  unparsed block', b['book'], b['name'], file=sys.stderr)
            continue
        rawk = key(b['name'])
        if rawk in OVR:
            s['name'], s['classes'] = OVR[rawk][0], OVR[rawk][1]
            s['id'] = slug(s['name'])
            spells.setdefault(s['id'], s)
            continue
        if rawk in DISPLAY:
            s['name'] = title(DISPLAY[rawk])
        else:
            cm = get_close_matches(rawk, list(DISPLAY), 1, 0.82)
            s['name'] = title(DISPLAY[cm[0]]) if cm else finish_name(b['name'], fx)
            if b['book'] in ('phb14', 'xgte') and not cm:
                dropped.append((b['book'], s['name'], 'not in lists', []))
                continue
        k = key(s['name'])
        s['id'] = slug(s['name'])
        s['classes'] = sorted(c for c, ks in lists.items() if k in ks or (len(k) > 8 and get_close_matches(k, ks, 1, 0.92)))
        if s['id'] not in spells:
            spells[s['id']] = s
    seed = ROOT / 'data' / 'seed'
    have = {x['id'] for x in json.load(open(seed / 'spells.json'))}
    FIX = {'Antipathy/sympathy': 'Antipathy/Sympathy', 'Transport Via Plants': 'Transport via Plants', 'Meld Into Stone': 'Meld into Stone'}
    # same spell under another id in the existing seed
    ALIAS = {'locate-animals-or-plants': 'locate-animals-and-plants', 'rarys-telepathic-bond': 'telepathic-bond'}
    out, skipped = [], []
    for s in spells.values():
        s['name'] = FIX.get(s['name'], s['name']).replace('\u2019', "'").replace("'\u2019", "'")
        if re.search(r'[~\u2014:]|\bOe\b', s['name']) or not s['classes']:
            skipped.append(s['name'])
            continue
        s['id'] = slug(s['name'])
        if s['id'] in have or s['id'] in ALIAS:
            continue
        have.add(s['id'])
        s['description'] = s['description'].replace('\u2019', "'")
        out.append(s)
    out.sort(key=lambda s: (s['book'], s['name']))
    append_seed('spells.json', out, sys.argv[1] if len(sys.argv) > 1 else None)
    print(len(out), 'new spells written; skipped (garbled):', skipped, file=sys.stderr)
    print(len(spells), 'spells;', sum(1 for s in spells.values() if not s['classes']), 'without classes', file=sys.stderr)
    for d in dropped:
        print('  dropped', d, file=sys.stderr)
