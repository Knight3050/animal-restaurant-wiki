import unittest

from scripts.catalog import parse_tables, merge_catalog, validate
from scripts.name_mappings import compile_mappings


def entry(id, **extra):
    return dict(id=id, en=id, kind=id.split(":")[0], source=["https://example.org/wiki"], reviewed="2026-12-04", **extra)


class CatalogTests(unittest.TestCase):
    def test_in_game_screenshot_can_source_a_guest_without_a_public_url(self):
        guest = {**entry("guest:cn-test", zh="截图顾客", evidence="in-game"),
                 "source": [], "sourceReference": "微信小程序「顾客」图鉴截图"}
        self.assertTrue(validate([guest])["ok"])
        self.assertFalse(validate([{**guest, "sourceReference": ""}])["ok"])
        self.assertFalse(validate([{**guest, "evidence": "community"}])["ok"])

    def test_wiki_page_rename_retains_the_user_id_and_rewrites_incoming_links(self):
        old = [entry("guest:old", pageId=51)]
        incoming = [entry("guest:new", pageId=51), entry("recipe:x", conditions=[{"type": "entry", "id": "guest:new"}])]
        merged, changes = merge_catalog(old, incoming, {"guest:old": {"zh": "本地校订", "aliases": ["中文别名"]}})
        self.assertEqual([row["id"] for row in merged], ["guest:old", "recipe:x"])
        self.assertEqual(merged[0]["en"], "guest:new")
        self.assertEqual(merged[0]["aliases"], ["中文别名"])
        self.assertEqual(merged[0]["wikiAliases"], ["guest:old"])
        self.assertEqual(merged[0]["zh"], "本地校订")
        self.assertEqual(merged[1]["conditions"][0]["id"], "guest:old")
        self.assertEqual(changes["added"], ["recipe:x"])

    def test_manual_new_item_merges_into_its_existing_id_when_a_wiki_page_is_found(self):
        local = entry("facility:local-new", zh="人工补录")
        incoming = entry("facility:wiki-name", pageId=52)
        merged, _ = merge_catalog([local], [incoming], {"facility:local-new": {"pageId": 52, "zh": "已校对"}})
        self.assertEqual([(row["id"], row["zh"], row["pageId"]) for row in merged], [("facility:local-new", "已校对", 52)])

    def test_public_evidence_keeps_scripts_and_nested_fields_distinct(self):
        old = entry("guest:a", zh="旧中文名", price={"amount": 20, "currency": "鱼干"}, partial=True)
        evidence = {
            "guest:a": {
                "zhHant": {"value": "遊戲原名", "status": "original", "evidence": "game",
                           "sources": ["https://example.org/game-image"], "checked": "2026-12-04"},
                "fields": {"price.amount": {"status": "corroborated", "sources": ["https://example.org/price"], "checked": "2026-12-04"}},
            },
        }
        projected, database = compile_mappings([old], evidence)
        self.assertEqual(projected[0]["zh"], "旧中文名")
        self.assertEqual(projected[0]["zhHant"], "遊戲原名")
        self.assertEqual(projected[0]["nameStates"], {"zhHans": "provisional", "zhHant": "original"})
        review = database["entries"]["guest:a"]
        self.assertEqual(review["names"]["zhHant"]["sources"], ["https://example.org/game-image"])
        self.assertEqual(review["evidence"][review["fields"]["price.amount"]]["status"], "corroborated")
        self.assertEqual(review["evidence"][review["fields"]["price.currency"]]["status"], "row-source")
        self.assertEqual(review["evidence"][review["fields"]["conditions"]]["status"], "pending")

    def test_a_guide_alone_cannot_mark_an_original_name(self):
        with self.assertRaisesRegex(ValueError, "original"):
            compile_mappings([entry("guest:a")], {"guest:a": {"zhHans": {
                "value": "客人", "status": "original", "evidence": "guide",
                "sources": ["https://example.org/guide"], "checked": "2026-12-04",
            }}})

    def test_memento_share_bonus_is_not_a_wearable_item(self):
        xml = """<h2>Mementos List</h2><table>
        <tr><th>Item</th><th>Equips</th></tr>
        <tr><td>Purse</td><td>Share reward: Cod 5,000</td></tr>
        <tr><td>Deer Antler Cap</td><td>Eggy</td></tr>
        </table>"""
        entries = parse_tables(xml, "Mementos", "2026-12-04")
        self.assertEqual([entry["id"] for entry in entries], ["memento:purse", "costume:deer-antler-cap"])

    def test_parser_uses_name_cells_and_keeps_link_targets_for_review(self):
        html = """<h2>Oven</h2><table><tr><th>Image</th><th>Name</th><th>Requirements</th></tr>
        <tr><td><img src="https://example.org/item.png"></td><td>Clay Oven</td>
        <td><a href="/wiki/Alpaca">Alpaca</a></td></tr></table>"""
        self.assertEqual(parse_tables(html, "Facilities/Kitchen", "2026-12-04"), [{
            "id": "facility:clay-oven", "kind": "facility", "en": "Clay Oven",
            "source": ["https://animalrestaurant.fandom.com/wiki/Facilities/Kitchen"], "reviewed": "2026-12-04",
            "edition": "international", "evidence": "community", "partial": True,
            "area": "厨房", "facilityType": "Oven", "details": {"前置条件（来源）": "Alpaca"},
            "conditions": [{"type": "manual", "label": "Alpaca"}],
            "candidateImage": "https://example.org/item.png", "candidateLinks": ["/wiki/Alpaca"],
        }])

    def test_update_preserves_ids_unobserved_entries_and_manual_corrections(self):
        old = [entry("guest:a", zh="旧称"), entry("guest:b")]
        incoming = [entry("guest:a", zh="来源新称", price={"amount": 10, "currency": "鱼干"})]
        merged, changes = merge_catalog(old, incoming, {"guest:a": {"zh": "最终校订"}})
        self.assertEqual([item["id"] for item in merged], ["guest:a", "guest:b"])
        self.assertEqual(merged[0]["zh"], "最终校订")
        self.assertEqual(changes["unobserved"], ["guest:b"])
        self.assertEqual(changes["changed"]["guest:a"], ["price", "zh"])

    def test_validation_detects_duplicate_mementos_missing_dependencies_and_cycles(self):
        items = [
            entry("memento:same"),
            {**entry("costume:same"), "en": "memento:same"},
            entry("guest:a", conditions=[{"type": "entry", "id": "guest:b"}]),
            entry("guest:b", conditions=[{"type": "entry", "id": x} for x in ["guest:a", "guest:missing"]]),
        ]
        report = validate(items)
        self.assertFalse(report["ok"])
        self.assertTrue(any("duplicate" in error for error in report["errors"]))
        self.assertTrue(any("unknown" in error for error in report["errors"]))
        self.assertTrue(any("cycle" in error for error in report["errors"]))
