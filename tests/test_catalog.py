import unittest

from scripts.catalog import parse_tables, merge_catalog, validate


def entry(id, **extra):
    return dict(id=id, en=id, kind=id.split(":")[0], source=["https://example.org/wiki"], reviewed="2026-12-04", **extra)


class CatalogTests(unittest.TestCase):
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
