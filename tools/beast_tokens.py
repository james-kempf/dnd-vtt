#!/usr/bin/env python3
"""Generate 256x256 pixel-art token images for the bestiary's beast creatures (local, no network).

Each beast is drawn on a 64x64 pixel grid (one art pixel = 4 output pixels, nearest-neighbour),
shaded with a light from the top-left, given a selective dark outline, and set inside a circular
token disc. Silhouettes are chosen from the creature's name and movement (fly, swim, climb, burrow).

Usage: python3 tools/beast_tokens.py [--db data/seed/monsters.json] [--out client/public/tokens/beasts]
Writes one PNG per beast and rewrites each beast's "portrait" in the monsters JSON to /tokens/beasts/<id>.png.
"""
import argparse
import hashlib
import json
import math
import os
import re
from PIL import Image, ImageDraw

GRID = 64          # art pixels per side
SCALE = 4          # output pixels per art pixel -> 256x256
SIZE_SCALE = {"Tiny": 0.45, "Small": 0.6, "Medium": 0.75, "Large": 0.9, "Huge": 1.0, "Gargantuan": 1.0}

# Base colours per fur/skin family: (base, light, shadow)
FAMILY = {
    "brown":  ((126, 84, 52), (168, 120, 80), (84, 52, 32)),
    "grey":   ((128, 130, 136), (172, 174, 178), (84, 86, 94)),
    "black":  ((58, 52, 50), (92, 84, 80), (30, 26, 26)),
    "white":  ((222, 224, 230), (246, 248, 250), (160, 166, 178)),
    "tan":    ((176, 140, 98), (206, 170, 124), (126, 96, 64)),
    "green":  ((74, 128, 72), (110, 164, 98), (44, 84, 46)),
    "blue":   ((70, 110, 160), (104, 146, 196), (40, 66, 104)),
    "grey-blue": ((96, 116, 140), (130, 150, 176), (60, 76, 96)),
    "red":    ((156, 70, 58), (196, 104, 84), (104, 40, 34)),
    "dun":    ((154, 118, 76), (190, 152, 104), (104, 76, 46)),
    "yellow": ((198, 164, 72), (228, 196, 110), (138, 110, 44)),
}
OUTLINE = (24, 18, 16)
EYE = (250, 230, 120)
DISC_DARK = (31, 26, 20)
DISC_RING = (201, 162, 39)


def colour_for(name, mtype, traits_text):
    n = name.lower()
    if "polar" in n or "white" in n or "frost" in n or "ice" in n or "winter" in n:
        return "white"
    if "black bear" in n or "crow" in n or "raven" in n or "panther" in n or "bat" in n or "shark" in n or "killer" in n:
        return "black"
    if "bear" in n or "badger" in n or "wolf" in n or "boar" in n or "mule" in n or "camel" in n:
        return "brown"
    if "elk" in n or "deer" in n or "goat" in n or "horse" in n or "pony" in n or "mastiff" in n or "lion" in n:
        return "tan" if ("horse" in n or "pony" in n) else "dun"
    if "frog" in n or "toad" in n or "lizard" in n or "crocodile" in n or "snake" in n or "serpent" in n or "viper" in n or "constrictor" in n:
        return "green"
    if "crab" in n or "plesio" in n or "sea" in n or "octopus" in n or "shark" in n or "whale" in n or "quipper" in n:
        return "blue"
    if "beetle" in n or "centipede" in n or "scorpion" in n:
        return "red" if "fire" in n else "black"
    if "wasp" in n or "owl" in n or "eagle" in n or "vulture" in n or "hawk" in n or "stirge" in n:
        return "brown"
    if "rat" in n or "weasel" in n or "jackal" in n or "hyena" in n or "cat" in n or "tiger" in n:
        return "grey" if "rat" in n else "yellow"
    if "mammoth" in n or "elephant" in n or "rhinoceros" in n or "triceratops" in n:
        return "grey-blue"
    if "tyrannosaurus" in n or "rex" in n:
        return "green"
    return "grey" if "dire" in n else "brown"


def archetype(name, speed):
    n = name.lower()
    if "swarm" in n:
        return "swarm"
    if "snake" in n or "constrictor" in n or "viper" in n or "serpent" in n:
        return "snake"
    if "spider" in n:
        return "spider"
    if "crab" in n or "scorpion" in n:
        return "crab"
    if "shark" in n or "whale" in n or "quipper" in n or "sea-horse" in n or "sea horse" in n:
        return "fish"
    if "octopus" in n:
        return "octopus"
    if "centipede" in n or "beetle" in n or "wasp" in n:
        return "insect"
    if "tyrannosaurus" in n or "triceratops" in n or "plesiosaurus" in n:
        return "dino"
    if "frog" in n or "toad" in n or "lizard" in n or "crocodile" in n:
        return "lizard"
    if "bat" in n:
        return "bat"
    if "fly" in speed or "fly " in speed:
        return "bird"
    return "quadruped"


class Art:
    """Draws a silhouette mask and paints it with shading and outline."""

    def __init__(self):
        self.mask = Image.new("L", (GRID, GRID), 0)
        self.detail = Image.new("L", (GRID, GRID), 0)  # darker interior strokes (shadow)
        self.eyes = []

    def ell(self, cx, cy, rx, ry, dark=False):
        ImageDraw.Draw(self.detail if dark else self.mask).ellipse([cx - rx, cy - ry, cx + rx, cy + ry], fill=255)

    def poly(self, pts, dark=False):
        ImageDraw.Draw(self.detail if dark else self.mask).polygon(pts, fill=255)

    def line(self, pts, w, dark=False):
        d = self.detail if dark else self.mask
        ImageDraw.Draw(d).line(pts, fill=255, width=w, joint="curve")
        r = w / 2
        for x, y in pts:
            ImageDraw.Draw(d).ellipse([x - r, y - r, x + r, y + r], fill=255)

    def rect(self, x0, y0, x1, y1):
        ImageDraw.Draw(self.mask).rectangle([x0, y0, x1, y1], fill=255)


def draw_quadruped(a, s, cx, cy, legs=4):
    a.ell(cx, cy, 16 * s, 10 * s)                          # body
    a.ell(cx + 17 * s, cy - 6 * s, 7 * s, 6.5 * s)         # head
    a.ell(cx + 22 * s, cy - 3 * s, 3.5 * s, 2.5 * s)       # snout
    a.poly([(cx + 13 * s, cy - 11 * s), (cx + 16 * s, cy - 18 * s), (cx + 19 * s, cy - 10 * s)])  # ear
    a.line([(cx - 14 * s, cy - 2 * s), (cx - 24 * s, cy - 8 * s)], max(2, int(3 * s)))          # tail
    xs = [cx - 10 * s, cx + 9 * s] if legs == 4 else [cx - 8 * s, cx + 8 * s]
    for x in xs:
        a.rect(int(x - 2 * s), int(cy + 6 * s), int(x + 2 * s), int(cy + 17 * s))
        a.rect(int(x - 3 * s), int(cy + 14 * s), int(x + 3 * s), int(cy + 18 * s))
    a.eyes.append((cx + 18 * s, cy - 7 * s))


def draw_bird(a, s, cx, cy):
    a.ell(cx, cy, 10 * s, 7 * s)
    a.ell(cx + 9 * s, cy - 6 * s, 5 * s, 5 * s)
    a.poly([(cx + 13 * s, cy - 6 * s), (cx + 20 * s, cy - 4 * s), (cx + 13 * s, cy - 2 * s)])
    a.poly([(cx - 2 * s, cy - 4 * s), (cx + 6 * s, cy - 26 * s), (cx + 10 * s, cy - 2 * s)])
    a.poly([(cx - 2 * s, cy + 2 * s), (cx - 24 * s, cy - 10 * s), (cx - 16 * s, cy + 6 * s)])
    a.eyes.append((cx + 10 * s, cy - 7 * s))


def draw_bat(a, s, cx, cy):
    a.ell(cx, cy, 6 * s, 8 * s)
    a.poly([(cx - 4 * s, cy - 4 * s), (cx - 26 * s, cy - 14 * s), (cx - 22 * s, cy + 2 * s), (cx - 16 * s, cy - 1 * s), (cx - 14 * s, cy + 6 * s), (cx - 4 * s, cy + 4 * s)])
    a.poly([(cx + 4 * s, cy - 4 * s), (cx + 26 * s, cy - 14 * s), (cx + 22 * s, cy + 2 * s), (cx + 16 * s, cy - 1 * s), (cx + 14 * s, cy + 6 * s), (cx + 4 * s, cy + 4 * s)])
    a.poly([(cx - 4 * s, cy - 7 * s), (cx - 3 * s, cy - 13 * s), (cx, cy - 7 * s)])
    a.poly([(cx + 4 * s, cy - 7 * s), (cx + 3 * s, cy - 13 * s), (cx, cy - 7 * s)])
    a.eyes.append((cx - 2 * s, cy - 2 * s))
    a.eyes.append((cx + 2 * s, cy - 2 * s))


def draw_snake(a, s, cx, cy):
    pts = []
    for i in range(0, 41):
        t = i / 40
        x = cx - 26 * s + t * 52 * s
        y = cy + math.sin(t * math.pi * 3) * 9 * s
        pts.append((x, y))
    a.line(pts, max(3, int(7 * s)))
    hx, hy = pts[-1]
    a.ell(hx + 2, hy, 4.5 * s, 3.5 * s)
    a.eyes.append((hx + 3, hy - 1))


def draw_spider(a, s, cx, cy):
    a.ell(cx - 10 * s, cy, 8 * s, 7 * s)          # abdomen
    a.ell(cx + 6 * s, cy, 6 * s, 5.5 * s)         # cephalothorax
    for i, dy in enumerate([-8, -3, 3, 8]):
        a.line([(cx + 2 * s, cy + dy * s * 0.4), (cx + 14 * s, cy + dy * s * 1.8), (cx + 22 * s, cy + dy * s * 1.4)], max(1, int(2 * s)))
        a.line([(cx - 2 * s, cy + dy * s * 0.4), (cx - 14 * s, cy + dy * s * 1.8), (cx - 24 * s, cy + dy * s * 1.4)], max(1, int(2 * s)))
    a.eyes.append((cx + 9 * s, cy - 2 * s))
    a.eyes.append((cx + 10 * s, cy + 2 * s))


def draw_crab(a, s, cx, cy):
    a.ell(cx, cy, 14 * s, 7 * s)
    a.ell(cx - 16 * s, cy - 5 * s, 5 * s, 4 * s)
    a.ell(cx + 16 * s, cy - 5 * s, 5 * s, 4 * s)
    a.line([(cx - 12 * s, cy + 2 * s), (cx - 22 * s, cy + 10 * s)], max(1, int(2 * s)))
    a.line([(cx + 12 * s, cy + 2 * s), (cx + 22 * s, cy + 10 * s)], max(1, int(2 * s)))
    for dx in (-8, -3, 3, 8):
        a.line([(cx + dx * s, cy + 6 * s), (cx + (dx - 2) * s, cy + 13 * s)], max(1, int(2 * s)))
    a.eyes.append((cx - 3 * s, cy - 6 * s))
    a.eyes.append((cx + 3 * s, cy - 6 * s))


def draw_fish(a, s, cx, cy):
    a.ell(cx, cy, 18 * s, 8 * s)
    a.poly([(cx - 14 * s, cy - 2 * s), (cx - 26 * s, cy - 10 * s), (cx - 24 * s, cy + 4 * s)])
    a.poly([(cx - 2 * s, cy - 7 * s), (cx + 6 * s, cy - 18 * s), (cx + 10 * s, cy - 6 * s)])
    a.eyes.append((cx + 10 * s, cy - 2 * s))


def draw_octopus(a, s, cx, cy):
    a.ell(cx, cy - 6 * s, 13 * s, 12 * s)
    for i, dx in enumerate([-10, -5, 0, 5, 10]):
        a.line([(cx + dx * s, cy + 4 * s), (cx + (dx + (1 if i % 2 else -1) * 2) * s, cy + 14 * s), (cx + dx * s * 1.1, cy + 20 * s)], max(2, int(3 * s)))
    a.eyes.append((cx - 4 * s, cy - 6 * s))
    a.eyes.append((cx + 4 * s, cy - 6 * s))


def draw_insect(a, s, cx, cy):
    for i, dx in enumerate([-16, -6, 4, 14]):
        a.ell(cx + dx * s, cy, 6 * s, 5 * s)
    a.ell(cx + 22 * s, cy, 6 * s, 5.5 * s)
    a.line([(cx + 26 * s, cy - 2 * s), (cx + 30 * s, cy - 8 * s)], max(1, int(2 * s)))
    for dx in (-14, -4, 6, 16):
        a.line([(cx + dx * s, cy + 4 * s), (cx + (dx - 2) * s, cy + 11 * s)], max(1, int(2 * s)))
        a.line([(cx + dx * s, cy - 4 * s), (cx + (dx - 2) * s, cy - 11 * s)], max(1, int(2 * s)))
    a.eyes.append((cx + 24 * s, cy - 2 * s))


def draw_lizard(a, s, cx, cy):
    a.ell(cx, cy, 15 * s, 8 * s)
    a.ell(cx + 16 * s, cy - 3 * s, 6 * s, 5 * s)
    a.line([(cx - 13 * s, cy), (cx - 28 * s, cy + 4 * s)], max(2, int(4 * s)))
    for dx, dy in ((-8, 10), (8, 10), (-8, -10), (8, -10)):
        a.line([(cx + dx * s, cy + (dy * 0.5) * s), (cx + (dx + 3) * s, cy + dy * s)], max(2, int(3 * s)))
    a.eyes.append((cx + 18 * s, cy - 4 * s))


def draw_dino(a, s, cx, cy):
    a.ell(cx, cy, 14 * s, 10 * s)
    a.ell(cx + 16 * s, cy - 8 * s, 8 * s, 6 * s)
    a.line([(cx - 14 * s, cy - 2 * s), (cx - 30 * s, cy + 2 * s)], max(3, int(5 * s)))
    a.poly([(cx + 8 * s, cy - 10 * s), (cx + 4 * s, cy - 22 * s), (cx - 4 * s, cy - 10 * s)])
    for x in (cx - 8 * s, cx + 8 * s):
        a.rect(int(x - 2 * s), int(cy + 8 * s), int(x + 2 * s), int(cy + 18 * s))
    a.eyes.append((cx + 19 * s, cy - 9 * s))


def draw_swarm(a, s, cx, cy):
    pts = [(-14, -10), (6, -12), (-4, 0), (16, 2), (-16, 10), (4, 12), (12, -4)]
    for dx, dy in pts:
        a.ell(cx + dx * s, cy + dy * s, 4.5 * s, 3.5 * s)
    for dx, dy in ((2, -15), (-8, 6), (20, -8)):
        a.ell(cx + dx * s, cy + dy * s, 3 * s, 2.5 * s)
    a.eyes.append((cx - 12 * s, cy - 10 * s))


DRAW = {
    "quadruped": draw_quadruped, "bird": draw_bird, "bat": draw_bat, "snake": draw_snake,
    "spider": draw_spider, "crab": draw_crab, "fish": draw_fish, "octopus": draw_octopus,
    "insect": draw_insect, "lizard": draw_lizard, "dino": draw_dino, "swarm": draw_swarm,
}


def paint(mon_id, name, size, mtype, speed):
    fam = colour_for(name, mtype, "")
    base, light, shade = FAMILY[fam]
    kind = archetype(name, speed)
    s = SIZE_SCALE.get(size, 0.75) * 1.0
    if kind == "dino":
        s *= 0.95
    a = Art()
    # Creatures are drawn centred on the token, on a 64px grid.
    DRAW[kind](a, s * (1.0 if kind not in ("swarm",) else 1.0), 32, 33)

    # Grid pixels.
    img = Image.new("RGBA", (GRID, GRID), (0, 0, 0, 0))
    px = img.load()
    m = a.mask.load()
    d = a.detail.load()

    # Token disc behind the creature (drawn first, so the creature overlaps it).
    disc = Image.new("L", (GRID, GRID), 0)
    ImageDraw.Draw(disc).ellipse([1, 1, GRID - 2, GRID - 2], fill=255)
    dp = disc.load()
    ring = Image.new("L", (GRID, GRID), 0)
    ImageDraw.Draw(ring).ellipse([1, 1, GRID - 2, GRID - 2], outline=255, width=2)
    rp = ring.load()
    for y in range(GRID):
        for x in range(GRID):
            if rp[x, y]:
                px[x, y] = DISC_RING + (255,)
            elif dp[x, y]:
                px[x, y] = DISC_DARK + (255,)

    def inside(x, y):
        return 0 <= x < GRID and 0 <= y < GRID and m[x, y] > 127

    for y in range(GRID):
        for x in range(GRID):
            if not inside(x, y):
                continue
            # Outline where a neighbour is outside the silhouette; selective on the shadow side.
            edge_any = not (inside(x - 1, y) and inside(x + 1, y) and inside(x, y - 1) and inside(x, y + 1))
            if edge_any and (not inside(x, y - 1) or not inside(x - 1, y)):
                colour = light
            elif edge_any and (not inside(x, y + 1) or not inside(x + 1, y)):
                colour = OUTLINE
            else:
                colour = base
            if d[x, y] > 127:
                colour = shade
            px[x, y] = colour + (255,)
    for ex, ey in a.eyes:
        ix, iy = int(round(ex)), int(round(ey))
        if 0 <= ix < GRID and 0 <= iy < GRID:
            px[ix, iy] = EYE + (255,)

    out = img.resize((GRID * SCALE, GRID * SCALE), Image.NEAREST)
    return out, kind, fam


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--db", default="data/seed/monsters.json")
    ap.add_argument("--out", default="client/public/tokens/beasts")
    ap.add_argument("--public", default="/tokens/beasts")
    args = ap.parse_args()

    os.makedirs(args.out, exist_ok=True)
    monsters = json.load(open(args.db))
    count = 0
    summary = {}
    for mon in monsters:
        if not mon["type"].startswith("beast"):
            continue
        img, kind, fam = paint(mon["id"], mon["name"], mon["size"], mon["type"], mon.get("speed", ""))
        img.save(os.path.join(args.out, f"{mon['id']}.png"))
        mon["portrait"] = f"{args.public}/{mon['id']}.png"
        summary[kind] = summary.get(kind, 0) + 1
        count += 1
    with open(args.db, "w") as f:
        json.dump(monsters, f, indent=1, ensure_ascii=False)
        f.write("\n")
    print(f"wrote {count} beast tokens to {args.out}; silhouettes: {summary}")


if __name__ == "__main__":
    main()
