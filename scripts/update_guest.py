"""Apply one maintainer-confirmed name to a recorded regular guest slot."""

from datetime import datetime, timedelta, timezone
from hashlib import sha256
import json
import os
from unicodedata import normalize

from .catalog import DATA, ID, load, write


REFERENCE = "微信小程序「顾客」图鉴，经网站维护者核对"
FIELDS = {"page", "row", "column", "expectedId", "expectedName", "name"}


def parse_change(raw):
    try:
        change = json.loads(raw) if len(raw) <= 512 else None
    except json.JSONDecodeError:
        raise ValueError("补录数据格式有误，请在图鉴重新复制。") from None
    if not isinstance(change, dict) or change.keys() != FIELDS:
        raise ValueError("补录数据格式有误，请在图鉴重新复制。")
    if any(type(change[field]) is not int or change[field] < 1 for field in ("page", "row", "column")):
        raise ValueError("格位无效，请在图鉴重新选择。")
    expected_id, expected_name = change["expectedId"], change["expectedName"]
    if (expected_id is not None and (not isinstance(expected_id, str) or not ID.fullmatch(expected_id))
            or expected_name is not None and (not isinstance(expected_name, str) or expected_id is None)):
        raise ValueError("格位引用无效，请在图鉴重新选择。")
    raw_name = change["name"]
    name = normalize("NFC", raw_name).strip() if isinstance(raw_name, str) else ""
    if not 1 <= len(name) <= 32 or not name.isprintable() or not any(char.isalnum() for char in name):
        raise ValueError("请输入 1 到 32 个字符的游戏名字。")
    return {**change, "name": name}


def name_key(name):
    return " ".join(normalize("NFKC", name).casefold().split())


def apply_guest_change(order, entries, evidence, corrections, change, checked):
    pages = order["regularGuestPages"]
    page, row, column = (change[field] - 1 for field in ("page", "row", "column"))
    try:
        cells = pages[page][row]
        current_id = cells[column]
    except IndexError:
        raise ValueError("格位不存在，请刷新图鉴并重新选择。") from None

    guests = {item["id"]: item for item in entries if item["kind"] == "guest"}
    current = guests.get(current_id)
    if current_id and current is None:
        raise ValueError("格位对应的顾客尚未入库，请刷新图鉴。")
    current_name = current.get("zhHans") if current else None
    name, expected_id = change["name"], change["expectedId"]
    if (current and current_name == name and current.get("nameStates", {}).get("zhHans") == "original"
            and expected_id in (current_id, None)):
        return False
    if current_id != expected_id or current_name != change["expectedName"]:
        raise ValueError("格位已经更新，请刷新图鉴后再补录。")

    key = name_key(name)
    matches = [item for item in guests.values() if any(name_key(label) == key for label in (
        item.get("zh"), item.get("zhHans"), item.get("zhHant"), *item.get("aliases", []),
    ) if label)]
    if len(matches) > 1 or (current and matches and matches[0]["id"] != current_id):
        raise ValueError("已有其他顾客使用这个名字，请核对身份。")
    target = current or (matches[0] if matches else None)
    target_id = target["id"] if target else "guest:cn-" + sha256(key.encode("utf-8")).hexdigest()[:16]
    if target_id != current_id and any(target_id in line for group in pages for line in group):
        raise ValueError("该顾客已经对应到其他格位，请核对顺序。")
    if target is None and target_id in guests:
        raise ValueError("该名称已有历史条目，请核对身份。")

    if target is None:
        corrections[target_id] = {
            "kind": "guest", "en": "", "source": [], "sourceReference": REFERENCE,
            "reviewed": checked, "edition": "cn", "evidence": "in-game", "partial": True,
        }
    elif (previous_name := target.get("zhHans")) and previous_name != name:
        corrections.setdefault(target_id, {})["aliases"] = list(dict.fromkeys([*target.get("aliases", []), previous_name]))

    evidence.setdefault(target_id, {})["zhHans"] = {
        "value": name, "status": "original", "evidence": "game", "checked": checked,
        "sources": [], "reference": REFERENCE,
    }
    cells[column] = target_id
    return True


def write_order(path, order):
    metadata = {key: value for key, value in order.items() if key != "regularGuestPages"}
    header = json.dumps(metadata, ensure_ascii=False, indent=2)
    pages = []
    for page in order["regularGuestPages"]:
        rows = ",\n".join("      " + json.dumps(row, ensure_ascii=False) for row in page)
        pages.append(f"    [\n{rows}\n    ]")
    formatted = header[:-2] + ',\n  "regularGuestPages": [\n' + ",\n".join(pages) + "\n  ]\n}\n"
    target = path.with_name(path.name + ".tmp")
    target.write_text(formatted, encoding="utf-8")
    target.replace(path)


def main():
    order_path = DATA / "catalog-order.json"
    corrections_path = DATA / "corrections.json"
    evidence_path = DATA / "name-evidence.json"
    try:
        change = parse_change(os.environ.get("GUEST_CHANGE", ""))
        order, corrections, evidence = (load(path) for path in (order_path, corrections_path, evidence_path))
        checked = datetime.now(timezone(timedelta(hours=8))).date().isoformat()
        changed = apply_guest_change(order, load(DATA / "catalog.json"), evidence, corrections, change, checked)
    except ValueError as error:
        raise SystemExit(str(error)) from None
    if not changed:
        print("这个格位已经是已核对的名称。")
        return
    write_order(order_path, order)
    write(corrections_path, corrections)
    write(evidence_path, evidence)
    print("顾客格位已更新。")


if __name__ == "__main__":
    main()
