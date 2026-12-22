import argparse
import json
import os
import re
import time
import random
from pathlib import Path
from urllib.parse import urljoin, urlsplit
import requests
from bs4 import BeautifulSoup

BASE_DOMAIN = "https://www.dndbeyond.com"
OUT_ROOT = Path("dndbeyond_pages")

CATEGORIES: dict[str, str] = {
    "spells": f"{BASE_DOMAIN}/spells",
    "items": f"{BASE_DOMAIN}/equipment",
    "magic-items": f"{BASE_DOMAIN}/magic-items",
    "monsters": f"{BASE_DOMAIN}/monsters",
    "feats": f"{BASE_DOMAIN}/feats",
    "classes": f"{BASE_DOMAIN}/classes",
    "backgrounds": f"{BASE_DOMAIN}/backgrounds",
    "species": f"{BASE_DOMAIN}/species",
}

# Accept common singular/typo aliases from CLI or callers
CATEGORY_ALIASES: dict[str, str] = {
    "spell": "spells",
    "item": "items",
    "equipment": "items",
    "magic-item": "magic-items",
    "magic_items": "magic-items",
    "monster": "monsters",
    "mosters": "monsters",
    "feat": "feats",
    "class": "classes",
    "background": "backgrounds",
    "race": "species",
    "races": "species",
}


def resolve_category(raw: str) -> str:
    key = raw.strip().lower()
    canonical = CATEGORY_ALIASES.get(key, key)
    if canonical not in CATEGORIES:
        valid = ", ".join(sorted(CATEGORIES))
        raise ValueError(f"Unknown category '{raw}'. Valid categories: {valid}")
    return canonical


def build_headers(cookie: str, base_url: str, page: int) -> dict[str, str]:
    referer = base_url if page == 1 else f"{base_url}?page={page - 1}"
    headers = {
        "User-Agent": "Mozilla/5.0 (X11; Linux x86_64; rv:160.0) Gecko/20100101 Firefox/160.0",
        "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "Accept-Language": "en-US,en;q=0.9",
        "Accept-Encoding": "gzip, deflate, br",
        "Connection": "keep-alive",
        "Referer": referer,
        "Upgrade-Insecure-Requests": "1",
        "Sec-Fetch-Dest": "document",
        "Sec-Fetch-Mode": "navigate",
        "Sec-Fetch-Site": "same-origin",
        "Sec-Fetch-User": "?1",
        "Priority": "u=0, i",
        "Pragma": "no-cache",
        "Cache-Control": "no-cache",
    }
    if cookie:
        headers["Cookie"] = cookie
    return headers


def extract_page_items(html: str, category: str) -> list[dict[str, object]]:
    """Extract names, links, and structured fields from listing cards."""
    soup = BeautifulSoup(html, "html.parser")
    path_prefix = "/equipment" if category == "items" else f"/{category}"
    cards = soup.select(
        ".listing-body .info, .listing-body .list-row, .listing-body li.listing-card"
    )
    items: list[dict[str, object]] = []
    seen_urls: set[str] = set()

    for card in cards:
        link = next(
            (
                anchor
                for anchor in card.select("a[href]")
                if anchor["href"].startswith(path_prefix + "/")
            ),
            None,
        )
        if link is None:
            continue

        item_url = urljoin(BASE_DOMAIN, link["href"])
        if item_url in seen_urls:
            continue
        seen_urls.add(item_url)

        fields: dict[str, str] = {}
        for column in card.select(".list-row-col"):
            field_class = next(
                (
                    name.removeprefix("list-row-col-")
                    for name in column.get("class", [])
                    if name.startswith("list-row-col-")
                ),
                None,
            )
            value = column.get_text(" ", strip=True)
            if (
                field_class
                and field_class not in {"name", "icon", "indicator"}
                and value
            ):
                fields[field_class] = value

        secondary = card.select_one(".list-row-name-secondary-text")
        if secondary:
            secondary_value = secondary.get_text(" ", strip=True)
            if secondary_value:
                field_name = "category" if category == "items" else "source"
                fields[field_name] = secondary_value

        for row in card.select(".row"):
            row_classes = [
                name
                for name in row.get("class", [])
                if name != "row"
                and not name.endswith("-name")
                and "indicator" not in name
                and not name.endswith("-icon")
            ]
            value = row.get_text(" ", strip=True)
            if row_classes and value:
                fields[row_classes[0].removeprefix("row-")] = value

        for selector, field_name in (
            (".source", "source"),
            (".rarity", "rarity"),
            (".requires-attunement", "requires_attunement"),
        ):
            element = card.select_one(selector)
            if element:
                value = element.get_text(" ", strip=True)
                if value:
                    fields[field_name] = value

        items.append(
            {
                "name": link.get_text(" ", strip=True),
                "url": item_url,
                "fields": fields,
            }
        )

    return items


def fetch_item_page(
    session: requests.Session, url: str, headers: dict[str, str]
) -> requests.Response:
    current_url = url
    current_headers = headers
    current_session = session

    for _ in range(6):
        response = current_session.get(
            current_url,
            headers=current_headers,
            timeout=30,
            allow_redirects=False,
        )
        if not response.is_redirect and not response.is_permanent_redirect:
            return response

        location = response.headers.get("Location")
        if not location:
            raise RuntimeError(f"Redirect from {current_url} has no Location header.")

        redirected_url = urljoin(current_url, location)
        redirected_host = urlsplit(redirected_url).hostname
        if not redirected_host or not (
            redirected_host == "dndbeyond.com"
            or redirected_host.endswith(".dndbeyond.com")
        ):
            raise RuntimeError(f"Refusing item redirect to external URL: {redirected_url}")

        if redirected_host != urlsplit(current_url).hostname:
            current_session = requests.Session()
            current_headers = {
                name: value
                for name, value in current_headers.items()
                if name.lower() != "cookie"
            }
        current_url = redirected_url

    raise RuntimeError(f"Too many redirects while fetching item URL: {url}")


def extract_item_detail(html: str, page_url: str) -> dict[str, object]:
    """Extract factual metadata from an individual detail page."""
    soup = BeautifulSoup(html, "html.parser")
    title = soup.select_one("h1")
    if title is None:
        title = soup.select_one("title")
    title_text = title.get_text(" ", strip=True) if title else ""
    if not title_text:
        open_graph_title = soup.select_one('meta[property="og:title"]')
        title_text = open_graph_title.get("content", "").strip() if open_graph_title else ""

    canonical = soup.select_one('link[rel="canonical"]')
    if not title_text:
        raise ValueError("Item detail page is missing its title.")

    details: dict[str, object] = {
        "title": title_text,
        "url": canonical.get("href") if canonical and canonical.get("href") else page_url,
    }

    tags = [
        tag.get_text(" ", strip=True)
        for tag in soup.select(".details-container-content-footer .tags .tag")
        if tag.get_text(" ", strip=True)
    ]
    if tags:
        details["tags"] = tags

    source = soup.select_one(".details-container-content-footer .source-description")
    if source:
        source_text = source.get_text(" ", strip=True)
        if source_text:
            details["source"] = source_text

    return details


def save_page_data(path: Path, data: dict[str, object]) -> None:
    path.write_text(
        json.dumps(data, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )


def extract_item_keys(html: str, category: str) -> list[str]:
    """Extract listing identifiers to detect empty or duplicate fallback pages."""
    items = extract_page_items(html, category)
    if items:
        return [str(item["url"]) for item in items]

    soup = BeautifulSoup(html, "html.parser")
    items = soup.select(".listing-body .info .name a, .ddb-campaigns-list, [data-slug]")
    if items:
        return [el.get("href") or el.get("data-slug") or el.get_text(strip=True) for el in items]

    path_prefix = "/equipment" if category == "items" else f"/{category}"
    links = sorted(set(re.findall(rf'href="({re.escape(path_prefix)}/[^"?#]+)"', html)))
    if links:
        return links

    # Fallback for single-page sections (like classes/backgrounds/species) with content cards
    body_text = soup.get_text(" ", strip=True)
    return [body_text[:500]] if len(body_text) > 200 else []


def has_next_page_link(html: str, current_page: int) -> bool:
    soup = BeautifulSoup(html, "html.parser")
    next_link = soup.select_one("a.b-pagination-item-next, li.pagination-next a, a[rel='next']")
    if next_link and "disabled" not in " ".join(next_link.get("class", [])).lower():
        return True
    for a in soup.select("a[href*='page=']"):
        m = re.search(r"[?&]page=(\d+)", a.get("href", ""))
        if m and int(m.group(1)) > current_page:
            return True
    return False


def is_waf_challenge(html: str) -> bool:
    markers = ("AwsWafIntegration", "challenge-platform", "Access to this page has been denied")
    return any(m in html for m in markers) and len(html) < 50_000


def fetch_category(
    category: str,
    start_page: int = 1,
    max_pages: int = 200,
    cookie: str | None = None,
) -> None:
    canonical = resolve_category(category)
    base_url = CATEGORIES[canonical]

    cookie_val = (cookie or os.environ.get("DDB_COOKIE", "")).strip()

    out_dir = OUT_ROOT / canonical
    out_dir.mkdir(parents=True, exist_ok=True)

    session = requests.Session()
    seen_signatures: set[tuple[str, ...]] = set()
    page = start_page

    print(f"=== Fetching '{canonical}' ({base_url}) -> {out_dir} ===")

    while page <= max_pages:
        url = base_url if page == 1 else f"{base_url}?page={page}"
        headers = build_headers(cookie_val, base_url, page)

        resp = session.get(url, headers=headers, timeout=30)
        print(f"[{canonical}] Page {page}: HTTP {resp.status_code} ({len(resp.content)} bytes)")

        if resp.status_code in (401, 403, 429):
            print(f"[{canonical}] Stopping due to status {resp.status_code} (cookie/WAF token expired or rate-limited).")
            break

        resp.raise_for_status()
        html = resp.text

        if is_waf_challenge(html):
            print(f"[{canonical}] Detected WAF challenge page; stopping.")
            break

        out_file = out_dir / f"page_{page:03d}.html"
        out_file.write_text(html, encoding="utf-8")

        items = extract_page_items(html, canonical)
        keys = [str(item["url"]) for item in items] or extract_item_keys(html, canonical)
        sig = tuple(keys)

        if not keys:
            print(f"[{canonical}] No items found on page {page}; stopping.")
            break

        json_file = out_dir / f"page_{page:03d}.json"
        page_data: dict[str, object] = {
            "category": canonical,
            "page": page,
            "source_url": url,
            "item_count": len(items),
            "items": items,
        }
        save_page_data(json_file, page_data)

        # Fetch the individual URLs only after the listing data is safely written.
        page_data = json.loads(json_file.read_text(encoding="utf-8"))
        page_items = page_data["items"]

        for index, item in enumerate(page_items):
            detail_url = str(item["url"])
            detail_headers = build_headers(cookie_val, url, page)
            detail_headers["Referer"] = url
            try:
                detail_response = fetch_item_page(
                    session, detail_url, detail_headers
                )
            except RuntimeError as error:
                item["detail_fetch_error"] = str(error)
                save_page_data(json_file, page_data)
                print(f"[{canonical}] Could not fetch detail for {detail_url}: {error}")
                continue

            print(
                f"[{canonical}] Item {index + 1}/{len(page_items)}: "
                f"HTTP {detail_response.status_code} {detail_url}"
            )

            if detail_response.status_code in (401, 403, 429):
                detail_error = f"HTTP {detail_response.status_code}"
                for pending_item in page_items[index:]:
                    pending_item["detail_fetch_error"] = (
                        f"Not fetched ({detail_error} at {detail_url})"
                    )
                save_page_data(json_file, page_data)
                print(
                    f"[{canonical}] Stopping item detail fetches due to status "
                    f"{detail_response.status_code}."
                )
                break

            try:
                detail_response.raise_for_status()
            except requests.HTTPError as error:
                item["detail_fetch_error"] = str(error)
                save_page_data(json_file, page_data)
                print(f"[{canonical}] Could not fetch detail for {detail_url}: {error}")
                continue

            if is_waf_challenge(detail_response.text):
                for pending_item in page_items[index:]:
                    pending_item["detail_fetch_error"] = (
                        f"Not fetched (WAF challenge at {detail_url})"
                    )
                save_page_data(json_file, page_data)
                raise RuntimeError(f"WAF challenge returned for item URL: {detail_url}")
            try:
                item["detail"] = extract_item_detail(
                    detail_response.text, detail_response.url
                )
            except ValueError as error:
                item["detail_fetch_error"] = (
                    f"HTTP {detail_response.status_code} from {detail_response.url}: {error}"
                )
                print(
                    f"[{canonical}] Could not parse detail for {detail_url}: {error}"
                )
            save_page_data(json_file, page_data)

            if index < len(page_items) - 1:
                time.sleep(random.uniform(0.8, 1.6))

        print(f"[{canonical}] Saved {len(page_items)} item records to {json_file}")

        if sig in seen_signatures:
            print(f"[{canonical}] Duplicate page signature at page {page}; stopping.")
            break
        seen_signatures.add(sig)

        if not has_next_page_link(html, page):
            print(f"[{canonical}] No next page link after page {page}; done.")
            break

        page += 1
        time.sleep(random.uniform(1.5, 3.5))


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Fetch D&D Beyond listing pages by category.")
    parser.add_argument(
        "-c",
        "--category",
        nargs="+",
        default=["magic-items"],
        help="Category or categories to fetch (e.g. spells, items, magic-items, monsters, feats, classes, backgrounds, species, or 'all').",
    )
    parser.add_argument("--start-page", type=int, default=1)
    parser.add_argument("--max-pages", type=int, default=200)
    return parser.parse_args()


def main() -> None:
    args = parse_args()
    targets = (
        list(CATEGORIES.keys())
        if [c.lower() for c in args.category] == ["all"]
        else [resolve_category(c) for c in args.category]
    )

    for cat in targets:
        fetch_category(cat, start_page=args.start_page, max_pages=args.max_pages)


if __name__ == "__main__":
    main()