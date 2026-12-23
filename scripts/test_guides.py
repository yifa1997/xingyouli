"""Offline regression tests for gameplay guide extraction and Bilibili enrichment."""

import json
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

import build
import guides


class GuideExtractionTests(unittest.TestCase):
    def test_ww_notice_table_and_angle_brackets(self):
        raw = """
        <div>
          <div>在布法罗山脉流行着&lt;方块对决&gt;游戏，4.0版本开启全新玩法。</div>
          <div>✦活动时间✦</div>
          <div>4.0版本更新后 ~ 2027年2月1日11:59（服务器时间）</div>
          <div>✦奖励内容✦</div>
          <table><tr><td>累计唤取次数</td><td>奖励内容</td></tr>
                 <tr><td>20</td><td>捕梦波纹*2</td></tr>
                 <tr><td>40</td><td>捕梦波纹*3</td></tr></table>
          <div>※开启「自选箱」后可任选其一。</div>
          <div>✦开放条件✦</div>
          <div>- 联觉等级达到14级。</div>
          <div>- 完成潮汐任务。</div>
          <div>✦活动说明✦</div>
          <div>- 击败对手可提升命运等级。</div>
          <div>※更多活动详细说明，请前往游戏内【活动】界面查看。</div>
        </div>
        """
        g = guides.extract_notice_guide("ww", "event", "方块对决", raw)
        self.assertIn("<方块对决>", g["summary"])
        self.assertIn("4.0版本", g["summary"])
        self.assertEqual(g["requirement"], "联觉等级达到14级；完成潮汐任务。")
        titles = [s["title"] for s in g["sections"]]
        self.assertEqual(titles, ["活动说明", "累计奖励", "注意事项"])
        self.assertEqual(g["sections"][0]["items"], ["击败对手可提升命运等级。"])
        self.assertEqual(g["sections"][1]["items"], ["累计 20 次：捕梦波纹×2", "累计 40 次：捕梦波纹×3"])
        self.assertEqual(g["sections"][2]["items"], ["※开启「自选箱」后可任选其一。"])

    def test_ys_notice_time_tags_and_continuation(self):
        raw = """
        <p>〓活动时间〓</p>
        <p>整体活动时间：&lt;t class="t_lc"&gt;2026/12/23 10:00&lt;/t&gt; ~ &lt;t class="t_lc"&gt;2027/01/26 03:59&lt;/t&gt;</p>
        <p>紊乱爆发期：&lt;t class="t_lc"&gt;2026/12/23 10:00&lt;/t&gt; ~ &lt;t class="t_lc"&gt;2027/01/02 03:59&lt;/t&gt;</p>
        <p>〓参与条件〓</p>
        <p>冒险等阶≥20级</p>
        <p>〓活动说明〓</p>
        <p>● 难度：分为普通与绝境。</p>
        <p>初始所选难度越高，压力越大。</p>
        """
        g = guides.extract_notice_guide("ys", "event", "幽境危战", raw)
        self.assertEqual(g["requirement"], "冒险等阶≥20级")
        self.assertEqual(
            g["sections"][0]["items"],
            ["难度：分为普通与绝境。初始所选难度越高，压力越大。"],
        )
        self.assertEqual(g["sections"][1]["title"], "注意事项")
        self.assertEqual(g["sections"][1]["items"], ["紊乱爆发期：2026/12/23 10:00 ~ 2027/01/02 03:59"])

    def test_sp_notice_rules_and_boilerplate_strip(self):
        raw = """
        <p>亲爱的侦探：</p>
        <p>1.0版本中，「拾星入夜」限时开启。</p>
        <h1>◇【开启时间】</h1>
        <p>◆ 1.0版本更新后 ~ 2027/2/17 3:59:59</p>
        <p>◆ 2027/2/17 2:59:59将关闭购买，请留意时间。</p>
        <h1>◇【活动规则】</h1>
        <p>◆ 奖池含审视弹*10，抽满10次可得全部。</p>
        <h1>◇ 更多详细说明，请前往游戏内「拾星入夜」规则页面查看。</h1>
        """
        g = guides.extract_notice_guide(
            "sp", "event", "拾星入夜", raw, official_url="https://silverpalace.leyuansu.com/zh-cn/news"
        )
        self.assertTrue(g["summary"].startswith("1.0版本中"))
        self.assertEqual(g["sections"][0]["title"], "活动规则")
        self.assertEqual(g["sections"][0]["items"], ["奖池含审视弹×10，抽满10次可得全部。"])
        self.assertEqual(g["sections"][1]["title"], "注意事项")
        self.assertIn("2:59:59将关闭购买", g["sections"][1]["items"][0])
        self.assertEqual(g["source"]["url"], "https://silverpalace.leyuansu.com/zh-cn/news")

    def test_bilibili_matching_filters_and_cache(self):
        events = [
            {
                "id": "ww-1",
                "game": "ww",
                "kind": "event",
                "name": "方块对决・命运博弈",
                "sub": "休闲活动",
                "start": 1000000,
                "end": 2000000,
                "guide": {
                    "sections": [
                        {"title": "活动说明", "items": ["使用游戏方块和对手进行游戏。"]},
                        {"title": "累计奖励", "items": ["累计 20 次：捕梦波纹×2"]},
                    ]
                },
            },
            {
                "id": "ww-matrix-2",
                "game": "ww",
                "kind": "challenge",
                "series": "matrix",
                "name": "终焉矩阵",
                "sub": "第二周期 · 险境强袭",
                "start": 1000000,
                "end": 1200000,
                "guide": guides.challenge_guide("ww", "matrix"),
            },
            {
                "id": "ww-matrix-3",
                "game": "ww",
                "kind": "challenge",
                "series": "matrix",
                "name": "终焉矩阵",
                "sub": "第三周期 · 心明魇灭",
                "start": 1100000,
                "end": 2000000,
                "guide": guides.challenge_guide("ww", "matrix"),
            },
        ]
        feed = {
            "code": 0,
            "data": {
                "has_more": False,
                "items": [
                    {"opus_id": 111, "content": "#鸣潮#\n《方块对决》OST原声上架QQ音乐"},
                    {"opus_id": 222, "content": "#鸣潮#\n活动预告 | <方块对决・命运博弈> 休闲活动即将开启！\n✦奖励内容✦\n星声*1200"},
                    {"opus_id": 333, "content": "#鸣潮#\n「终焉矩阵」全新挑战周期即将更新！\n进入第三挑战周期「心明魇灭」"},
                ],
            },
        }
        detail_calls = []

        def fake_fetch(req):
            url = req.full_url
            if "opus/feed/space" in url:
                return feed
            detail_calls.append(url)
            if "id=222" in url:
                return {
                    "code": 0,
                    "data": {
                        "item": {
                            "modules": {
                                "module_author": {"mid": 1955897084, "pub_ts": 990000},
                                "module_dynamic": {
                                    "major": {
                                        "opus": {
                                            "title": "",
                                            "summary": {"text": "活动预告 | <方块对决・命运博弈> 休闲活动即将开启！\n全新休闲桌游玩法。"},
                                            "pics": [{}, {}],
                                        }
                                    }
                                },
                            }
                        }
                    },
                }
            if "id=333" in url:
                return {
                    "code": 0,
                    "data": {
                        "item": {
                            "modules": {
                                "module_author": {"mid": 1955897084, "pub_ts": 1090000},
                                "module_dynamic": {
                                    "major": {
                                        "opus": {
                                            "title": "",
                                            "summary": {"text": "「终焉矩阵」全新挑战周期即将更新！\n4.0版本进入第三挑战周期「心明魇灭」。"},
                                            "pics": [{}],
                                        }
                                    }
                                },
                            }
                        }
                    },
                }
            raise AssertionError("Unexpected URL: " + url)

        guides.enrich_from_bilibili(events, fetch_fn=fake_fetch, pages=1)
        self.assertEqual(events[0]["guide"]["source"]["url"], "https://www.bilibili.com/opus/222")
        self.assertEqual(events[0]["guide"]["source"]["pics"], 2)
        self.assertEqual(events[0]["guide"]["summary"], "全新休闲桌游玩法。")
        # Second cycle must NOT receive third cycle's dynamic post.
        self.assertNotIn("source", events[1]["guide"])
        # Third cycle MUST receive third cycle's dynamic post.
        self.assertEqual(events[2]["guide"]["source"]["url"], "https://www.bilibili.com/opus/333")
        self.assertEqual(len(detail_calls), 2)

        # Second run with previous_events reuses cached post and stays 100% idempotent.
        previous = json.loads(json.dumps(events))
        fresh_round = [
            {
                "id": "ww-1",
                "game": "ww",
                "kind": "event",
                "name": "方块对决・命运博弈",
                "sub": "休闲活动",
                "start": 1000000,
                "end": 2000000,
                "guide": {
                    "sections": [
                        {"title": "活动说明", "items": ["使用游戏方块和对手进行游戏。"]},
                        {"title": "累计奖励", "items": ["累计 20 次：捕梦波纹×2"]},
                    ]
                },
            },
            {
                "id": "ww-matrix-2",
                "game": "ww",
                "kind": "challenge",
                "series": "matrix",
                "name": "终焉矩阵",
                "sub": "第二周期 · 险境强袭",
                "start": 1000000,
                "end": 1200000,
                "guide": guides.challenge_guide("ww", "matrix"),
            },
            {
                "id": "ww-matrix-3",
                "game": "ww",
                "kind": "challenge",
                "series": "matrix",
                "name": "终焉矩阵",
                "sub": "第三周期 · 心明魇灭",
                "start": 1100000,
                "end": 2000000,
                "guide": guides.challenge_guide("ww", "matrix"),
            },
        ]
        detail_calls.clear()
        guides.enrich_from_bilibili(fresh_round, previous_events=previous, fetch_fn=fake_fetch, pages=1)
        self.assertEqual(detail_calls, [])
        self.assertEqual(fresh_round, previous)

        # Transient Bilibili failure preserves previously attached dynamic source.
        def failing_fetch(_req):
            raise OSError("network down")

        fresh = [
            {
                "id": "ww-1",
                "game": "ww",
                "kind": "event",
                "name": "方块对决・命运博弈",
                "sub": "休闲活动",
                "start": 1000000,
                "end": 2000000,
                "guide": {
                    "sections": [
                        {"title": "活动说明", "items": ["使用游戏方块和对手进行游戏。"]},
                        {"title": "累计奖励", "items": ["累计 20 次：捕梦波纹×2"]},
                    ]
                },
            }
        ]
        guides.enrich_from_bilibili(fresh, previous_events=previous, fetch_fn=failing_fetch, pages=1)
        self.assertEqual(fresh[0]["guide"]["source"]["url"], "https://www.bilibili.com/opus/222")

    def test_build_rejects_unsafe_guide_url(self):
        with TemporaryDirectory() as temp:
            root = Path(temp)
            source = root / "public"
            for name in build.FILES + ["img/mark.svg", "img/ww.svg", "img/ys.svg", "img/sp.svg", "img/orbit.svg"]:
                path = source / name
                path.parent.mkdir(exist_ok=True, parents=True)
                path.write_bytes((build.PUBLIC / name).read_bytes())
            (source / "assets/events.json").write_text(
                json.dumps(
                    {
                        "events": [
                            {
                                "id": "ww-bad",
                                "guide": {"source": {"url": "javascript:alert(1)"}},
                            }
                        ]
                    }
                ),
                encoding="utf-8",
            )
            (source / "assets/stages-ww.json").write_text("{}")
            with patch.object(build, "PUBLIC", source), self.assertRaises(ValueError):
                build.build(root / "site")

    def test_build_stamps_css_and_js_versions(self):
        with TemporaryDirectory() as temp:
            target = Path(temp) / "site"
            build.build(target)
            index = (target / "index.html").read_text(encoding="utf-8")
            self.assertRegex(index, r'href="details\.css\?v=[0-9a-f]{8}"')
            self.assertRegex(index, r'src="app\.js\?v=[0-9a-f]{8}"')
            self.assertRegex(index, r'src="updates\.js\?v=[0-9a-f]{8}"')


if __name__ == "__main__":
    unittest.main()
