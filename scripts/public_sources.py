"""Collect fact and link candidates from public pages for manual review."""
import argparse
from collections import defaultdict
from datetime import date, datetime, timezone
from fnmatch import fnmatchcase
from html.parser import HTMLParser
import json
from pathlib import Path
import re
import string
from tempfile import NamedTemporaryFile
import time
from urllib.error import HTTPError
from urllib.parse import quote, urljoin, urlsplit
from urllib.request import HTTPRedirectHandler, Request, build_opener
from urllib.robotparser import RobotFileParser

if __package__:
    from .catalog import DATA, ROOT, USER_AGENT, USER_AGENT_TOKEN, Tables
else:
    from catalog import DATA, ROOT, USER_AGENT, USER_AGENT_TOKEN, Tables


MAX_ROBOTS_BYTES = 512 * 1024
MAX_PAGE_BYTES = 8 * 1024 * 1024
MAX_CANDIDATES = 300
REQUEST_TIMEOUT = 15
HTML_TYPES = {"text/html", "application/xhtml+xml"}
UNRESERVED = string.ascii_letters + string.digits + "-._~"
GUEST_COLUMNS = {
    "客人": "name", "客人名稱": "name", "特殊條件": "special", "需要設施": "facility",
    "所需設施": "facility", "設施": "facility", "需要食物": "food", "所需食物": "food", "食物": "food",
}
VERSION_DATE = re.compile(r"版本\s*[：:]?\s*[vV]?([0-9]+(?:\.[0-9]+)+)\s+(\d{4}-\d{2}-\d{2})\b")
POST_PATH = re.compile(r"/moment/([0-9]{1,24})/?")


def parse_kikinote(html):
    parser = Tables()
    parser.feed(html)
    parser.close()
    candidates = []
    for _, rows in parser.tables:
        columns = []
        for row in rows:
            cells = [cell["text"].strip(" /") for cell in row]
            headers = [GUEST_COLUMNS.get(re.sub(r"[\s/]", "", cell)) for cell in cells]
            if set(headers) == {"name", "special", "facility", "food"} and len(headers) == 4:
                columns = headers
                continue
            if not columns or len(cells) != len(columns):
                continue
            fields = dict(zip(columns, cells))
            name = fields.pop("name")
            if not name or len(name) > 80:
                continue
            requirements = {key: value for key, value in fields.items() if value.strip(" -－—–/")}
            candidates.append({"kind": "guest", "name": name, "requirements": requirements})
            if len(candidates) == MAX_CANDIDATES:
                return candidates
    return candidates


class PageText(HTMLParser):
    HIDDEN = {"script", "style", "template", "noscript"}

    def __init__(self):
        super().__init__()
        self.parts = []
        self.hidden_depth = 0

    def handle_starttag(self, tag, attrs):
        if tag in self.HIDDEN:
            self.hidden_depth += 1

    def handle_endtag(self, tag):
        if tag in self.HIDDEN and self.hidden_depth:
            self.hidden_depth -= 1

    def handle_data(self, data):
        if not self.hidden_depth:
            self.parts.append(data)


def parse_history(html):
    parser = PageText()
    parser.feed(html)
    parser.close()
    candidates = {}
    for match in VERSION_DATE.finditer(" ".join(parser.parts)):
        version, published = match.groups()
        try:
            date.fromisoformat(published)
        except ValueError:
            continue
        candidates[(version, published)] = {"kind": "version", "version": version, "date": published}
        if len(candidates) == MAX_CANDIDATES:
            break
    return list(candidates.values())


class TapTapLinks(HTMLParser):
    def __init__(self, source_url):
        super().__init__()
        self.source_url = source_url
        self.posts = {}

    def handle_starttag(self, tag, attrs):
        if tag != "a" or len(self.posts) == MAX_CANDIDATES:
            return
        href = dict(attrs).get("href")
        if not href:
            return
        try:
            target = urlsplit(urljoin(self.source_url, href.strip()))
        except ValueError:
            return
        match = POST_PATH.fullmatch(target.path)
        if target.scheme == "https" and target.netloc in {"www.taptap.cn", "taptap.cn"} and match:
            post = f"https://www.taptap.cn/moment/{match[1]}"
            self.posts[post] = {"kind": "post", "url": post}


def parse_taptap(html, source_url):
    parser = TapTapLinks(source_url)
    parser.feed(html)
    parser.close()
    return list(parser.posts.values())


def robot_path(value):
    def normalize_escape(match):
        character = chr(int(match[1], 16))
        return character if character in UNRESERVED else match[0].upper()

    value = re.sub(r"%([0-9a-fA-F]{2})", normalize_escape, value)
    return quote(value, safe="/:?@!$&'()*+,;=%[]")


def robots_allow(robots, url):
    # Python 3.12's RobotFileParser does prefix-only comparisons and ignores later matches.
    groups = defaultdict(list)
    agents = []
    has_rules = False
    for line in robots.splitlines():
        directive, _, value = line.partition("#")[0].partition(":")
        directive, value = directive.strip().lower(), value.strip()
        if directive == "user-agent" and value:
            if has_rules:
                agents = []
                has_rules = False
            agent = value.lower()
            agents.append(agent)
            groups.setdefault(agent, [])
        elif directive in {"allow", "disallow"} and agents:
            has_rules = True
            if value:
                for agent in agents:
                    groups[agent].append((robot_path(value), directive == "allow"))

    target = urlsplit(url)
    path = robot_path(target.path or "/")
    if target.query:
        path += "?" + robot_path(target.query)
    matches = []
    for rule, allowed in groups.get(USER_AGENT_TOKEN.lower(), groups.get("*", [])):
        pattern = rule.replace("[", "[[]").replace("?", "[?]")
        pattern = pattern.removesuffix("$") if rule.endswith("$") else pattern + "*"
        if fnmatchcase(path, pattern):
            matches.append((len(rule), allowed))
    return max(matches, default=(0, True))[1]


class NoRedirects(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


class PublicClient:
    def __init__(self, open_url=None, pause=time.sleep):
        self.open_url = open_url if open_url is not None else build_opener(NoRedirects()).open
        self.pause = pause
        self.policies = {}
        self.policy_errors = {}
        self.last_request = {}
        self.rate_limited = set()

    def _download(self, url, limit, content_types):
        request = Request(url, headers={"User-Agent": USER_AGENT})
        with self.open_url(request, timeout=REQUEST_TIMEOUT) as response:
            mime_type = response.headers.get_content_type()
            if mime_type not in content_types:
                raise ValueError(f"Unexpected content type {mime_type}")
            body = response.read(limit + 1)
            if len(body) > limit:
                raise ValueError(f"Response exceeds {limit} bytes")
            return body.decode(response.headers.get_content_charset() or "utf-8").lstrip("\ufeff")

    def _policy(self, origin):
        try:
            rules = self._download(origin + "/robots.txt", MAX_ROBOTS_BYTES, {"text/plain"})
            if rules.lstrip().startswith("<"):
                raise ValueError("Expected plain-text rules")
        except HTTPError as error:
            if error.code not in {404, 410}:
                raise
            rules = ""
        parser = RobotFileParser()
        parser.parse(rules.splitlines())
        delay = max(1, parser.crawl_delay(USER_AGENT_TOKEN) or 0)
        rate = parser.request_rate(USER_AGENT_TOKEN)
        if rate and rate.requests:
            delay = max(delay, rate.seconds / rate.requests)
        return rules, delay

    def get(self, url):
        target = urlsplit(url)
        origin = f"{target.scheme}://{target.netloc}"
        if origin in self.rate_limited:
            raise PermissionError("Site rate-limited this run")
        if origin not in self.policies and origin not in self.policy_errors:
            self.last_request[origin] = time.monotonic()
            try:
                self.policies[origin] = self._policy(origin)
            except (OSError, ValueError, LookupError) as error:
                self.policy_errors[origin] = f"Could not check robots.txt ({error})"
        if origin in self.policy_errors:
            raise PermissionError(self.policy_errors[origin])
        rules, delay = self.policies[origin]
        if not robots_allow(rules, url):
            raise PermissionError(f"robots.txt disallows {target.path}")
        wait = max(0, self.last_request[origin] + delay - time.monotonic())
        if wait > REQUEST_TIMEOUT:
            raise PermissionError(f"robots.txt requires a wait of {delay:g} seconds between requests")
        self.pause(wait)
        self.last_request[origin] = time.monotonic()
        try:
            return self._download(url, MAX_PAGE_BYTES, HTML_TYPES)
        except HTTPError as error:
            if error.code == 429 or (error.code == 503 and error.headers.get("Retry-After")):
                self.rate_limited.add(origin)
            raise


def collect(client=None):
    if client is None:
        client = PublicClient()
    registry = json.loads((DATA / "sources.json").read_text(encoding="utf-8"))
    report = {"checkedAt": datetime.now(timezone.utc).isoformat(timespec="seconds"), "reviewRequired": True,
              "sources": [], "candidates": [], "errors": []}
    for source_id, source in registry.items():
        if source_id == "fandom":
            continue
        url = source["url"]
        summary = {"id": source_id, **source, "status": "ok", "candidateCount": 0}
        report["sources"].append(summary)
        try:
            html = client.get(url)
            if source_id == "kikinote":
                candidates = parse_kikinote(html)
            elif source_id == "history":
                candidates = parse_history(html)
            else:
                candidates = parse_taptap(html, url)
            if not candidates:
                raise ValueError("Page contains no recognizable candidates")
            summary["candidateCount"] = len(candidates)
            report["candidates"].extend({**candidate, "sourceId": source_id, "sourceUrl": url} for candidate in candidates)
        except (OSError, ValueError, LookupError) as error:
            summary["status"] = "error"
            report["errors"].append({"sourceId": source_id, "sourceUrl": url, "error": str(error)})
    return report


def main(argv=None):
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--out", type=Path, default=ROOT / ".cache" / "public-sources.json")
    cli.add_argument("--status-only", action="store_true", help="omit candidate text from the output")
    args = cli.parse_args(argv)
    output = args.out
    report = collect()
    candidate_count = len(report["candidates"])
    if args.status_only:
        del report["candidates"]
    output.parent.mkdir(parents=True, exist_ok=True)
    with NamedTemporaryFile(mode="w", encoding="utf-8", dir=output.parent, delete=False) as temporary:
        target = Path(temporary.name)
        try:
            json.dump(report, temporary, ensure_ascii=False, indent=2)
            temporary.write("\n")
            temporary.close()
            target.replace(output)
        finally:
            temporary.close()
            target.unlink(missing_ok=True)
    print(f"{candidate_count} candidates, {len(report['errors'])} source errors. Report: {output}")
    return int(bool(report["errors"]))


if __name__ == "__main__":
    raise SystemExit(main())
