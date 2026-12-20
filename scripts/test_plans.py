"""Offline regression tests for announcement scans and public builds."""

import datetime as dt
import json
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

import build
import plans


class PlanTests(unittest.TestCase):
    def test_seen_post_skips_detail(self):
        version = {"v": "1.0", "start": "2026-01-01", "end": "2026-02-01", "rows": []}
        game = {"currency": "星声", "tickets": [], "versions": [version]}
        data = {"games": {"ww": game}}
        feed = {"items": [{"opus_id": 100, "content": "1.0版本活动日历\n【星夜】\n活动奖励：星声×80"}]}
        with patch.object(plans, "api", return_value=feed), patch.object(
            plans, "detail", return_value=(0, [])
        ) as detail:
            for _ in range(2):
                plans.scan_game(data, "ww", dt.date(2026, 1, 5), False)
        detail.assert_called_once()
        self.assertEqual(version["rows"], [["星夜", 80]])
        self.assertEqual(version["evidence"]["星夜"]["status"], "official")

    def test_forecast_allowance(self):
        pool = ["未公布活动奖励 · 参考上期", 500]
        version = {"rows": [pool]}
        for value in [100, 150, 150]:
            plans.merge_rows(version, [["星夜", value]], "https://example.org/")
        self.assertEqual(pool[1], 350)
        self.assertEqual(len(version["rows"]), 2)

    def test_build_keeps_scan_state_private(self):
        with TemporaryDirectory() as temp:
            root = Path(temp)
            source = root / "public"
            for name in build.FILES + ["img/mark.svg", "img/ww.svg", "img/ys.svg", "img/sp.svg", "img/orbit.svg"]:
                path = source / name
                path.parent.mkdir(exist_ok=True, parents=True)
                path.write_bytes((build.PUBLIC / name).read_bytes())
            (source / "assets/events.json").write_text('{"events":[{"id":"test"}]}')
            (source / "assets/stages-ww.json").write_text('{}')
            state = source / "assets/plans.json"
            data = json.loads(state.read_bytes())
            data["processed"] = {"ww": {"100": {}}}
            state.write_text(json.dumps(data))
            (source / "private.log").write_text("not public")
            target = root / "site"
            with patch.object(build, "PUBLIC", source):
                build.build(target)
                with self.assertRaises(SystemExit):
                    build.build(target)
            self.assertNotIn("processed", json.loads((target / "assets/plans.json").read_bytes()))
            self.assertIn("processed", json.loads(state.read_bytes()))
            self.assertFalse((target / "private.log").exists())


if __name__ == "__main__":
    unittest.main()
