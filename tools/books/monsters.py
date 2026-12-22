"""Parse monster stat blocks from the OCR'd books into MonsterDef JSON (appended to data/seed/monsters.json)."""
import json
import re
import sys
from difflib import get_close_matches
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
from common import *  # noqa

BOOKS_ORDER = ['mm14', 'vgtm', 'mtof', 'ggr', 'erftlw', 'tcoe', 'ttp', 'dmg14', 'phb14', 'xgte', 'wge']
SIZE = r'(Tiny|Small|Medium|Large|Huge|Gargantuan)'
SECTION = re.compile(r'^[\W_]*(ACTIONS|REACTIONS|LEGENDARY ACTIONS|BONUS ACTIONS|LAIR ACTIONS|REGIONAL EFFECTS)\b[\W_]*$', re.I)
LABELS = ['Saving Throws', 'Skills', 'Damage Vulnerabilities', 'Damage Resistances', 'Damage Immunities', 'Condition Immunities',
          'Senses', 'Languages', 'Challenge', 'Proficiency Bonus']
SMALLW = {'of', 'the', 'and', 'a', 'an', 'in', 'on', 'to', 'for', 'with', 'or', 'from', 'at', 'by', 'its', 'his', 'her', 'as', 'into'}
ENTRY = re.compile(r"^[^\w(]{0,3}((?:[A-Z][A-Za-z'\u2019\-/]*|\d+)(?: (?:[A-Za-z'\u2019\-/]+|\d+)){0,7}?(?: \([^)]{1,40}\))?)\.\s+(?=\S)")


def is_name(n):
    ws = re.sub(r'\([^)]*\)', '', n).split()
    return bool(ws) and all(w[:1].isupper() or w.lower() in SMALLW or w[:1].isdigit() for w in ws) and len(ws) <= 8


def cr_of(s):
    m = re.search(r'([\d/]+)', s.replace('Il', '1').replace('l/', '1/'))
    return m.group(1) if m else ''


def dp_scores(stream):
    """Decode a garbled 'score (+mod)' digit stream: six scores whose printed modifiers must equal floor((s-10)/2).
    Stray digits (OCR noise) may be skipped at a cost; the cheapest unique decoding wins."""
    best = {}

    def go(i, acc, cost):
        if cost > 3:
            return
        if len(acc) == 6:
            cost += len(stream) - i
            if cost <= 3:
                best.setdefault(cost, set()).add(tuple(acc))
            return
        for skip in (0, 1):
            j = i + skip
            for ln in (2, 1):
                if j + ln > len(stream):
                    continue
                s = int(stream[j:j + ln])
                if not 1 <= s <= 30 or (ln == 2 and stream[j] == '0'):
                    continue
                m = abs((s - 10) // 2)
                for pre in ('4', '1', ''):
                    ms = pre + str(m)
                    for sk2 in (0, 1):
                        if stream.startswith(ms, j + ln + sk2):
                            go(j + ln + sk2 + len(ms), acc + [s], cost + skip + sk2 + (1 if pre == '1' else 0))
    go(0, [], 0)
    for c in sorted(best):
        if len(best[c]) == 1:
            return [list(next(iter(best[c])))]
        return []
    return []


LAB = r'(Saving Throws|Skills|Damage Vulnerabilities|Damage Resistances|Damage Immunities|Condition Immunities|Senses|Languages|Challenge)'


def find_scores(body):
    end = next((x for x, l in enumerate(body[:45]) if re.match(r'^[\W_]*Chall', l.strip())), 45)
    txt = ' '.join(body[:end])
    pairs = re.findall(r'(?<![\d+\-])(\d{1,2})\s*\(\s*[+\-=\u2014\u2013]?\s*(\d{1,2})\s*\)', txt)
    ok = [int(a) for a, b in pairs if 1 <= int(a) <= 30 and abs((int(a) - 10) // 2) == int(b)]
    if len(ok) >= 6:
        labs = re.findall(r'\b(STR|DEX|CON|INT|WIS|CHA)\b', txt, re.I)
        if len(labs) == 6 and len({x.lower() for x in labs}) == 6:
            m = {l.lower(): v for l, v in zip(labs, ok[:6])}
            return [m[a] for a in ('str', 'dex', 'con', 'int', 'wis', 'cha')]
        return ok[:6]
    # garbled: digit stream of the lines between Speed and the first label
    sp = next((x for x, l in enumerate(body[:12]) if re.match(r'^[\W_]*Spe', l.strip())), 0)
    region = []
    for l in body[sp + 1:end]:
        if re.match(r'^[\W_]*' + LAB, l.strip()):
            break
        region.append(l)
    stream = re.sub(r'\D', '', ' '.join(re.sub(r'\b(STR|DEX|CON|INT|WIS|CHA)\b', '', l, flags=re.I) for l in region))
    for sol in dp_scores(stream):
        return sol
    return None


def parse_block(L, i, fx, book):
    # L[i] is the Armor Class line; size/type line before, name before that
    j, seen = i - 1, 0
    size_i = None
    while j >= 0 and seen < 3:
        if L[j].strip():
            seen += 1
            if re.match(r'^' + SIZE + r'\b', L[j].strip()) or re.match(r'^(Tiny|Small|Medium|Large|Huge|Gargantuan)', L[j].strip(), re.I):
                size_i = j
                break
        j -= 1
    if size_i is None:
        return None
    k = size_i - 1
    while k >= 0 and not L[k].strip():
        k -= 1
    raw_name = L[k].strip(' _|\'"“”.')
    st = L[size_i].strip()
    m = re.match(SIZE + r'\s+(.*?),\s*(.+)$', st)
    if not m:
        return None
    size, typ, align = m.group(1), m.group(2).strip(), m.group(3).strip()
    return dict(raw_name=raw_name, size=size, type=typ, align=align, name_i=k, ac_i=i)


def labelled(lines):
    """Joins the stat lines after Armor Class into label -> value."""
    out = {}
    extra = {}
    cur = None
    for ln in lines:
        t = ln.strip(' _|,\'"')
        if not t:
            continue
        m = re.match(r'^[\W_]*(Armor Class|Hit Po\w+|Speed|' + '|'.join(LABELS) + r')\b\s*(.*)$', t, re.I)
        if cur in ('Challenge', 'Proficiency Bonus') and not m:
            break
        if m:
            cur = 'Hit Points' if m.group(1).lower().startswith('hit') else m.group(1).title()
            out[cur] = m.group(2).strip()
        elif cur and (re.search(r'[.!?]\s+[A-Z]|[a-z]\.$|ACTIONS', t) or extra.get(cur, 0) >= 2):
            cur = None
        elif cur and not re.fullmatch(r'(?i)(\W*\b(STR|DEX|CON|INT|WIS|CHA)\b\W*)+', t) and not re.search(r'\bSTR\b|\bDEX\b', t) and not re.match(r'^\W*[\d=\- ]*\(?[+\-]?\d', t):
            out[cur] += ' ' + t
            extra[cur] = extra.get(cur, 0) + 1

    return out


def parse_entries(lines, fx):
    """Entries 'Name. text' from the lines of one section."""
    ents = []
    for ln in lines:
        t = ln.strip()
        if not t:
            continue
        t = re.sub(r"^[|_.'\"`,;:~\-\u2018\u2019]+\s*", '', t)
        m = ENTRY.match(t)
        if m and is_name(m.group(1)) and not re.match(r'^(Hit|Melee|Ranged|On|If|The|A|An|Each|Until)\b', m.group(1)):
            ents.append([m.group(1), t[m.end():]])
        elif ents:
            ents[-1][1] += ' ' + t
        else:
            ents.append(['', t])
    return ents


def action(name, desc, fx):
    desc = fx.text(re.sub(r'\s+', ' ', desc)).strip()
    d = dict(name=fx.text(name), kind='other', desc=desc)
    m = re.match(r'(?:Melee|Ranged|Melee or Ranged)(?: Weapon| Spell)? Attack:\s*\+(\d+) to hit,\s*(?:reach|range)\s+([\d/]+ ?(?:ft|feet)\.?)', desc)
    if m:
        d.update(kind='attack', attackBonus=int(m.group(1)), reach=m.group(2).replace('feet', 'ft.'))
        h = re.search(r'Hit:\s*\d+\s*\((\d+d\d+(?:\s*[+\-]\s*\d+)?)\)\s*(\w+)\s+damage', desc)
        if h:
            d['damage'] = h.group(1).replace(' ', '')
            d['damageType'] = h.group(2)
    return d


IDX_WORDS = set()
IDX_NAMES = {}


def build_index():
    for bk in BOOKS_ORDER:
        for ln in md_lines(bk):
            m = re.match(r"^([A-Z][A-Za-z' ,()\-]+?)\s*[.\s]{3,}\s*\d{1,3}$", ln.strip())
            if m:
                n = m.group(1).strip(' ,')
                if ',' in n:
                    a, b = [x.strip() for x in n.split(',', 1)]
                    n = f'{b} {a}'
                IDX_NAMES[key(n)] = n
                IDX_WORDS.update(w.lower() for w in re.findall(r"[A-Za-z']+", n))


def clean_name(raw, fx):
    rn = re.sub(r'^[^A-Za-z]+', '', raw)
    rn = re.sub(r'[^A-Za-z\u2019\' /\-]+$', '', rn).strip()
    ws = rn.split()
    if len(rn) < 3 or len(ws) > 7:
        return None
    for w in ws:
        if not (w.isupper() or w[:1].isupper() or w.lower() in SMALLW):
            return None
    k = key(rn)
    if k in IDX_NAMES:
        return title(IDX_NAMES[k])
    cm = get_close_matches(k, list(IDX_NAMES), 1, 0.86)
    if cm:
        return title(IDX_NAMES[cm[0]])
    out = []
    for w in ws:
        lw = w.lower()
        if lw in IDX_WORDS or fx.valid(lw) or lw in SMALLW:
            out.append(lw)
            continue
        if (w.isupper() or w == w.capitalize()) and len(w) >= 3:
            out.append(lw)
            continue
        c = get_close_matches(lw, list(IDX_WORDS), 1, 0.75)
        if not c:
            return None
        out.append(c[0])
    return title(' '.join(out))


def parse(book, fx):
    L = md_lines(book)
    heads = []
    for i, ln in enumerate(L):
        if re.match(r'^Armor Class\b', ln.strip(' _|\'"')):
            h = parse_block(L, i, fx, book)
            if h:
                heads.append(h)
    res, bad = [], []
    for n, h in enumerate(heads):
        end = heads[n + 1]['name_i'] if n + 1 < len(heads) else min(len(L), h['ac_i'] + 160)
        body = L[h['ac_i']:end]
        nums = find_scores(body)
        if not nums:
            bad.append((book, h['raw_name'], 'abilities'))
            continue
        ab_i = next((x for x, l in enumerate(body[:14]) if re.match(r'^[\W_]*(Saving|Skills|Damage|Condition|Senses|Languages|Chall)', l.strip())), 3)
        k = ab_i
        f = labelled(body[:48])
        ac = re.match(r'(\d+)\s*(?:\((.*?)\))?', f.get('Armor Class', ''))
        hp = re.match(r'(\d+)\s*(?:\((.*?)\))?', f.get('Hit Points', ''))
        if not ac or not hp or 'Challenge' not in f:
            bad.append((book, h['raw_name'], f'fields {list(f)}'))
            continue
        # body after the Challenge line
        cis = [x for x, l in enumerate(body) if re.match(r"^[\W_]*(Challenge|Proficiency Bonus)\b", l.strip()) and x < 40]
        if not cis:
            bad.append((book, h['raw_name'], 'no Challenge line'))
            continue
        ci = max(cis)
        rest = body[ci + 1:]
        # cut at lore prose: first all-caps heading line that is not a section header
        cut = len(rest)
        for x, l in enumerate(rest):
            t = l.strip()
            if re.fullmatch(r"[A-Z][A-Z '\u2019\-]{3,}", t) and not SECTION.match(t):
                cut = x
                break
        rest = rest[:cut]
        sec = 'traits'
        buckets = {'traits': [], 'actions': [], 'reactions': [], 'legendary': [], 'bonus': []}
        for l in rest:
            sm = SECTION.match(l.strip())
            if sm:
                s = sm.group(1).upper()
                sec = {'ACTIONS': 'actions', 'REACTIONS': 'reactions', 'LEGENDARY ACTIONS': 'legendary', 'BONUS ACTIONS': 'bonus'}.get(s, 'skip')
                buckets.setdefault('skip', [])
                if s == 'LEGENDARY ACTIONS':
                    buckets['traits'].append('Legendary Actions. ')
                continue
            if sec == 'skip' and 'skip' in buckets:
                continue
            buckets[sec].append(l)
        traits = [dict(name=fx.text(n_), desc=fx.text(re.sub(r'\s+', ' ', d_)).strip()) for n_, d_ in parse_entries(buckets['traits'], fx) if n_]
        actions = [action(n_, d_, fx) for n_, d_ in parse_entries(buckets['actions'], fx) if n_]
        actions += [dict(action(n_, d_, fx), name=fx.text(n_) + ' (Reaction)') for n_, d_ in parse_entries(buckets['reactions'], fx) if n_]
        actions += [dict(action(n_, d_, fx), name=fx.text(n_) + ' (Bonus Action)') for n_, d_ in parse_entries(buckets['bonus'], fx) if n_]
        actions += [dict(action(n_, d_, fx), name=fx.text(n_) + ' (Legendary)') for n_, d_ in parse_entries(buckets['legendary'], fx) if n_ and n_ != 'Legendary Actions']
        name = clean_name(h['raw_name'], fx)
        if not name:
            bad.append((book, h['raw_name'], 'name'))
            continue
        formula = (hp.group(2) or '').replace(' ', '')
        mon = dict(id=slug(name), name=name, size=h['size'], type=fx.text(h['type']).lower(), alignment=fx.text(h['align']).lower(),
                   cr=cr_of(f['Challenge']), ac=int(ac.group(1)), acNote=fx.text(ac.group(2) or ''), hp=int(hp.group(1)), hpFormula=formula,
                   speed=fx.text(f.get('Speed', '')), abilities=dict(zip(['str', 'dex', 'con', 'int', 'wis', 'cha'], nums)),
                   senses=fx.text(f.get('Senses', '')), languages=fx.text(f.get('Languages', '')).replace('—', '—'),
                   traits=traits, actions=actions, book=book)
        for lab, k_ in (('Damage Vulnerabilities', 'damageVulnerabilities'), ('Damage Resistances', 'damageResistances'),
                        ('Damage Immunities', 'damageImmunities'), ('Condition Immunities', 'conditionImmunities')):
            if f.get(lab):
                mon[k_] = fx.text(f[lab])
        res.append(mon)
    return res, bad


FIX = {
    'Hell Hounp': 'Hell Hound', 'Ruc of Smothering': 'Rug of Smothering', 'Twic Blight': 'Twig Blight', 'Ochre Elly': 'Ochre Jelly',
    'Lizard King/queen': 'Lizard King/Queen', 'Ick Mephit': 'Ice Mephit', 'Saber-Iloothed Tiger': 'Saber-Toothed Tiger',
    'Oquetzalcoatlus': 'Quetzalcoatlus', 'Swarm of Cranium Rat': 'Swarm of Cranium Rats', 'Swarm of Rot Gruss': 'Swarm of Rot Grubs',
    'Martial \u2018arts Adept': 'Martial Arts Adept', 'War Pries': 'War Priest', 'Ogre Howpau': 'Ogre Howdah', 'Thorny': 'Vegepygmy Thorny',
    'Quicklin': 'Quickling', 'Counrerriux Blastseeker': 'Counterflux Blastseeker', 'Living Burning Handb': 'Living Burning Hands',
    'Duergar K Avalrachni': 'Duergar Kavalrachni',
}
# garbled headings with no safe correction
DROP = {'Uipper', 'Hoon', 'Tae Angry', 'Mn Eladrin', 'Clawfoo', 'Fastiet', 'Ror "troll', 'Hawk (falcon', 'Lady Illmarrow Actions',
        'Ycaloth', 'Anarch', 'Commander', 'Inspired'}


if __name__ == '__main__':
    fx = Fixer()
    build_index()
    seed = ROOT / 'data' / 'seed'
    have = {m['id'] for m in json.load(open(seed / 'monsters.json'))}
    out, allbad = [], []
    for bk in BOOKS_ORDER:
        r, bad = parse(bk, fx)
        print(bk, len(r), 'parsed', len(bad), 'bad', file=sys.stderr)
        allbad += bad
        for m in r:
            m['name'] = FIX.get(m['name'], m['name'])
            m['id'] = slug(m['name'])
            if m['name'] in DROP or not m['actions']:
                allbad.append((bk, m['name'], 'dropped'))
                continue
            if not m['actions']:
                allbad.append((bk, m['name'], 'no actions parsed (kept)'))
            if m['id'] in have:
                continue
            have.add(m['id'])
            out.append(m)
    append_seed('monsters.json', out, sys.argv[1] if len(sys.argv) > 1 else None)
    print(len(out), 'new monsters', file=sys.stderr)
    for b in allbad:
        print('  bad', b, file=sys.stderr)
