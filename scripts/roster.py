"""Extract only numerical costs, names, basic stats and acquisition hints."""

import re
from collections import Counter
from math import floor

ELEMENT = {
    "Pyro": "火",
    "Hydro": "水",
    "Anemo": "风",
    "Cryo": "冰",
    "Dendro": "草",
    "Geo": "岩",
    "Electro": "雷",
}
WW_ELEMENT = ["物理", "冷凝", "热熔", "导电", "气动", "衍射", "湮灭"]
WEAPON = {
    1: "长刃",
    2: "迅刀",
    3: "佩枪",
    4: "臂铠",
    5: "音感仪",
    "WEAPON_SWORD_ONE_HAND": "单手剑",
    "WEAPON_CLAYMORE": "双手剑",
    "WEAPON_POLE": "长柄武器",
    "WEAPON_BOW": "弓",
    "WEAPON_CATALYST": "法器",
}
PREVIEW = {"ww": {"安娜": "魇欲", "露希尔": "喵呜"}, "gi": {}}
COST = {"ww": 2, "gi": 202}


def acquisition(key, item, game, hints):
    name = item["name"]
    if game == "ww":
        drop = re.search(r"^(.{1,22}?)的掉落物", item.get("desc", ""))
        if drop:
            return f"挑战{drop[1]}，领取掉落材料。"
        routes = [v for v in item["source"] if v != "开启物资箱获得"]
        if routes and key != 2:
            return "、".join(routes[:4])
    if name in hints:
        return hints[name]
    if game == "gi":
        if 104301 <= key <= 104373:
            index = (key - 104301 - int(key > 104319)) // 3
            area = [
                "忘却之峡",
                "太山府",
                "堇色之庭",
                "昏识塔",
                "苍白的遗荣",
                "蕴火的幽墟",
                "无光的深都",
                "荒坠的圣迹",
            ][index // 3]
            return (
                area
                + " · "
                + ["周一、四、日", "周二、五、日", "周三、六、日"][index % 3]
            )
        if 114001 <= key <= 114096:
            index = (key - 114001) // 4
            area = [
                "塞西莉亚苗圃",
                "震雷连山密宫",
                "砂流之庭",
                "有顶塔",
                "深潮的余响",
                "深古瞭望所",
                "失落的月庭",
                "妄念的创痕",
            ][index // 3]
            return (
                area
                + " · "
                + ["周一、四、日", "周二、五、日", "周三、六、日"][index % 3]
            )
        if key // 1000 == 112:
            return "讨伐敌人掉落。可在材料详情追踪对应敌人，高阶材料可合成。"
        if key // 1000 == 113:
            return (
                "周本挑战奖励，可在合成台用异梦溶媒转换。"
                if item["rank"] == 5
                else "首领挑战掉落，在材料详情点选来源追踪。"
            )
        if 104110 <= key <= 104179:
            return "击败对应元素的首领，或用嬗变之尘转换同级宝石。"
        routes = item["source_list"]
        if routes:
            return "、".join(routes[:4])
        if "特产" in item["type"]:
            return item["type"] + "，可在背包中选择「前往采集」查看分布。"
    return "在背包中打开材料详情，点选获取途径追踪。"


def costs(steps, game):
    counts = Counter()
    for step in steps:
        if game == "ww":
            for row in step:
                counts[row["key"]] += row["value"]
        else:
            for row in step["mats"]:
                counts[row["id"]] += row["count"]
            counts[202] += step["cost"]
    return +counts


def role_data(data, game):
    if game == "ww":
        stats = data["stats"]["6"]["90"]
        base = [stats[k] for k in ("life", "atk", "def")]
        upgrade = costs(data["ascensions"].values(), game)
        skills = {}
        nodes = Counter()
        for node in data["skill_trees"].values():
            skill = node["skill"]
            if node["node_type"] == 4:
                nodes.update(costs([node["consume"]], game))
            elif node["node_type"] == 3:
                nodes.update(costs(skill["consume"].values(), game))
            else:
                skills[skill["type"] + " · " + skill["name"]] = costs(
                    skill["consume"].values(), game
                )
        skills["固有技能与属性节点"] = nodes
        element = WW_ELEMENT[data["element"]]
        rarity = data["rarity"]
        xp = sum(data["level_exp"][:90])
    else:
        mod = data["stats_modifier"]
        extra = mod["ascension"][5]
        base = [
            data["base_" + k] * mod[k]["90"] + extra["fight_prop_base_" + prop]
            for k, prop in [("hp", "hp"), ("atk", "attack"), ("def", "defense")]
        ]
        upgrade = costs(data["materials"]["ascensions"], game)
        xp = sum(data["level_exp"][:89])
        if xp == 8362650:
            # A mixed book pack for 1 → 90, its cost is charged on the books consumed.
            upgrade.update({104003: 418, 104001: 3, 202: 1672600})
        skills = {
            s["name"]: costs(t, game)
            for s, t in zip(data["skills"], data["materials"]["talents"], strict=True)
            if t
        }
        element = ELEMENT[data["element"]]
        rarity = 4 if data["rarity"] == "QUALITY_PURPLE" else 5
    if not upgrade or not skills or not all(skills.values()):
        raise ValueError(data["name"])
    return {
        "stars": rarity,
        "type": WEAPON[data["weapon"]],
        "element": element,
        "stats": [floor(v + 0.5) for v in base],
        "xp": xp,
        "upgrade": upgrade,
        "skills": skills,
    }


def catalog(db, manual):
    hints = {
        name: how
        for d in manual.values()
        for group in d["groups"]
        if group
        for name, _, how in group[1]
    }
    game = db.game
    pairs = {**{k: d["weapon"] for k, d in manual.items()}, **PREVIEW[game]}
    roles = {}
    weapons = {}
    items = {}
    for version in dict.fromkeys([db.live, db.latest] if PREVIEW[game] else [db.live]):
        preview = version != db.live
        sources = db.get("zh/item_all", version)
        for kind in ["character", "weapon"]:
            for key, row in db.get(kind, version).items():
                name = row["zh"].replace("秧秧·玄翎", "秧秧・玄翎")
                if kind == "character":
                    if name == "旅行者":
                        if not key.startswith("10000005-"):
                            continue
                        name += "·" + ELEMENT[row["element"]]
                    if (
                        name in roles
                        or name.startswith("奇偶·")
                        or (preview and name not in pairs)
                    ):
                        continue
                else:
                    if (
                        row["rank"] not in (3, 4, 5)
                        or not row.get("atk")
                        or name in weapons
                        or name.startswith("投影·")
                        or (preview and name not in pairs.values())
                    ):
                        continue
                record = db.get(f"zh/{kind}/{key}", version)
                info = {"id": key, "version": version, "preview": preview}
                if kind == "character":
                    info.update(role_data(record, game))
                    if name in pairs:
                        info["weapon"] = pairs[name]
                    roles[name] = info
                    groups = [info["upgrade"], *info["skills"].values()]
                else:
                    steps = record["ascensions" if game == "ww" else "materials"]
                    info.update(
                        type=WEAPON[row["type"]],
                        upgrade=costs(steps.values(), game),
                        atk=row["atk"],
                        stars=row["rank"],
                    )
                    # Quest weapons can have six zero-cost entries with no items.
                    if not info["upgrade"] and game == "gi" and key == "11521":
                        continue
                    if not info["upgrade"] or len(steps) < 6:
                        raise ValueError(f"Incomplete weapon data for {name}")
                    weapons[name] = info
                    groups = [info["upgrade"]]
                for group in groups:
                    for code in group:
                        if code not in items:
                            item = sources[str(code)]
                            items[code] = [
                                item["name"],
                                acquisition(code, item, game, hints),
                            ]
    for name, data in roles.items():
        if "weapon" in data and weapons[data["weapon"]]["type"] != data["type"]:
            raise ValueError(f"Weapon type mismatch for {name}")
    if not manual.keys() <= roles.keys():
        raise ValueError(manual.keys() - roles.keys())
    return {"roles": roles, "weapons": weapons, "items": items, "currency": COST[game]}
