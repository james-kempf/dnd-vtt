#!/usr/bin/env bash
set -u

if [[ $# -eq 0 ]]; then
  echo "Usage: $0 \"Monster Name 1\" \"Monster Name 2\" ..."
  echo "   or: $0 \"Monster Name 1; Monster Name 2, Monster Name 3\""
  exit 1
fi

OUT_DIR="client/public/tokens/roll20"
mkdir -p "$OUT_DIR"

UA="Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36"

# Split any comma/semicolon-separated items inside arguments and trim whitespace
mapfile -t monsters < <(
  printf '%s\n' "$@" | python3 -c '
import re, sys
for line in sys.stdin:
    for part in re.split(r"[;,]", line):
        name = part.strip()
        if name:
            print(name)
'
)

for name in "${monsters[@]}"; do
  encoded=$(python3 -c 'import sys, urllib.parse; print(urllib.parse.quote(sys.argv[1]))' "$name")
  url="https://roll20.net/compendium/dnd5e/Monsters:${encoded}?expansion=33335"
  echo "Fetching: $name..."

  html=$(curl -fsSL -A "$UA" --max-time 15 "$url" || true)
  if [[ -z "$html" ]]; then
    echo "  [!] Failed to load page for $name"
    sleep 1.5
    continue
  fi

  img_url=$(printf '%s' "$html" | python3 -c '
import re, sys
from html.parser import HTMLParser

class Parser(HTMLParser):
    def __init__(self):
        super().__init__()
        self.og = None
        self.candidates = []
    def handle_starttag(self, tag, attrs):
        d = dict(attrs)
        if tag == "meta" and d.get("property") == "og:image" and d.get("content"):
            self.og = d["content"]
        elif tag == "img":
            src = d.get("src") or d.get("data-src") or ""
            cls = d.get("class") or ""
            if re.search(r"token|avatar|monster", cls, re.I) and src:
                self.candidates.append(src)
            elif "files.d20.io/images/" in src:
                self.candidates.append(src)

p = Parser()
p.feed(sys.stdin.read())
found = ([p.og] if p.og else []) + p.candidates
print(found[0] if found else "")
')

  if [[ -z "$img_url" ]]; then
    echo "  [!] Could not find an image URL for $name"
    sleep 1.5
    continue
  fi

  [[ "$img_url" == //* ]] && img_url="https:${img_url}"

  ext=$(python3 -c 'import os, sys, urllib.parse; e = os.path.splitext(urllib.parse.urlparse(sys.argv[1]).path)[1].lower(); print(e if e in {".png",".jpg",".jpeg",".webp"} else ".png")' "$img_url")
  safe_name=$(printf '%s' "$name" | tr ' -' '__')
  out_file="${OUT_DIR}/${safe_name}${ext}"

  if curl -fsSL -A "$UA" --max-time 15 "$img_url" -o "$out_file"; then
    echo "  [+] Saved -> $out_file"
  else
    echo "  [!] Failed to download image from $img_url"
  fi

  sleep 1.5
done

echo "Finished!"