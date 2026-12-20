"""Build the historic baseline from versioned Nanoka and Alioth snapshots."""

import argparse
import json
from collections import defaultdict
from pathlib import Path

from encounters import DIFFICULTY, abyss, tower
from hp_history import ARCHIVE, entries


def war_rows(data, source):
    for mode in data["level"].values():
        level = mode["monster_level"] + 1
        for key, enemy in mode["level_config"].items():
            ref = source["Monsters"].get(key, {})
            hp = None
            if ref.get("Name") == enemy["name"]:
                if level == ref["Level"]:
                    hp = ref["Stats"].get("HP")
                elif level == 110 and ref["Level"] == 105:
                    hp = ref["Stats"].get("HP_2")
            yield mode["difficulty_config"]["name"], enemy["name"], "", level, hp


def theater_rows(data, source):
    levels = {c["_id"]: c["Level"] for c in source["Chambers"]}
    modes = data["difficulty_config"]
    top = max(modes, key=int)
    for key, mode in modes.items():
        for section, table, numbers in [
            ("room", "Boss", [3, 6, 8, 10]),
            ("hard_room", "Arcana", [4, 7]),
        ]:
            for number, room in mode[section].items():
                if "title" not in room:
                    continue
                n = int(number)
                level = room["monster_level"] + 1
                extra = section == "hard_room"
                position = ("追加" if extra else "") + f"第 {n} 幕"
                ref = source.get(table, [])
                icons = defaultdict(list)
                if key == top and n in numbers and numbers.index(n) < len(ref):
                    index = numbers.index(n)
                    if levels.get(11 + index if extra else n) == level:
                        for m in ref[index]["Monsters"]:
                            icons[m["Icon"]].append(m["HP"])
                for enemy in room["monster_preview_list"]:
                    values = icons[enemy["icon"]]
                    hp = values[0] if len(values) == 1 else None
                    yield DIFFICULTY[int(key) - 1], enemy["name"], position, level, hp


def read(path):
    return json.loads(path.read_bytes())


def baseline(cache):
    # Fixed historic releases. New calendar rotations are merged by hp_history.enrich.
    result = defaultdict(dict)
    for series, version, path in [
        ("abyss", "gi/7.3", "tower"),
        ("war", "gi/7.3", "leyline"),
        ("theater", "gi/7.3", "rolecombat"),
        ("tower", "ww/3.8", "tower"),
        ("wastes", "ww/3.8", "slash"),
    ]:
        folder = cache / version
        for key, index in read(folder / (path + ".json")).items():
            raw = read(folder / "zh" / path / (key + ".json"))
            date = index["begin"][:10]
            if series == "war":
                rows = list(
                    war_rows(
                        raw,
                        read(cache / "alioth/stygian" / f"{int(key) - 5269000}.json"),
                    )
                )
            elif series == "theater":
                rows = list(
                    theater_rows(
                        raw, read(cache / "alioth/theater" / f"{int(key) - 2}.json")
                    )
                )
            elif series == "wastes":
                rows = [
                    (
                        stage["title"],
                        m["name"],
                        f"第 {i} 队",
                        m["level"],
                        round(m["life"]) if m.get("life") else None,
                    )
                    for stage in raw["id"].values()
                    if stage["end_less"]
                    for i, floor in enumerate(stage["floor"].values(), 1)
                    for m in floor["monsters"].values()
                ]
            else:
                season = (abyss if series == "abyss" else tower)(raw)
                rows = [
                    (diff, name, place, level, m.get("hp"))
                    for diff, name, place, level, m in entries(series, season)
                ]
            if not rows or date in result[series]:
                raise ValueError((series, date))
            result[series][date] = {"rows": rows}
    for i in range(5, 19):
        data = read(cache / "ww/3.8/zh/newtower" / f"{i}.json")
        cycle = data["cycle"]
        record = result["matrix"].setdefault(
            str(cycle["id"]).zfill(5), {"label": cycle["name"], "rows": []}
        )
        for m in data["waves"].values():
            place = f"第 {m['round']} 轮"
            record["rows"].append(
                (
                    data["name"] + place,
                    m["name"],
                    place,
                    m["monster_level"],
                    m["estimated_hp"],
                )
            )
    return result


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("cache", type=Path)
    archive = baseline(parser.parse_args().cache)
    for game, items in archive.items():
        print(game, len(items), "rotations")
    ARCHIVE.write_text(
        json.dumps(archive, ensure_ascii=False, separators=(",", ":")), encoding="utf-8"
    )
