"""Exercise the pull history without updating any of the public files."""

import json
import unittest
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from tempfile import TemporaryDirectory

from updates import changes, publish


class PullTest(unittest.TestCase):
    def test_poll_and_retention(self):
        code = {"game": "ww", "code": "HELLO", "seen": 1}
        old = {"codes": [code], "sync": {"ww": 1}}
        poll = {"codes": [{**code, "seen": 2}], "sync": {"ww": 2}}
        self.assertFalse(list(changes("codes", old, poll)))
        self.assertFalse(list(changes("codes", old, {"codes": []})))
        self.assertFalse(list(changes("plans", {}, {"processed": {"ww": 1}})))
        poll["streams"] = {"ys": {"version": "7.4", "start": 1797697473}}
        [(title, body)] = changes("codes", old, poll)
        self.assertIn("原神 7.4", title)
        self.assertIn("2026/12/20 00:24", body)

    def test_summary(self):
        event = {"game": "ww", "id": "ww-1", "name": "逆境深塔", "start": 1234}
        old = {"events": [event]}
        new = {
            "events": [
                {**event, "start": 5678},
                {**event, "id": "ww-2", "name": "终焉矩阵"},
            ]
        }
        [(title, body)] = changes("events", old, new)
        self.assertIn("鸣潮", title)
        self.assertIn("新增 1 条：终焉矩阵", body)
        self.assertIn("更新 1 条：逆境深塔", body)

    def test_concurrent_pulls(self):
        with TemporaryDirectory() as tmp:
            folder = Path(tmp)
            sources = {
                "events": {"events": [{"game": "ww", "id": "ww-1", "name": "鸣潮"}]},
                "codes": {"codes": [{"game": "ys", "code": "TEST"}]},
                "plans": {"games": {"sp": {"versions": [{"v": "1.0"}]}}},
                "roster-ww": {"roles": {"A": 1}, "weapons": {}},
                "stages-ys": {"abyss/2026-12-16": {"title": "深境螺旋"}},
            }

            def write(stem):
                temp = folder / (stem + ".tmp")
                temp.write_text(json.dumps(sources[stem]), encoding="utf8")
                publish(temp, temp.with_suffix(".json"))

            with ThreadPoolExecutor(max_workers=5) as pool:
                list(pool.map(write, sources))
                list(pool.map(write, sources))
            result = json.loads((folder / "pulls.json").read_bytes())
            self.assertEqual(len(result), len(sources))
            self.assertEqual(len({v["id"] for v in result}), len(sources))
            self.assertTrue(
                all(
                    v["type"] == "data" and v["at"].endswith("+08:00") and isinstance(v.get("target"), dict)
                    for v in result
                )
            )
            ev_entry = next(v for v in result if "活动排期" in v["title"])
            self.assertEqual(ev_entry["target"], {"kind": "event", "game": "ww", "ids": ["ww-1"]})


if __name__ == "__main__":
    unittest.main()
