"""Shared helpers for importing the scanned sourcebooks in material/ (a PDF and its OCR'd .md per book) into data/seed/ (appended to the one file per content type: spells.json, monsters.json, items.json).

The books are OCR'd page scans, so the text has systematic damage (l/t/I/1 confusions, split words, "Id6").
`Fixer` repairs tokens against a vocabulary built from the corpus itself plus the system word list.
"""
import collections
import json
import re
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
BOOKS = ROOT / 'material'
SEED = ROOT / 'data' / 'seed'


def _lines(rows, pad):
    return ',\n'.join(pad + json.dumps(r, ensure_ascii=False, separators=(',', ':')) for r in rows)


def dump_seed(data, name):
    """Serialise a seed file in its on-disk style: one compact entry per line (spells, backgrounds, items) or indent 2."""
    if name in ('spells.json', 'backgrounds.json'):
        return '[\n' + _lines(data, ' ') + '\n]\n'
    if name == 'items.json':
        return '{\n' + ',\n'.join(f' "{k}":[\n{_lines(v, "  ")}\n ]' for k, v in data.items()) + '\n}\n'
    return json.dumps(data, indent=2, ensure_ascii=False) + '\n'


def append_seed(name, new, dest=None):
    """Append `new` (a list, or {weapons, armor, gear} (any subset) for items.json) to data/seed/<name>. With `dest`, write only
    the new entries there instead (dry run). The importers skip ids already present, so re-running adds nothing twice."""
    if dest:
        Path(dest).write_text(dump_seed(new, name))
        return
    path = SEED / name
    data = json.load(open(path))
    if isinstance(data, dict):
        for k, v in new.items():
            data[k].extend(v)
    else:
        data.extend(new)
    path.write_text(dump_seed(data, name))

CLEAN = ('eepc', 'tcoe', 'scag', 'ggr', 'erftlw', 'wge', 'ttp')

FRAG = {'nd', 'r', 'n', 're', 'll', 'ils', 'ing', 'ed', 'er', 'ly', 'ct', 'ch', 'ea', 've', 'ss', 'ne', 'ny', 'ke', 'se', 'te'}

# file stem -> sourcebook id (shared/sources.ts); ids not in SOURCES are added there by the importer.
BOOK_FILES = {
    'phb14': "D&D 5E - Player's Handbook",
    'dmg14': "D&D 5E - Dungeon Master's Guide",
    'mm14': 'D&D 5E - Monster Manual',
    'xgte': "D&D 5E - Xanathar's Guide to Everything",
    'tcoe': "D&D 5E - Tasha's Cauldron of Everything",
    'mtof': "D&D 5E - Mordenkainen's Tome of Foes",
    'vgtm': "D&D 5E - Volo's Guide to Monsters",
    'scag': "D&D 5E - Sword Coast Adventurer's Guide",
    'ggr': "D&D 5E - Guildmasters' Guide to Ravnica",
    'erftlw': 'D&D 5E - Eberron - Rising from the Last War',
    'eepc': "D&D 5E - Elemental Evil Player's Companion",
    'ttp': 'D&D 5E - The Tortle Package',
    'wge': 'D&D 5E - Wayfinders Guide to Eberron',
}


def pdf(book):
    return BOOKS / (BOOK_FILES[book] + '.pdf')


def md_lines(book):
    return (BOOKS / (BOOK_FILES[book] + '.md')).read_text(encoding='utf8').replace('\f', '').split('\n')


def slug(name):
    s = name.lower().replace('\u2019', '').replace("'", '')
    s = re.sub(r'[^a-z0-9]+', '-', s).strip('-')
    return s


def key(name):
    return re.sub(r'[^a-z]', '', name.lower())


SMALL = {'of', 'the', 'and', 'to', 'a', 'an', 'in', 'on', 'with', 'for', 'from', 'or', 'at', 'by'}


def title(name):
    words = re.sub(r'\s+', ' ', name.strip()).split(' ')
    out = []
    for i, w in enumerate(words):
        lw = w.lower()
        if i and lw in SMALL:
            out.append(lw)
        else:
            out.append('-'.join(p[:1].upper() + p[1:].lower() for p in lw.split('-')))
    return ' '.join(out).replace("'S", "'s")


def bbox_pages(book, first=None, last=None):
    """Yield (page_no, width, [(x, y, text)]) lines from pdftotext -bbox-layout."""
    args = ['pdftotext', '-bbox-layout']
    if first:
        args += ['-f', str(first), '-l', str(last or first)]
    out = subprocess.run(args + [str(pdf(book)), '-'], capture_output=True, text=True).stdout
    pages = re.split(r'<page ', out)[1:]
    for n, p in enumerate(pages, first or 1):
        w = float(re.search(r'width="([\d.]+)"', p).group(1))
        lines = []
        for m in re.finditer(r'<line xMin="([\d.]+)" yMin="([\d.]+)"[^>]*>(.*?)</line>', p, re.S):
            words = re.findall(r'<word[^>]*>(.*?)</word>', m.group(3), re.S)
            text = ' '.join(words).replace('&amp;', '&').replace('&apos;', "'").replace('&quot;', '"')
            lines.append((float(m.group(1)), float(m.group(2)), text))
        yield n, w, lines


class Fixer:
    """OCR repair against a corpus vocabulary."""

    CONF = [('l', 't'), ('t', 'l'), ('I', 'l'), ('l', 'I'), ('1', 'l'), ('l', '1'), ('i', 'l'), ('l', 'i'), ('o', 'e'),
            ('e', 'o'), ('c', 'e'), ('e', 'c'), ('0', 'o'), ('O', 'o'), ('I', 't'), ('V', 'Y'), ('rn', 'm'), ('ii', 'u'),
            ('li', 'h'), ('ll', 'h'), ('I', 'i'), ('1', 'i'), ('A', 'a'), ('li', 'fl'), ('I', 'f'), ('1', 'f'), ('l', 'f')]

    def __init__(self):
        words = Path('/usr/share/dict/words')
        self.dict = set(w.strip().lower() for w in words.read_text().split('\n')) if words.exists() else set()
        self.freq = collections.Counter()
        # corpus vocabulary from every extracted book
        self.clean = collections.Counter()
        for f in BOOKS.glob('*.md'):
            c = any(BOOK_FILES[b] == f.stem for b in CLEAN)
            for w in re.findall(r"[A-Za-z]+(?:['\u2019][a-z]+)?", f.read_text(encoding='utf8')):
                self.freq[w.lower().replace('\u2019', "'")] += 1
                if c:
                    self.clean[w.lower().replace('\u2019', "'")] += 1
        self.cache = {}

    def valid(self, w):
        lw = w.lower()
        if lw.endswith("'s"):
            lw = lw[:-2]
        return lw in self.dict or (len(lw) >= 3 and self.clean[lw] >= 2)

    def word(self, w):
        """Best correction of one alphabetic token."""
        if w in self.cache:
            return self.cache[w]
        lw = w.lower()
        res = w
        if not self.valid(w):
            best, bf = None, 0
            cands = {w: 0}
            for step in range(1, 4):
                for c0 in [c for c, n in cands.items() if n == step - 1]:
                    for a_, b_ in self.CONF:
                        for m in re.finditer(re.escape(a_), c0):
                            c = c0[:m.start()] + b_ + c0[m.end():]
                            if c not in cands and len(c) <= len(w) + 1:
                                cands[c] = step
            best, bf, be = None, 0, 9
            for c, n in cands.items():
                if n == 0 or not self.valid(c):
                    continue
                f = self.clean[c.lower()] + self.freq[c.lower()] // 10 + 1
                if n < be or (n == be and f > bf):
                    best, bf, be = c, f, n
            if best and bf >= 1:
                res = best
        if res != w and not w.isupper():
            res = res[:1].upper() + res[1:].lower() if w[:1].isupper() else res.lower()
        elif res != w:
            res = res.upper()
        self.cache[w] = res
        return res

    def text(self, s):
        # digit confusion in dice and numbers
        s = re.sub(r'\b[Il1|]d(\d+)', r'1d\1', s)
        s = re.sub(r'\b([0-9OIl]+)d(\d+)', lambda m: m.group(1).replace('O', '0').replace('I', '1').replace('l', '1') + 'd' + m.group(2), s)
        def num(m):
            t = m.group(1)
            if re.search(r'\d', t) or len(t) >= 2 or t in ('I', 'l'):
                return t.replace('O', '0').replace('I', '1').replace('l', '1').replace('S', '5')
            return t
        s = re.sub(r'\b([0-9OIlS]{1,5})(?=[ -](?:feet|feel|fee!|foot|fool|miles?|minutes?|minule|hours?|rounds?|gp|sp|cp|hit points?|hil points?)\b)', num, s)
        s = re.sub(r'(\d)[.\- ]fool\b', r'\1-foot', s)
        s = re.sub(r'(\d+)[ -]fee[l!]\b', r'\1 feet', s)
        s = re.sub(r'\bthal\b', 'that', s)
        s = re.sub(r'\blakes\b', 'takes', s)
        s = re.sub(r'-foot\.', '-foot-', s)
        s = re.sub(r'\blo\b', 'to', s)
        s = s.replace('\u00ad', '').replace('­', '')
        toks = re.split(r"([A-Za-z]+(?:['\u2019][A-Za-z]+)?)", s)
        # merge split words: "a nd" -> "and"
        i = 0
        out = []
        while i < len(toks):
            t = toks[i]
            if i + 2 < len(toks) and t.isalpha() and toks[i + 1] == ' ' and toks[i + 2].isalpha():
                a, b = t, toks[i + 2]
                j = a + b
                if self.valid(j) and len(a) <= 3 and len(b) <= 4 and (not self.valid(a) or not self.valid(b) or (b.lower() in FRAG and self.freq[j.lower()] >= 100)):
                    out.append(j)
                    i += 3
                    continue
            if re.fullmatch(r"[A-Za-z]+(?:['\u2019][A-Za-z]+)?", t):
                out.append(self.word(t))
            else:
                out.append(t)
            i += 1
        return ''.join(out)

    def suspects(self, s):
        return [w for w in re.findall(r'[A-Za-z]+', s) if len(w) > 2 and not self.valid(w)]


def join_lines(lines):
    """Re-flow hard-wrapped text into paragraphs (a paragraph break before 'At Higher Levels' and bullet-ish starts)."""
    out = []
    cur = ''
    for ln in lines:
        ln = ln.strip()
        if not ln:
            continue
        if re.match(r'^(At Higher Levels|Cantrip Upgrade)\b', ln, re.I) and cur:
            out.append(cur)
            cur = ln
            continue
        if cur.endswith(('-', '\u00ad')) and re.match(r'[a-z]', ln):
            cur = cur[:-1] + ln if not re.search(r'\d-$', cur) else cur + ln
        else:
            cur = (cur + ' ' + ln).strip()
    if cur:
        out.append(cur)
    return '\n'.join(out)
