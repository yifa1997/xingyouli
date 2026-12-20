"""Regression tests for history matching, including manual Silver Palace rotations."""

import unittest

from hp_history import enrich


def tab(label, title, *monsters):
    units = [{"name": n, "hp": hp, "level": 90} for n, hp in monsters]
    return {"label": label, "blocks": [{"title": title, "sides": [{"units": units}]}]}


def units(data, key, index=0):
    return data[key]["tabs"][index]["blocks"][0]["sides"][0]["units"]


class HistoryTests(unittest.TestCase):
    def test_manual_periods(self):
        a, b, c, d = [f"brainstorm/2026-0{i}-01" for i in range(1, 5)]
        data = {
            d: {"tabs": [tab("第一队", "第 1 假说", ("甲", 120))]},
            a: {"tabs": [tab("第一队", "第 1 假说", ("甲", 100), ("乙", 120))]},
            b: {"tabs": [tab("第二队", "第 2 假说", ("乙", 90), ("丙", 80))]},
            c: {"tabs": [tab("第二队", "第 1 假说", ("甲", None), ("甲", None))]},
            "hotel/weekly": {"tabs": [tab("路线", "房间", ("甲", 500))]},
            "hotel/2026-02-01": {"tabs": [tab("路线", "房间", ("甲", 350))]},
            "hotel/2026-02-08": {"tabs": [tab("路线", "房间", ("甲", 300))]},
        }
        enrich(data)
        self.assertNotIn("history", units(data, a)[0])
        self.assertEqual([m["history"] for m in units(data, b)], ["seen", "new"])
        self.assertEqual([m["history"]["hp"] for m in units(data, c)], [100, 100])
        self.assertIsNone(units(data, d)[0]["history"]["hp"])
        self.assertNotIn("history", units(data, "hotel/2026-02-01")[0])
        self.assertEqual(units(data, "hotel/2026-02-08")[0]["history"]["hp"], 350)

    def test_ambiguous_same_level(self):
        old, new = "hotel/2026-01-01", "hotel/2026-01-08"
        data = {
            old: {"tabs": [tab("路线", "房间", ("甲", 30), ("甲", 80))]},
            new: {"tabs": [tab("路线", "房间", ("甲", 65))]},
        }
        enrich(data)
        self.assertIsNone(units(data, new)[0]["history"]["hp"])


if __name__ == "__main__":
    unittest.main()
