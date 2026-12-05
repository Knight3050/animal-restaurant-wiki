import json
import unittest

from scripts.update_guest import apply_guest_change, parse_change


def guest(id, name=None, **extra):
    return {"id": id, "kind": "guest", **({"zhHans": name} if name else {}), **extra}


class GuestMaintenanceTests(unittest.TestCase):
    def setUp(self):
        self.order = {"regularGuestPages": [[["guest:white-bunny", None, None]]]}
        self.evidence = {"guest:white-bunny": {"zhHant": {"value": "白兔"}}}
        self.corrections = {}
        self.entries = [
            guest("guest:white-bunny", "白兔", nameStates={"zhHans": "original"}),
            guest("guest:existing", aliases=["小花猫"]),
        ]

    def update(self, name, column=2, expected_id=None, expected_name=None):
        change = parse_change(json.dumps({
            "page": 1, "row": 1, "column": column, "name": name,
            "expectedId": expected_id, "expectedName": expected_name,
        }))
        return apply_guest_change(self.order, self.entries, self.evidence, self.corrections, change, "2026-12-05")

    def test_fill_reuses_an_existing_identity_and_keeps_its_position(self):
        self.assertTrue(self.update(" 小花猫 "))
        self.assertEqual(self.order["regularGuestPages"][0][0], ["guest:white-bunny", "guest:existing", None])
        self.assertEqual(self.evidence["guest:existing"]["zhHans"]["status"], "original")
        self.assertEqual(self.evidence["guest:existing"]["zhHans"]["value"], "小花猫")
        self.assertEqual(self.corrections, {})

    def test_new_guest_uses_a_stable_local_identity(self):
        self.assertTrue(self.update("待核实的新顾客"))
        id = self.order["regularGuestPages"][0][0][1]
        self.assertRegex(id, r"^guest:cn-[a-f0-9]{16}$")
        self.assertEqual(self.corrections[id]["evidence"], "in-game")
        self.assertEqual(self.corrections[id]["source"], [])
        self.assertTrue(self.corrections[id]["partial"])

    def test_existing_name_correction_keeps_id_and_previous_name(self):
        self.assertTrue(self.update("兔子白", 1, "guest:white-bunny", "白兔"))
        self.assertEqual(self.order["regularGuestPages"][0][0][0], "guest:white-bunny")
        self.assertEqual(self.evidence["guest:white-bunny"]["zhHant"]["value"], "白兔")
        self.assertEqual(self.corrections["guest:white-bunny"]["aliases"], ["白兔"])

    def test_screen_revision_conflicts_and_already_placed_guests_are_rejected(self):
        with self.assertRaisesRegex(ValueError, "刷新"):
            self.update("新名字", 1)
        with self.assertRaisesRegex(ValueError, "其他格位"):
            self.update("白兔")
        self.assertEqual(self.order["regularGuestPages"][0][0][1], None)

    def test_confirmed_retries_are_noops_and_invalid_names_are_rejected(self):
        self.assertFalse(self.update("白兔", 1, "guest:white-bunny", "白兔"))
        self.assertFalse(self.update("白兔", 1))
        for name in ("???", "？？？", "甲\n乙", "a" * 33):
            with self.subTest(name=name), self.assertRaises(ValueError):
                self.update(name)
