"""Match CN schedule dates with game-specific Nanoka season ids."""

import datetime as dt
import re

from cycles import CN, challenges
from roster import WW_ELEMENT

# Integers used by RoleCombat differ from the Traveler element suffixes.
THEATER_ELEMENTS = {2: "火", 3: "水", 4: "草", 5: "雷", 6: "冰", 7: "风", 8: "岩"}
DIFFICULTY = ["轻简", "普通", "困难", "卓越", "月谕"]


def clean(text):
    text = re.sub(r"<[^>]*>|\{[^}]+\}", "", text)
    return " ".join(text.replace("\\n", " ").replace("；", "。").split())


def effect(row):
    text = row["desc"]
    for n, value in enumerate(row.get("param", [])):
        text = text.replace("{" + str(n) + "}", str(value))
    return clean(text)


def unit(m, level=None):
    stats = {"name": m["name"], "level": level or m.get("level")}
    for attr, prop in [("hp", "hp"), ("life", "hp"), ("atk", "atk"), ("def", "def")]:
        if m.get(attr):
            stats[prop] = round(m[attr])
    if "element" in m:
        stats["tag"] = WW_ELEMENT[m["element"]]
    return stats


# Short tactics checked against https://alioth.wiki/gi/monster/ and the
# corresponding in-game stage descriptions. Never infer a variant by prefix.
GI_HINTS = {
    # Spiral Abyss and shared Theater bosses
    "嵌合翼骏狮": "唤雷破雷盾，驱风打掉至少3颗风球",
    "守望者·堕天": "引导记录两种元素，再打碎两颗元素星",
    "不灭衍生造物": "击破分层护盾，星烁可减盾并阻止回血",
    "历经百战的凛狼": "火扩散或雷扩散破冰盾",
    "历经百战的嵌合兽怪箭士": "摧毁全部根须，星烁可降低根须高度",
    "古岩龙蜥": "开盾反弹原岩喷吐，岩盾或同元素盾更强",
    "历经百战的厄生古树种": "靠近阻止回盾，扎根后再破岩盾",
    "历经百战的十六倍曼陀草": "火雷加速分裂，17秒内击破8枚孢子",
    "大天使海兔": "用火元素破冰罩",
    "百战兽众·长耳强袭者": "30秒内破主敌护盾，全队敌人虚弱",
    "百战兽众·狮獒护卫": "主敌为狮獒时，集中输出打破伤害盾",
    "百战兽众·渠道联络人": "主敌非狮獒时，优先破水盾",
    "贪食匿叶龙山王": "吞果前用火引爆火榴果",
    "嵌合海盘兽": "高频攻击激怒，星烁打断旋转",
    "超重型陆巡舰·机动战垒": "高频火攻击使其过热，18秒内破冰罩",
    "深罪浸礼者·水火雷驱役者": "依次破除三种元素盾使其瘫痪",
    "蕴光月幻蝶": "治疗至满血破茧",
    "历经百战的盗宝团精锐": "蓄力时冻结3次或超载击碎装甲",
    "秘源机兵·统御械": "连续冰伤压低液流动量使其停转",
    "历经百战的虹彩史莱姆": "切换非免疫元素打满辉光",
    "浪涛锚定者": "高频雷伤压制奋勇并积累麻痹",
    "霜夜巡天灵主": "高频攻击破晦隐，月曜反应更快",
    "游雪的护刃": "16秒内破冰棺，星烁后雷风破盾更快",
    "蕴光月守宫": "治疗至满血破茧，击碎月锚岩",
    "恒常机关阵列": "分裂后击败强化机兵",
    "千年珍珠骏麟": "元素反应破头下雷珠，升空时打珊瑚珠",
    "兆载永劫龙兽": "射击暴露的核心，瘫痪并清除增抗",
    "深黯钓客": "集火一只破联盾，月曜反应更快",
    "蕴光凛狼": "治疗至满血破茧",
    "冰结镜映体": "星烁解除冰免疫",
    "荒野狂狩士": "倒地后继续输出削尽生命上限",
    "辉电·霜夜灵嗣": "雷伤或月曜反应破晦隐",
    "圣骸角鳄": "水攻击破能量块后再打本体",
    "圣骸毒蝎": "雷攻击破能量块后再打本体",
    "历经百战的浊水粉碎幻灵": "免疫水伤，换其他元素输出",
    "历经百战的浊水喷吐幻灵": "免疫水伤，换其他元素输出",
    "溯流·大灵显化身": "领域结束前破盾返还能量",
    "辖域守护者": "被记录的元素抗性升高，换元素输出",
    "黯色空壳·旗令": "避免带盾挨打，否则敌方群体获盾",
    "黯色空壳·近卫": "避免带盾挨打，否则敌人架盾增攻",
    "苍遒的木灵长": "射击树心打断扎根，星烁可降低树心高度",
    "建造特化型机关·芒": "荒性攻击使其失能",
    "遗迹龙兽·地巡": "蓄力时射击头部核心",
    "遗迹龙兽·空巡": "射击双翼核心击落",
    "遗迹守卫": "连续两次命中发光弱点",
    "丘丘霜铠王": "火元素破冰甲",
    "冰盾丘丘暴徒": "火元素破冰盾",
    # Imaginarium Theater
    "实验性场力发生装置": "芒性攻击核心关闭力场",
    "历经百战的机关·算力增幅器": "下落攻击破岩盾，再用芒性打核心",
    "翠翎恐蕈": "雷伤或激化使其活化，力竭后输出",
    "深黯魇语之主": "月曜反应或击败钓客破盾",
    "历经百战的丘丘萨满": "灭火暂缓烹饪，出锅前打破汤锅",
    "波塔波的声援·秘影重现": "全队治疗充满佑灵身，触发协同攻击",
    # Stygian Onslaught: match the full difficulty-specific name.
    "嵌合海盘兽·常形": "连续攻击激怒两次，星烁打断旋转",
    "嵌合海盘兽·土壳": "连续攻击激怒两次，星烁打断旋转",
    "嵌合海盘兽·恒质几丁": "冰伤加速激怒，星烁打断旋转降抗",
    "游雪的护刃·常形": "破冰罩阻止回血，星烁后用雷或风",
    "游雪的护刃·复奏": "破冰罩阻止回血，星烁后用雷或风",
    "游雪的护刃·不绝余音": "星烁转盾后击破，留意第二次开盾",
    "历经百战的凛狼·常形": "火扩散或雷扩散破狼魂冰罩",
    "历经百战的凛狼·韧魂": "火扩散或雷扩散破狼魂冰罩",
    "历经百战的凛狼·极寒冰魄": "火扩散或雷扩散破狼魂冰罩，触发反噬",
}


def gi_hint(name):
    return {"hint": GI_HINTS[name]} if name in GI_HINTS else {}


def half_buffs(floor):
    buffs = []
    for label, key in [("上半", "first_half_buff"), ("下半", "second_half_buff")]:
        text = clean(floor.get(key) or "")
        if text and "test" not in text.lower():
            buffs.append([label, text])
    return {"halfBuffs": buffs} if buffs else {}


def abyss(data):
    blessing = data["leyline"]
    tabs = []
    for key, floor in data["floor"].items():
        blocks = []
        for number, room in floor["room"].items():
            hp = "LEFT_HP" in room["type"]
            thresholds = " / ".join(str(row[-1]) for row in room["cond"])
            meta = (
                "镇石耐久高于 " + thresholds + "%"
                if hp
                else "剩余时间大于 " + thresholds + " 秒"
            )
            sides = [
                {
                    "label": label,
                    "units": [
                        {**unit(m, room["level"]), **gi_hint(m["name"])}
                        for m in room[half]
                    ],
                }
                for label, half in [("上半", "first"), ("下半", "second")]
            ]
            blocks.append({"title": f"第 {number} 间", "meta": meta, "sides": sides})
        tabs.append(
            {
                "label": f"第 {key} 层",
                "blocks": blocks,
                "notes": [
                    clean(b) for b in floor.get("buff", []) if "test" not in b.lower()
                ],
                **half_buffs(floor),
            }
        )
    return {
        "title": "渊月祝福 · " + blessing["name"],
        "notes": [clean(blessing["desc"])],
        "initial": len(tabs) - 1,
        "tabs": tabs,
    }


def tower(data):
    tabs = []
    for area in data["area"].values():
        blocks = []
        for key, floor in area["floor"].items():
            recommend = "、".join(WW_ELEMENT[v] for v in floor["recommend_element"])
            targets = " / ".join(map(str, floor["target"]))
            meta = f"疲劳值 {floor['cost']}　剩余时间 {targets} 秒"
            if recommend:
                meta += "　推荐 " + recommend
            blocks.append(
                {
                    "title": f"第 {key} 层",
                    "meta": meta,
                    "notes": [effect(b) for b in floor["buffs"].values()],
                    "sides": [{"units": [unit(m) for m in floor["monsters"].values()]}],
                }
            )
        tabs.append({"label": area["floor"]["1"]["area_name"], "blocks": blocks})
    return {"tabs": tabs}


def wastes(data, items):
    tabs = []
    tokens = {}
    for stage in data["id"].values():
        # Match this rotation's actual reward ids, never all tokens in the item index.
        for reward in stage["level_pass_reward"]:
            key = str(reward["key"])
            item = items[key]
            if item["rarity"] != 5 or "信物" not in item["tag"] or key in tokens:
                continue
            description = clean(item["desc"])
            uses = re.search(r"该信物在冥歌海墟中最多使用\s*(\d+)\s*次", description)
            icon = re.search(r"T_IconMowing_(\d+)$", item["icon"])
            tokens[key] = {
                "id": key,
                "name": item["name"],
                "effect": description[: uses.start()].strip() if uses else description,
                "uses": int(uses[1]) if uses else None,
                "icon": icon[1] if icon else None,
            }
        scores = [
            f"{k} {n}"
            for k, n in zip(stage["score_stage"], stage["target_score"], strict=True)
        ]
        if not stage["end_less"]:
            scores.insert(0, f"通关 {stage['pass_score']}")
        blocks = []
        for i, floor in enumerate(stage["floor"].values(), 1):
            blocks.append(
                {
                    "title": f"第 {i} 队",
                    "meta": clean(floor["desc"]),
                    "notes": [effect(b) for b in floor["buffs"].values()],
                    "sides": [{"units": [unit(m) for m in floor["monsters"].values()]}],
                }
            )
        tabs.append(
            {
                "label": stage["title"],
                "unlimited": "信物" in stage["desc"] and "无限次" in stage["desc"],
                "notes": ["　".join(scores), clean(stage["desc"])],
                "blocks": blocks,
            }
        )
    return {"tabs": tabs, "tokens": list(tokens.values())}


def theater(data, roster):
    config = data["avatar_config"]
    buff = config["buff_avatar_list"]
    elements = "、".join(THEATER_ELEMENTS[i] for i in config["element_list"] if i)
    opening = "、".join(roster[str(v["id"])]["zh"] for v in buff)
    invited = "、".join(roster[str(v)]["zh"] for v in config["invite_avatar_list"])
    notes = [
        "开幕角色　" + opening,
        "特邀角色　" + invited,
        clean(buff[0]["desc"]).replace("上述角色", "开幕角色"),
    ]
    tabs = []
    for n, mode in data["difficulty_config"].items():
        count = len(buff) + mode["can_invite_pool"]
        blocks = []
        for extra, rooms in [(False, mode["room"]), (True, mode["hard_room"])]:
            for num, r in rooms.items():
                if "title" not in r:
                    continue
                level = r["monster_level"] + 1
                prefix = "追加" if extra else ""
                units = [unit(m, level) for m in r.get("monster_preview_list", [])]
                blocks.append(
                    {
                        "title": f"{prefix}第 {num} 幕 · " + r["title"],
                        "meta": f"Lv.{level}",
                        **gi_hint(r["title"]),
                        **({"enemy": units[0]["name"]} if len(units) == 1 else {}),
                        "notes": [clean(r["desc"])],
                        "sides": [{"units": units}] if len(units) > 1 else [],
                    }
                )
        requirements = (
            f"角色等级 ≥ {mode['minimum_avatar_level']}　可选 {count} 人　"
            f"增益后 {count + mode['can_invite_pool_add']} 人"
        )
        tabs.append(
            {"label": DIFFICULTY[int(n) - 1], "notes": [requirements], "blocks": blocks}
        )
    return {
        "title": "限定元素 · " + elements,
        "notes": notes,
        "initial": len(tabs) - 1,
        "tabs": tabs,
    }


def war(data):
    tabs = []
    for mode in data["level"].values():
        diff = mode["difficulty_config"]
        blocks = []
        for enemy in mode["level_config"].values():
            effects = [
                [clean(k), clean(v)]
                for k, v in zip(
                    enemy["monster_buff_name_list"],
                    enemy["monster_buff_desc_list"],
                    strict=True,
                )
            ]
            blocks.append(
                {
                    "title": enemy["name"],
                    **gi_hint(enemy["name"]),
                    "meta": f"Lv.{mode['monster_level'] + 1}",
                    "extras": effects,
                }
            )
        tabs.append(
            {
                "label": diff["name"],
                "blocks": blocks,
                "notes": [
                    clean(t) for t in diff["desc_list"] if "重复" in t or "助益" in t
                ],
            }
        )
    return {"title": data["name"], "initial": len(tabs) - 1, "tabs": tabs}


def matrix(db, stage_ids, cycle, title, version):
    roster = db.get("character", version)
    tabs = []
    for key in stage_ids:
        data = db.get("zh/newtower/" + key, version)
        if data["cycle"]["id"] != cycle:
            raise ValueError("Matrix cycle mismatch")
        groups = {}
        for enemy in data["waves"].values():
            tag = "、".join(x["name"] for x in enemy["tag"].values())
            groups.setdefault(enemy["round"], []).append(
                {
                    "name": enemy["name"],
                    "level": enemy["monster_level"],
                    "tag": tag,
                    "hp": enemy["estimated_hp"],
                    "points": enemy["max_points"],
                }
            )
        scores = " / ".join(
            f"{r['value']:,}" for r in data["score_level_rule"] if r["value"]
        )
        blocks = [
            {
                "title": "波次与积分",
                "meta": "积分档位　" + scores,
                "sides": [
                    {"label": f"第 {k} 轮", "units": v} for k, v in groups.items()
                ],
            }
        ]
        blocks.append(
            {
                "title": "回路增益",
                "extras": [[b["name"], effect(b)] for b in data["buffs"].values()],
            }
        )
        blocks.append(
            {
                "title": "角色强化",
                "extras": [
                    [roster[k]["zh"], effect(b)]
                    for k, boosts in data["roles"].items()
                    for b in boosts.values()
                ],
            }
        )
        if data["max_loop_count"] and data["cycle_tasks"]:
            blocks.append(
                {
                    "title": "循环任务",
                    "extras": [
                        [f"{r['points']} 分", clean(r["desc"])]
                        for r in data["cycle_tasks"]
                    ],
                }
            )
        tabs.append(
            {
                "label": data["name"],
                "blocks": blocks,
                "url": "https://ww.nanoka.cc/newtower/" + key,
            }
        )
    return {
        "title": title,
        "cycle": cycle,
        "tabs": tabs,
        "version": version,
        "preview": version != db.live,
    }


def rotations(db):
    ww = db.game == "ww"
    paths = (
        {"tower": "tower", "wastes": "slash"}
        if ww
        else {"theater": "rolecombat", "war": "leyline", "abyss": "tower"}
    )
    today = dt.datetime.now(CN)
    dates = {}
    for e in challenges(today.timestamp()):
        start = dt.datetime.fromtimestamp(e["start"], CN).date().isoformat()
        dates.setdefault(e["series"], set()).add(start)
    results = {}

    def parse(series, raw, version):
        if series == "theater":
            return theater(raw, db.get("character"))
        if series == "wastes":
            return wastes(raw, db.get("zh/item_all", version))
        return {"tower": tower, "abyss": abyss, "war": war}[series](raw)

    for series, path in paths.items():
        # Never replace a live version with a beta cycle, even when ids coincide.
        for version in dict.fromkeys([db.live, db.latest] if ww else [db.live]):
            for key, row in db.get(path, version).items():
                date = row["begin"][:10]
                lookup = series + "/" + date
                if date not in dates.get(series, ()) or lookup in results:
                    continue
                raw = db.get(f"zh/{path}/{key}", version)
                actual = raw.get("open") or raw.get("begin") or raw.get("begin_time")
                if actual[:10] != date:
                    raise ValueError(lookup)
                panel = parse(series, raw, version)
                if not panel["tabs"] or not all(t["blocks"] for t in panel["tabs"]):
                    raise ValueError(lookup)
                panel.setdefault("title", f"第 {key} 期")
                panel.update(
                    url=f"https://{db.game}.nanoka.cc/{path}/{key}",
                    version=version,
                    preview=version != db.live,
                )
                results[lookup] = panel
    # Nanoka's Matrix records have phase ids but no dates. Only bind known phases.
    if ww:
        for start, ids, cycle, title in [
            ("2026-07-17", ["17", "18"], 9, "险境强袭 · 第四阶段"),
            ("2026-12-29", ["19", "20"], 10, "心明魇灭 · 第一阶段"),
        ]:
            if start not in dates.get("matrix", ()):
                continue
            for version in dict.fromkeys([db.live, db.latest]):
                if all(key in db.get("newtower", version) for key in ids):
                    results["matrix/" + start] = matrix(db, ids, cycle, title, version)
                    break
    if not results:
        raise ValueError("No matching rotations")
    return results
