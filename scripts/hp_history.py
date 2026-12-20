"""Compare normalized encounters, keeping missing observations and same-season ties."""

import json
from collections import defaultdict
from pathlib import Path

ARCHIVE = Path(__file__).with_name("hp-archive.json")


def entries(series, season):
    """Yield difficulty, name, location, level and writable stage record."""
    for tab in season["tabs"]:
        label = tab["label"]
        if series == "wastes" and label != "无尽湍渊":
            continue
        for block in tab["blocks"]:
            title = block["title"]
            if series in ("war", "theater") and not block.get("sides"):
                level = int(block["meta"].split(".")[1])
                name = block.get("enemy") or title.split(" · ")[-1]
                location = title.split(" · ")[0] if series == "theater" else ""
                yield label, name, location, level, block
            for side in block.get("sides", []):
                position = side.get("label", "")
                difficulty = label
                location = (title.split(" · ")[0] + " " + position).strip()
                if series == "tower":
                    difficulty = "中塔" if label == "深境之塔" else "侧塔" + title
                    location = label + " " + title
                elif series == "matrix":
                    difficulty = label + position
                    location = position
                elif series == "brainstorm":
                    difficulty, location = title, label + " " + title
                for m in side["units"]:
                    yield difficulty, m["name"], location, m.get("level"), m


def choose(records, location, level):
    # A moved enemy is still comparable. Never pick arbitrarily between two HP values.
    for index, value in [(0, location), (1, level)]:
        exact = [r for r in records if r[index] == value]
        if exact:
            records = exact
    if len({r[2] for r in records}) > 1:
        return ["", None, None]
    return records[0]


def annotate(series, periods, archive):
    seen = set()
    previous = {}
    for date in sorted(archive.keys() | periods.keys()):
        stored = archive.get(date, {})
        rows = stored.get("rows", [])
        period = stored.get("label", date)
        if date in periods:
            season = periods[date]
            if series == "matrix":
                period = stored.get("label") or season["title"]
            supplement = {(d, n, p, l): hp for d, n, p, l, hp in rows if hp}
            rows = []
            for diff, name, place, level, target in entries(series, season):
                target.pop("history", None)
                if series in ("war", "theater"):
                    hp = supplement.get((diff, name, place, level))
                    if hp:
                        target["hp"] = hp
                key = (diff, name)
                if key in previous:
                    when, candidates = previous[key]
                    loc, lv, hp = choose(candidates, place, level)
                    target["history"] = {
                        "period": when,
                        "location": loc,
                        "level": lv,
                        "hp": hp,
                    }
                elif seen:
                    target["history"] = "seen" if name in seen else "new"
                rows.append([diff, name, place, level, target.get("hp")])
        # Commit in a second pass, never comparing two spawns in the same rotation.
        groups = defaultdict(list)
        for diff, name, place, level, hp in rows:
            seen.add(name)
            groups[diff, name].append((place, level, hp))
        for key, candidates in groups.items():
            previous[key] = (period, candidates)


def enrich(data, supplements=None):
    archive = json.loads(ARCHIVE.read_bytes())
    for series, rotations in (supplements or {}).items():
        archive.setdefault(series, {}).update(rotations)
    grouped = defaultdict(dict)
    for key, season in data.items():
        series, date = key.split("/")
        if date == "weekly":
            continue  # possible enemies, not an actual encounter
        if series == "matrix":
            cycle = (
                season.get("cycle")
                or (int(season["tabs"][0]["url"].split("/")[-1]) + 1) // 2
            )
            date = str(cycle).zfill(5)
        grouped[series][date] = season
    for series, periods in grouped.items():
        annotate(series, periods, archive.get(series, {}))
