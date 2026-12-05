"""Build the published name index and field provenance from reviewed evidence."""

from datetime import date
from urllib.parse import unquote, urlsplit
from unicodedata import normalize
import re


NAME_LOCALES = ("zhHans", "zhHant")
NAME_EVIDENCE = {"game", "official", "guide", "translation"}
WIKI = "animalrestaurant.fandom.com"
EDITORIAL_FIELDS = {"id", "kind", "source", "sourceReference", "reviewed", "nameStates", "edition", "evidence", "partial"}


def _is_url(value):
    return isinstance(value, str) and urlsplit(value).scheme == "https" and bool(urlsplit(value).netloc)


def _check_source(entry_id, value, private_game_reference=False):
    sources = value.get("sources") if isinstance(value, dict) else None
    if not isinstance(sources, list) or (not sources and not private_game_reference) or not all(_is_url(url) for url in sources):
        raise ValueError(f"{entry_id}: evidence requires HTTPS sources or a game screenshot reference")
    try:
        checked = value["checked"]
        if date.fromisoformat(checked).isoformat() != checked:
            raise ValueError
    except (KeyError, TypeError, ValueError):
        raise ValueError(f"{entry_id}: evidence requires a YYYY-MM-DD verification date") from None


def _name(entry_id, value):
    reference = value.get("reference") if isinstance(value, dict) else None
    screenshot = isinstance(reference, str) and bool(reference.strip()) and value.get("evidence") == "game"
    _check_source(entry_id, value, screenshot)
    status, method, spelling = value.get("status"), value.get("evidence"), value.get("value")
    if not isinstance(spelling, str) or not spelling.strip() or status not in ("original", "provisional") or method not in NAME_EVIDENCE:
        raise ValueError(f"{entry_id}: invalid name evidence")
    if status == "original" and method not in ("game", "official"):
        raise ValueError(f"{entry_id}: original names require game or official evidence")
    return {
        "value": spelling.strip(), "status": status, "evidence": method, "sources": value["sources"], "checked": value["checked"],
        **({"reference": reference.strip()} if screenshot else {}),
    }


def _field(entry_id, value):
    _check_source(entry_id, value)
    if value.get("status") not in {"corroborated", "reported", "pending"}:
        raise ValueError(f"{entry_id}: invalid field verification status")
    return {key: value[key] for key in ("status", "sources", "checked")}


def _title_key(value):
    return re.sub(r"[^a-z0-9]+", "", normalize("NFKD", value).lower())


def _wiki(entry):
    urls = [url for url in entry["source"] if urlsplit(url).hostname == WIKI]
    name_key = _title_key(entry.get("en", ""))
    for url in urls:
        path = urlsplit(url).path
        if not path.startswith("/wiki/"):
            continue
        title = unquote(path.removeprefix("/wiki/")).replace("_", " ")
        if name_key and _title_key(title) == name_key:
            return _wiki_identity(entry, {"status": "article", "title": title, "source": url})
    if urls:
        return _wiki_identity(entry, {"status": "index", "source": urls[0]})
    return _wiki_identity(entry, {"status": "unmatched"})


def _wiki_identity(entry, identity):
    page_id = entry.get("pageId")
    if page_id is None:
        return identity
    if type(page_id) is not int or page_id <= 0 or "source" not in identity:
        raise ValueError(f"{entry['id']}: invalid Wiki page ID")
    return {
        **identity, "status": "page-id", "pageId": page_id,
        "source": f"https://{WIKI}/wiki/Special:Redirect/page/{page_id}",
    }


def _paths(value, path):
    yield path
    if isinstance(value, dict):
        for key, field in value.items():
            yield from _paths(field, f"{path}.{key}")
    if isinstance(value, list):
        for index, field in enumerate(value):
            yield from _paths(field, f"{path}.{index}")


def _field_evidence(entry, manual, names):
    paths = dict.fromkeys(path for key, value in entry.items() for path in _paths(value, key))
    paths.update(dict.fromkeys(("conditions", "image", "zhHans", "zhHant")))
    for path in manual:
        if path not in paths:
            raise ValueError(f"{entry['id']}: unknown field evidence path {path}")

    row_source = {"status": "row-source", "sources": entry["source"], "checked": entry["reviewed"]}
    if entry.get("sourceReference"):
        row_source["reference"] = entry["sourceReference"]
    pending = {"status": "pending", "sources": [], "checked": entry["reviewed"]}
    editorial = {"status": "editorial", "sources": [], "checked": entry["reviewed"]}
    evidence = []
    fields = {}
    for path in paths:
        root = path.split(".", 1)[0]
        if root in names:
            name = names[root]
            state = {"original": "corroborated", "indexed": "reported", "provisional": "reported"}.get(name["status"], "pending")
            info = {"status": state, "sources": name["sources"], "checked": name.get("checked", entry["reviewed"])}
            if "reference" in name:
                info["reference"] = name["reference"]
        elif root == "zh":
            info = row_source
        elif root in EDITORIAL_FIELDS:
            info = editorial
        elif root not in entry or (root == "conditions" and entry.get("partial") and path == root):
            info = pending if root not in entry else {**row_source, "status": "pending"}
        else:
            info = row_source
        parent = path
        while parent:
            if parent in manual:
                info = manual[parent]
                break
            parent = parent.rpartition(".")[0]
        if info not in evidence:
            evidence.append(info)
        fields[path] = evidence.index(info)
    return fields, evidence


def compile_mappings(entries, name_evidence):
    """Project searchable names into the catalog and preserve their independent source receipts."""
    if not isinstance(name_evidence, dict):
        raise ValueError("name evidence must be keyed by stable catalog ID")
    known = {entry["id"] for entry in entries}
    if extra := name_evidence.keys() - known:
        raise ValueError(f"unknown name evidence IDs: {', '.join(sorted(extra))}")
    projected = []
    mappings = {}
    generated = {"nameStates", *NAME_LOCALES}
    for value in entries:
        entry = {key: field for key, field in value.items() if key not in generated}
        item_id = entry["id"]
        review = name_evidence.get(item_id, {})
        if not isinstance(review, dict) or review.keys() - {*NAME_LOCALES, "fields"}:
            raise ValueError(f"{item_id}: unexpected name evidence key")
        identity = _wiki(entry)
        english = entry.get("en")
        names = {"en": {"status": "unmatched", "sources": []}}
        if english:
            names["en"] = {
                "value": english, "status": "indexed",
                "sources": [identity["source"]] if "source" in identity else entry["source"],
                "checked": entry["reviewed"],
            }
            if entry.get("wikiAliases"):
                names["en"]["formerNames"] = entry["wikiAliases"]
        for locale in NAME_LOCALES:
            if locale in review:
                names[locale] = _name(item_id, review[locale])
            elif locale == "zhHans" and entry.get("zh"):
                names[locale] = {
                    "value": entry["zh"], "status": "provisional", "evidence": "legacy",
                    "sources": entry["source"], "checked": entry["reviewed"],
                }
            else:
                names[locale] = {"status": "unmatched", "sources": []}
            if name := names[locale].get("value"):
                entry[locale] = name
        entry["nameStates"] = {locale: names[locale]["status"] for locale in NAME_LOCALES}
        overrides = review.get("fields", {})
        if not isinstance(overrides, dict):
            raise ValueError(f"{item_id}: field evidence must be an object")
        fields, evidence = _field_evidence(entry, {key: _field(item_id, field) for key, field in overrides.items()}, names)
        projected.append(entry)
        mappings[item_id] = {"wiki": identity, "names": names, "fields": fields, "evidence": evidence}
    return projected, {"schema": 1, "entries": mappings}
