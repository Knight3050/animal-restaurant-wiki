"""Collect public wiki indexes, update the reviewed catalog and report data gaps."""
import argparse
from collections import Counter
from datetime import datetime, timedelta, timezone
from html.parser import HTMLParser
from itertools import chain
import json
from pathlib import Path
import re
import sys
import time
from unicodedata import normalize
from urllib.error import HTTPError, URLError
from urllib.parse import quote, urlencode, urlparse
from urllib.request import Request, urlopen
from urllib.robotparser import RobotFileParser

if __package__:
    from .name_mappings import compile_mappings
else:
    from name_mappings import compile_mappings

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "data"
BASE = "https://animalrestaurant.fandom.com"
USER_AGENT_TOKEN = "AnimalRestaurantCatalog"
USER_AGENT = f"{USER_AGENT_TOKEN}/1.0 (+https://github.com/Knight3050/animal-restaurant-wiki)"
KINDS = ("guest", "special", "booth", "performer", "memento", "costume", "poster", "letter", "recipe", "facility")
AREAS = {
    "Restaurant": "餐厅", "Kitchen": "厨房", "Garden": "花园", "Fish Pond": "鱼塘",
    "Buffet": "自助餐厅", "Takeout": "外卖区", "Courtyard": "前院", "Concert": "前院",
    "Terrace": "露台", "Vegetable Garden": "菜园", "Pet Rooms": "宠物小屋", "Wallpaper": "壁纸",
}
PAGES = ("Customers", "Concert", "Playbill Board", "Mementos", "Letters", "Recipes",
         *(f"Facilities/{area}" for area in AREAS), "Wallpaper", "Fish Pond", "Updates")
CATEGORIES = {"Letters": "letter", "Booth Owners": "booth", "Performers": "performer"}
MATERIALS = set("daisy sunflower rose bluebell sakura clover maple snowflake whiteRose seed copperCan ironCan goldCan".split())
ID = re.compile(r"[a-z][a-z0-9-]*:[a-z0-9][a-z0-9-]*\Z")
TIME = re.compile(r"(?:[01]\d|2[0-3]):[0-5]\d\Z")


def load(path, default=None):
    if not path.exists() and default is not None:
        return default
    return json.loads(path.read_text(encoding="utf-8-sig"))


def write(path, value, compact_entries=False, compact_mappings=False):
    path.parent.mkdir(parents=True, exist_ok=True)
    target = path.with_name(path.name + ".tmp")
    if compact_entries:
        result = "[\n" + ",\n".join("  " + json.dumps(item, ensure_ascii=False) for item in value) + "\n]"
    elif compact_mappings:
        rows = [f"    {json.dumps(item_id)}: {json.dumps(receipt, ensure_ascii=False, separators=(',', ':'))}"
                for item_id, receipt in value["entries"].items()]
        result = '{\n  "schema": 1,\n  "entries": {\n' + ",\n".join(rows) + "\n  }\n}"
    else:
        result = json.dumps(value, ensure_ascii=False, indent=2)
    target.write_text(result + "\n", encoding="utf-8")
    target.replace(path)


def slug(value):
    text = normalize("NFKD", value).encode("ascii", "ignore").decode().lower().replace("'", "")
    return re.sub(r"[^a-z0-9]+", "-", text).strip("-")


def wiki(title):
    return BASE + "/wiki/" + quote(title.replace(" ", "_"), safe="/")


class Tables(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.depth = 0
        self.tables = []
        self.section = ""
        self.heading = None
        self.row = None
        self.cell = None

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if tag in ("h2", "h3", "h4") and not self.depth:
            self.heading = []
        if tag == "table":
            self.depth += 1
            if self.depth == 1:
                self.tables.append((self.section, []))
        if self.depth != 1:
            return
        if tag == "tr":
            self.row = []
        if tag in ("th", "td") and self.row is not None:
            self.cell = {"tag": tag, "text": [], "links": [], "images": []}
        if self.cell is not None:
            if tag == "br":
                self.cell["text"].append(" / ")
            elif tag == "a" and attrs.get("href", "").startswith("/wiki/"):
                self.cell["links"].append(attrs["href"])
            elif tag == "img":
                uri = attrs.get("data-src") or attrs.get("src")
                if uri and uri.startswith("https://"):
                    self.cell["images"].append(uri)

    def handle_endtag(self, tag):
        if tag in ("h2", "h3", "h4") and self.heading is not None:
            self.section = " ".join("".join(self.heading).replace("[edit]", "").split())
            self.heading = None
        if self.depth == 1:
            if tag in ("th", "td") and self.cell is not None and self.row is not None:
                self.cell["text"] = " ".join("".join(self.cell["text"]).split())
                self.row.append(self.cell)
                self.cell = None
            if tag == "tr" and self.row is not None:
                self.tables[-1][1].append(self.row)
                self.row = None
        if tag == "table" and self.depth:
            self.depth -= 1

    def handle_data(self, data):
        if self.heading is not None:
            self.heading.append(data)
        if self.depth == 1 and self.cell is not None:
            self.cell["text"].append(data)


def section_kind(page, section, cells):
    if page.startswith("Facilities/") or page == "Wallpaper":
        return "facility"
    if page == "Recipes":
        return "recipe"
    if page == "Playbill Board" and "poster" in section:
        return "poster"
    if page == "Concert" and "performer" in section:
        return "performer"
    if page == "Mementos":
        if "poster" in section:
            return "poster"
        equips = cells.get("equips", {}).get("text", "")
        if equips and equips not in ("-", "—", "✘") and not equips.lower().startswith(("can be", "share reward")):
            return "costume"
        return "memento"
    if page == "Customers":
        if "booth" in section:
            return "booth"
        return "special" if "special" in section else "guest"
    return None


def candidate(kind, english, page, reviewed):
    return {
        "id": f"{kind}:{slug(english)}", "kind": kind, "en": english,
        "source": [wiki(page)], "reviewed": reviewed, "edition": "international",
        "evidence": "community", "partial": True,
    }


def parse_tables(html, page, reviewed):
    parser = Tables()
    parser.feed(html)
    found = []
    for section, rows in parser.tables:
        columns = []
        for row in rows:
            if row and all(cell["tag"] == "th" for cell in row):
                columns = [cell["text"].lower() for cell in row]
                continue
            if len(columns) != len(row):
                continue
            cells = dict(zip(columns, row))
            labels = ("name", "item", "poster", "performer")
            item = next((cells[key]["text"] for key in labels if key in cells and cells[key]["text"]), "")
            kind = section_kind(page, section.lower(), cells)
            if not kind or not item or not slug(item):
                continue
            entry = candidate(kind, item, page, reviewed)
            if kind == "facility":
                entry["area"] = AREAS.get(page.removeprefix("Facilities/"), "其他")
                if section:
                    entry["facilityType"] = section
            requirement = next((cells[key]["text"] for key in ("requirements", "requirement", "flower & letter requirement") if key in cells), "")
            if requirement and requirement not in ("-", "—"):
                entry["details"] = {"前置条件（来源）": requirement}
                entry["conditions"] = [{"type": "stars", "min": int(requirement.replace(",", ""))}] if re.fullmatch(r"[\d,]+", requirement) else [
                    {"type": "manual", "label": requirement}
                ]
            images = list(chain.from_iterable(cell["images"] for cell in row))
            if images:
                entry["candidateImage"] = images[0]
            related = list(dict.fromkeys(link for key in ("requirements", "requirement", "flower & letter requirement")
                                     for link in cells.get(key, {}).get("links", [])))
            if related:
                entry["candidateLinks"] = related
            price = next((cells[key]["text"] for key in ("price", "cost") if key in cells), "")
            match = re.fullmatch(r"(Cod|Plates?|Film|Bells?|Diamonds?)\s*([\d,]+|Free)", price, flags=re.I)
            if match:
                coin, raw = match.groups()
                currency = {"cod": "鱼干", "plate": "盘子", "film": "胶卷", "bell": "铃铛", "diamond": "钻石"}
                entry["price"] = {"amount": 0 if raw.lower() == "free" else int(raw.replace(",", "")), "currency": currency[coin.lower().removesuffix("s")]}
            found.append(entry)
    return found


class WikiClient:
    def __init__(self):
        self.robots = RobotFileParser()
        self.delay = 1.1
        self.next_request = 0.0
        try:
            self.robots.parse(self.get(BASE + "/robots.txt", robots=False).splitlines())
        except HTTPError as error:
            if error.code != 404:
                raise
            self.robots.parse(["User-agent: *", "Allow: /"])
        self.delay = max(self.delay, self.robots.crawl_delay(USER_AGENT_TOKEN) or 0)
        rate = self.robots.request_rate(USER_AGENT_TOKEN)
        if rate and rate.requests:
            self.delay = max(self.delay, rate.seconds / rate.requests)

    def get(self, url, robots=True):
        if robots and not self.robots.can_fetch(USER_AGENT_TOKEN, url):
            raise PermissionError(f"robots.txt disallows {urlparse(url).path}")
        time.sleep(max(0.0, self.next_request - time.monotonic()))
        self.next_request = time.monotonic() + self.delay
        with urlopen(Request(url, headers={"User-Agent": USER_AGENT}), timeout=15) as response:
            raw = response.read(16 * 1024 * 1024 + 1)
            if len(raw) > 16 * 1024 * 1024:
                raise ValueError("Wiki response exceeded 16 MB")
            return raw.decode(response.headers.get_content_charset() or "utf-8")

    def api(self, **params):
        reply = json.loads(self.get(BASE + "/api.php?" + urlencode({"format": "json", "formatversion": 2, "maxlag": 5, **params})))
        if reply.get("error"):
            raise ValueError(reply["error"].get("info", "MediaWiki API error"))
        return reply

    def category(self, category):
        continuation = {}
        for _ in range(20):
            result = self.api(action="query", list="categorymembers", cmtitle=f"Category:{category}",
                              cmtype="page", cmnamespace=0, cmlimit=200, **continuation)
            yield from result["query"]["categorymembers"]
            continuation = result.get("continue")
            if not continuation:
                return
        raise ValueError(f"Category continuation limit reached: {category}")


def fetch(output, limit):
    date = datetime.now(timezone(timedelta(hours=8))).date().isoformat()
    entries, errors, revisions = {}, [], {}
    try:
        client = WikiClient()
        for page in PAGES[:limit]:
            try:
                parsed = client.api(action="parse", page=page, prop="text|revid", redirects=1)["parse"]
                revisions[page] = parsed.get("revid")
                for entry in parse_tables(parsed["text"], page, date):
                    entries.setdefault(entry["id"], entry)
            except (HTTPError, URLError, TimeoutError, OSError, ValueError, KeyError) as error:
                errors.append({"source": wiki(page), "error": str(error)})
                if isinstance(error, (PermissionError, URLError, TimeoutError)) or getattr(error, "code", 0) in (401, 403, 429, 503):
                    break
        if not errors or revisions:
            for name, kind in CATEGORIES.items():
                try:
                    for page in client.category(name):
                        if page["title"] == name:
                            continue
                        item = candidate(kind, page["title"], page["title"], date)
                        item["pageId"] = page["pageid"]
                        current = entries.setdefault(item["id"], item)
                        if current["en"] != item["en"] or current.get("pageId", item["pageId"]) != item["pageId"]:
                            errors.append({"source": wiki(page["title"]), "error": f"Candidate ID collision: {item['id']}"})
                            continue
                        current["pageId"] = item["pageId"]
                        current["source"] = list(dict.fromkeys([*current["source"], *item["source"]]))
                except (HTTPError, URLError, TimeoutError, OSError, ValueError, KeyError) as error:
                    errors.append({"source": wiki(f"Category:{name}"), "error": str(error)})
                    if isinstance(error, (PermissionError, URLError, TimeoutError)) or getattr(error, "code", 0) in (401, 403, 429, 503):
                        break
    except (HTTPError, URLError, TimeoutError, OSError, ValueError) as error:
        errors.append({"source": BASE, "error": str(error)})
    write(output, {"checked": date, "revisions": revisions, "entries": list(entries.values()), "errors": errors})
    print(f"{len(entries)} candidates, {len(errors)} source errors. Report: {output}")
    return 1 if errors else 0


def merge_catalog(old, observed, corrections):
    base = {item["id"]: item for item in old}
    merged = dict(base)
    received = set()
    wiki_ids = {}
    for item in old:
        page_id = item.get("pageId")
        if page_id is not None:
            if page_id in wiki_ids:
                raise ValueError(f"duplicate stored Wiki page ID: {page_id}")
            wiki_ids[page_id] = item["id"]
    for item_id, correction in corrections.items():
        page_id = correction.get("pageId")
        if page_id is None:
            continue
        if (type(page_id) is not int or page_id <= 0 or wiki_ids.get(page_id, item_id) != item_id
                or base.get(item_id, {}).get("pageId") not in (None, page_id)):
            raise ValueError(f"conflicting Wiki identity correction for {item_id}")
        wiki_ids[page_id] = item_id
    redirects = {}
    for item in observed:
        page_id = item.get("pageId")
        target = wiki_ids.get(page_id, item["id"])
        if target != item["id"] and item["id"] in base:
            raise ValueError(f"Wiki identity conflicts with existing catalog ID: {item['id']}")
        if page_id is not None and base.get(target, {}).get("pageId") not in (None, page_id):
            raise ValueError(f"Wiki page ID changed for {target}")
        if item["id"] in redirects:
            raise ValueError(f"duplicate observed ID: {item['id']}")
        redirects[item["id"]] = target

    for entry in observed:
        item = {key: value for key, value in entry.items() if key not in ("candidateImage", "candidateLinks")}
        item_id = redirects[item["id"]]
        if item_id in received:
            raise ValueError(f"multiple observations resolve to catalog ID: {item_id}")
        received.add(item_id)
        item["id"] = item_id
        prior = base.get(item_id, {})
        if item.get("pageId") in wiki_ids and wiki_ids[item["pageId"]] == item_id and prior.get("en") and prior["en"] != item.get("en"):
            item["wikiAliases"] = list(dict.fromkeys([*prior.get("wikiAliases", []), prior["en"]]))
        for field in ("related", "unlocks"):
            if field in item:
                item[field] = [redirects.get(target, target) for target in item[field]]
        if "conditions" in item:
            item["conditions"] = [
                {**rule, "id": redirects.get(rule["id"], rule["id"])} if rule.get("type") == "entry" else rule
                for rule in item["conditions"]
            ]
        merged[item_id] = {**prior, **item}
    for item_id, correction in corrections.items():
        if "id" in correction and correction["id"] != item_id:
            raise ValueError(f"correction cannot change stable ID: {item_id}")
        current = merged.get(item_id, {
            "id": item_id, "reviewed": "2026-12-04", "edition": "international", "evidence": "community",
        })
        merged[item_id] = {**current, **correction}
    changes = {
        "added": sorted(merged.keys() - base.keys()),
        "changed": {},
        "unobserved": sorted(base.keys() - received - corrections.keys()),
    }
    for item_id in sorted(base.keys() & merged.keys()):
        before, after = base[item_id], merged[item_id]
        fields = sorted(key for key in before.keys() | after.keys() if before.get(key) != after.get(key) and key != "reviewed")
        if fields:
            changes["changed"][item_id] = fields
    return list(merged.values()), changes


def validate(entries):
    errors = []
    kinds = Counter()
    missing_fields = Counter()
    ids, mementos, page_ids, graph = set(), set(), set(), {}
    for entry in entries:
        item_id, kind = entry.get("id", ""), entry.get("kind")
        if not ID.fullmatch(item_id) or kind not in KINDS:
            errors.append(f"invalid ID/kind: {item_id}")
        names = [name for name in (entry.get("en"), entry.get("zh"), entry.get("zhHans"), entry.get("zhHant")) if name]
        if not names or not all(isinstance(name, str) for name in names):
            errors.append(f"missing name: {item_id}")
        sources = entry.get("source")
        reference = entry.get("sourceReference")
        has_reference = entry.get("evidence") == "in-game" and isinstance(reference, str) and bool(reference.strip())
        if (not isinstance(sources, list) or (not sources and not has_reference)
                or any(not isinstance(url, str) or urlparse(url).scheme != "https" or not urlparse(url).netloc for url in sources)):
            errors.append(f"invalid source: {item_id}")
        try:
            datetime.strptime(entry.get("reviewed", ""), "%Y-%m-%d")
        except (ValueError, TypeError):
            errors.append(f"invalid review date: {item_id}")
        if item_id in ids:
            errors.append(f"duplicate ID: {item_id}")
        ids.add(item_id)
        if "pageId" in entry:
            page_id = entry["pageId"]
            if type(page_id) is not int or page_id <= 0:
                errors.append(f"invalid Wiki page ID: {item_id}")
            elif page_id in page_ids:
                errors.append(f"duplicate Wiki page ID: {page_id}")
            else:
                page_ids.add(page_id)
        kinds[kind] += 1
        for key in ("zh", "en", "image", "version"):
            has_value = entry.get(key) or (key == "zh" and (entry.get("zhHans") or entry.get("zhHant")))
            if not has_value:
                missing_fields[key] += 1
        if "conditions" not in entry or entry.get("partial"):
            missing_fields["conditions"] += 1
        if kind in ("memento", "costume", "poster"):
            names = {normalize("NFKC", name).strip().casefold() for name in names}
            if mementos & names:
                errors.append(f"duplicate memento: {item_id}")
            mementos.update(names)
        dependencies = []
        for rule in entry.get("conditions", []):
            match rule:
                case {"type": "entry", "id": target}:
                    dependencies.append(target)
                case {"type": "stars" | "promotion" | "likes", "min": minimum} if type(minimum) is int and minimum >= 0:
                    pass
                case {"type": "time", "start": start, "end": end} if TIME.fullmatch(start) and TIME.fullmatch(end) and start != end:
                    pass
                case {"type": "season", "any": items} if items and set(items) <= set("春夏秋冬"):
                    pass
                case {"type": "fish", "any": items} if items and all(isinstance(x, str) and x for x in items):
                    pass
                case {"type": "flowers", "items": items} if items and all(ingredient(x) for x in items):
                    pass
                case {"type": "event", "id": label} | {"type": "manual", "label": label} if isinstance(label, str) and label:
                    pass
                case _:
                    errors.append(f"invalid condition: {item_id}: {rule}")
        graph[item_id] = dependencies
        for combination in entry.get("recipes", []):
            if len(combination) != 3 or any(x is not None and not ingredient(x) for x in combination):
                errors.append(f"invalid combination: {item_id}")
        if image := entry.get("image"):
            if urlparse(image.get("url", "")).scheme != "https" or not image.get("credit"):
                errors.append(f"invalid image attribution: {item_id}")
        if price := entry.get("price"):
            if type(price.get("amount")) is not int or price["amount"] < 0 or not price.get("currency"):
                errors.append(f"invalid price: {item_id}")
    for entry in entries:
        item_id = entry["id"]
        for target in chain(graph[item_id], entry.get("unlocks", []), entry.get("related", [])):
            if target not in ids:
                errors.append(f"unknown reference: {item_id} -> {target}")

    visiting, visited = set(), set()

    def walk(item_id):
        if item_id in visiting:
            errors.append(f"dependency cycle: {item_id}")
            return
        if item_id in visited:
            return
        visiting.add(item_id)
        for target in graph.get(item_id, []):
            walk(target)
        visiting.remove(item_id)
        visited.add(item_id)

    for item_id in graph:
        walk(item_id)
    return {"ok": not errors, "total": len(entries), "byKind": dict(kinds), "missing": dict(missing_fields),
            "errors": errors}


def ingredient(value):
    if not isinstance(value, dict) or value.get("material") not in MATERIALS:
        return False
    level = value.get("level")
    return level is None or type(level) is int and 1 <= level <= 4


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest="command", required=True)
    stage = sub.add_parser("fetch", help="Collect public data into a review-only report")
    stage.add_argument("--out", type=Path, default=ROOT / ".cache" / "wiki-candidates.json")
    stage.add_argument("--limit", type=int, default=len(PAGES))
    update = sub.add_parser("update", help="Merge reviewed observations and manual corrections")
    update.add_argument("--observed", type=Path, default=DATA / "observed.json")
    update.add_argument("--catalog", type=Path, default=DATA / "catalog.json")
    update.add_argument("--name-evidence", type=Path, default=DATA / "name-evidence.json")
    update.add_argument("--mappings", type=Path, help="Published name index, defaults to name-mappings.json beside catalog")
    update.add_argument("--report", type=Path, default=ROOT / ".cache" / "data-update.json")
    verify = sub.add_parser("validate", help="Check catalog integrity and print a coverage report")
    verify.add_argument("--catalog", type=Path, default=DATA / "catalog.json")
    args = parser.parse_args()
    if args.command == "fetch":
        return fetch(args.out, max(1, args.limit))
    if args.command == "update":
        old = load(args.catalog, [])
        mapping_path = args.mappings or args.catalog.with_name("name-mappings.json")
        previous_mappings = load(mapping_path, {}).get("entries", {})
        observations = load(args.observed)
        if not isinstance(observations, list):
            parser.error("update requires a reviewed JSON array, not a raw fetch report")
        merged, changes = merge_catalog(old, observations, load(DATA / "corrections.json"))
        merged, mappings = compile_mappings(merged, load(args.name_evidence, {}))
        previous_entries = {entry["id"]: entry for entry in old}
        for entry in merged:
            item_id = entry["id"]
            if item_id not in previous_entries:
                continue
            before = previous_entries[item_id]
            fields = set(changes["changed"].get(item_id, []))
            for key in ("zhHans", "zhHant", "nameStates"):
                if before.get(key) != entry.get(key):
                    fields.add(key)
                else:
                    fields.discard(key)
            if fields:
                changes["changed"][item_id] = sorted(fields)
            else:
                changes["changed"].pop(item_id, None)
        changes["mappingChanges"] = sorted(
            item_id for item_id, mapping in mappings["entries"].items() if previous_mappings.get(item_id) != mapping
        )
        report = validate(merged)
        report["nameStates"] = {
            locale: dict(Counter(row["nameStates"][locale] for row in merged)) for locale in ("zhHans", "zhHant")
        }
        report["wikiIdentities"] = dict(Counter(row["wiki"]["status"] for row in mappings["entries"].values()))
        write(args.report, {"validation": report, "changes": changes})
        if report["ok"]:
            write(mapping_path, mappings, compact_mappings=True)
            write(args.catalog, merged, compact_entries=True)
    else:
        report = validate(load(args.catalog))
    print(json.dumps(report, ensure_ascii=True, indent=2))
    return 0 if report["ok"] else 1


if __name__ == "__main__":
    sys.exit(main())
