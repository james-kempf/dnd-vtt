#!/usr/bin/env python3
"""Download the first available Too Many Tokens image for a D&D monster."""

import argparse
import re
import sys
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.parse import quote
from urllib.request import Request, urlopen


SITE = "https://toomanytokens.com"
IMAGE_REPOSITORY = (
    "https://raw.githubusercontent.com/IsThisMyRealName/"
    "too-many-tokens-dnd/main"
)
DEFAULT_OUTPUT_DIR = (
    Path(__file__).resolve().parent.parent
    / "client"
    / "public"
    / "tokens"
    / "toomanytokens"
)
USER_AGENT = "dnd-vtt token downloader"


def fetch(url: str) -> bytes:
    request = Request(url, headers={"User-Agent": USER_AGENT})
    try:
        with urlopen(request, timeout=20) as response:
            return response.read()
    except HTTPError:
        raise
    except URLError as error:
        raise RuntimeError(f"Could not fetch {url}: {error.reason}") from error


def find_monster(query: str, names: list[str]) -> str | None:
    matches = [name for name in names if query.casefold() in name.casefold()]
    exact_match = next(
        (name for name in matches if name.casefold() == query.casefold()), None
    )
    return exact_match or (matches[0] if matches else None)


def is_webp(data: bytes) -> bool:
    return len(data) >= 12 and data[:4] == b"RIFF" and data[8:12] == b"WEBP"


def safe_filename(name: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", name.casefold()).strip("-") + ".webp"


def download_first_image(monster: str, output_dir: Path) -> Path:
    manifest_url = f"{SITE}/dnd/{quote(monster, safe='')}.txt"
    manifest = fetch(manifest_url).decode("utf-8-sig")

    for image_name in manifest.splitlines():
        image_name = image_name.strip()
        if not image_name.lower().endswith(".webp"):
            continue

        image_url = (
            f"{IMAGE_REPOSITORY}/{quote(monster, safe='')}/"
            f"{quote(image_name, safe='')}"
        )
        try:
            image = fetch(image_url)
        except HTTPError as error:
            if error.code == 404:
                continue
            raise RuntimeError(
                f"Could not fetch {image_url}: HTTP {error.code}"
            ) from error

        if not is_webp(image):
            continue

        output_dir.mkdir(parents=True, exist_ok=True)
        destination = output_dir / safe_filename(monster)
        if destination.exists():
            raise FileExistsError(
                f"{destination} already exists; move or remove it before downloading again"
            )
        destination.write_bytes(image)
        return destination

    raise RuntimeError(f"No available WebP tokens found for {monster}")


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Search Too Many Tokens for a D&D monster and download its first available token."
    )
    parser.add_argument("monster", help="monster name or a part of its name")
    parser.add_argument(
        "--output-dir",
        type=Path,
        default=DEFAULT_OUTPUT_DIR,
        help=f"destination directory (default: {DEFAULT_OUTPUT_DIR})",
    )
    args = parser.parse_args()

    query = args.monster.strip()
    if not query:
        parser.error("monster name cannot be empty")

    try:
        names = fetch(f"{SITE}/names/dnd.txt").decode("utf-8-sig").splitlines()
        monster = find_monster(query, [name.strip() for name in names if name.strip()])
        if monster is None:
            raise RuntimeError(f"No monster matching {query!r} was found")

        destination = download_first_image(monster, args.output_dir)
    except (HTTPError, RuntimeError, OSError) as error:
        print(f"Error: {error}", file=sys.stderr)
        return 1

    print(f"Downloaded {monster} token to {destination}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
