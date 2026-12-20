"""Build local, versioned snapshots from Nanoka's public Chinese game data."""

import argparse
import json
import os
import re
import time
import traceback
from pathlib import Path
from urllib.request import Request, urlopen

from encounters import rotations
from hp_archive import theater_rows, war_rows
from hp_history import enrich
from roster import catalog
from updates import publish

ROOT = Path(__file__).resolve().parents[1]
CACHE = Path(os.environ.get("CALENDAR_CACHE", ROOT / ".work" / "nanoka"))
PUBLIC = ROOT / "public"
BASE = "https://static.nanoka.cc/"


def read(path):
    return json.loads(path.read_bytes())


def download(path, offline, refresh=False):
    if not re.fullmatch(r"[\w.+/-]+\.json", path) or ".." in path:
        raise ValueError(path)
    file = CACHE / path
    if file.exists() and (offline or not refresh):
        return read(file)
    if offline:
        raise FileNotFoundError(path)
    file.parent.mkdir(exist_ok=True, parents=True)
    for delay in (0.25, 2, 5):
        time.sleep(delay)
        try:
            req = Request(
                (
                    "https://json.alioth.wiki/data/gi/ch/"
                    + path.removeprefix("alioth/")
                    if path.startswith("alioth/")
                    else BASE + path
                ),
                headers={
                    "User-Agent": "StarCalendar/1.0 (+https://yifaup.cn/)",
                    "Accept": "application/json",
                },
            )
            with urlopen(req, timeout=25) as r:
                raw = r.read(16 * 1024**2)
            data = json.loads(raw)
            if not data:
                raise ValueError(path)
            tmp = file.with_suffix(".tmp")
            tmp.write_bytes(raw)
            tmp.replace(file)
            return data
        except (OSError, ValueError):
            if delay == 5:
                raise


class Database:
    def __init__(self, game, versions, offline):
        self.game = game
        self.live = versions["live"]
        self.latest = versions["latest"]
        self.offline = offline

    def get(self, path, version=None):
        return download(f"{self.game}/{version or self.live}/{path}.json", self.offline)


def token_icons(data, offline):
    folder = PUBLIC / "assets" / "tokens"
    folder.mkdir(exist_ok=True)
    for season in data.values():
        for token in season.get("tokens", []):
            icon = token.get("icon")
            if not icon or not re.fullmatch(r"[0-9]+", icon):
                continue
            file = folder / (icon + ".webp")
            if file.exists():
                continue
            if not offline:
                url = (
                    BASE
                    + f"assets/ww/UIResources/Common/Image/IconMowing/T_IconMowing_{icon}.webp"
                )
                try:
                    time.sleep(0.25)
                    req = Request(
                        url,
                        headers={
                            "User-Agent": "StarCalendar/1.0 (+https://yifaup.cn/)"
                        },
                    )
                    with urlopen(req, timeout=12) as response:
                        image = response.read(512 * 1024)
                    if (
                        image[:4] == b"RIFF"
                        and image[8:12] == b"WEBP"
                        and int.from_bytes(image[4:8], "little") + 8 == len(image)
                    ):
                        tmp = file.with_suffix(".tmp")
                        tmp.write_bytes(image)
                        tmp.replace(file)
                        continue
                except OSError as exc:
                    print("Token icon", icon, exc)
            token.pop("icon", None)


def boss_hp(db, rotations):
    # Supplemental HP is optional. Do not reuse another date, difficulty or form.
    sources = {
        "theater": ("theater", 2, "rolecombat", theater_rows),
        "war": ("stygian", 5269000, "leyline", war_rows),
    }
    result = {}
    for key, season in rotations.items():
        series, date = key.split("/")
        if series not in sources:
            continue
        source, offset, kind, parse = sources[series]
        ident = int(season["url"].split("/")[-1])
        try:
            data = db.get(f"zh/{kind}/{ident}")
            extra = download(f"alioth/{source}/{ident - offset}.json", db.offline)
            rows = list(parse(data, extra))
            if any(row[-1] for row in rows):
                result.setdefault(series, {})[date] = {"rows": rows}
        except (OSError, LookupError, ValueError, TypeError, AttributeError) as exc:
            print("Optional boss HP unavailable", key, exc)
    return result


def rebuild(db, key, group, if_changed):
    stem = ("roster-" if group == "roster" else "stages-") + key
    dest = PUBLIC / "assets" / (stem + ".json")
    stamp = CACHE / (stem + ".version")
    versions = [db.live, db.latest] if db.game == "ww" else [db.live]
    if not all(
        re.fullmatch(r"[0-9]+(?:\.[0-9]+){1,3}(?:[+-]\d+)?", v) for v in versions
    ):
        raise ValueError(versions)
    if if_changed and dest.exists() and stamp.exists() and read(stamp) == versions:
        print(stem, "unchanged", versions)
        return
    if group == "roster":
        data = catalog(db, read(PUBLIC / "materials.json")[key])
        if dest.exists():
            old = read(dest)
            if any(len(data[k]) < len(old[k]) * 0.95 for k in ("roles", "weapons")):
                raise ValueError("Incomplete catalog")
    else:
        data = rotations(db)
        supplements = boss_hp(db, data) if key == "ys" else {}
        if key == "ww":
            token_icons(data, db.offline)
        if dest.exists():
            # Keep past encounters if they have disappeared from a newer game release.
            data = {**read(dest), **data}
        enrich(data, supplements)
    content = json.dumps(
        data, ensure_ascii=False, separators=(",", ":"), allow_nan=False
    )
    tmp = dest.with_suffix(".tmp")
    tmp.write_text(content, encoding="utf-8")
    publish(tmp, dest)
    stamp.write_text(json.dumps(versions), encoding="utf-8")
    print(stem, len(data.get("roles", data)), "records", len(content.encode()), "bytes")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--offline", action="store_true", help="Use only versioned local cache"
    )
    parser.add_argument("--only", choices=["roster", "encounters"])
    parser.add_argument(
        "--if-changed",
        action="store_true",
        help="Skip data files built for these versions",
    )
    args = parser.parse_args()
    manifest = download("manifest.json", args.offline, refresh=True)
    failed = False
    for key, game in [("ww", "ww"), ("ys", "gi")]:
        db = Database(game, manifest[game], args.offline)
        for group in ("encounters", "roster"):
            if args.only and group != args.only:
                continue
            try:
                rebuild(db, key, group, args.if_changed)
            except (OSError, ValueError, LookupError, TypeError, AttributeError):
                failed = True
                traceback.print_exc()
    return int(failed)


if __name__ == "__main__":
    raise SystemExit(main())
