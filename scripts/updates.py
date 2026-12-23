"""Record user-visible changes to the calendar's public snapshots, not poll timestamps."""

import datetime as dt
import json
import os
import sys
from contextlib import contextmanager
from uuid import uuid4

CN = dt.timezone(dt.timedelta(hours=8))
GAMES = {"ww": "鸣潮", "ys": "原神", "sp": "白银之城"}
TITLES = {"events": "活动排期", "codes": "兑换码", "plans": "版本抽数"}


def rows(source, data, game):
    if source == "plans":
        versions = data.get("games", {}).get(game, {}).get("versions", [])
        return {v["v"]: v for v in versions}
    result = {}
    for row in data.get(source, []):
        if row["game"] != game:
            continue
        if source == "events":
            result[row["id"]] = {
                k: v for k, v in row.items() if k not in ("img", "hero", "mobile")
            }
        else:
            result[row["code"].upper()] = {
                k: v for k, v in row.items() if k not in ("first", "seen")
            }
    return result


def summarize_entries(source, before, after):
    for game, name in GAMES.items():
        old, new = rows(source, before, game), rows(source, after, game)
        parts = []
        target_ids = []
        target_version = ""
        has_more = False
        for added, action in [(True, "新增"), (False, "更新")]:
            changed = [
                v for k, v in new.items() if (k not in old) == added and old.get(k) != v
            ]
            if not changed:
                continue
            if source == "events":
                names = [
                    v["name"] + ("（预估）" if v.get("forecast") else "")
                    for v in changed
                ]
                for v in changed[:3]:
                    if v.get("id") and v["id"] not in target_ids:
                        target_ids.append(v["id"])
            elif source == "codes":
                names = [v["code"] for v in changed]
            else:
                names = [
                    v["v"] + ("（预估）" if v.get("isForecast") else "")
                    for v in changed
                ]
                if not target_version and changed:
                    target_version = changed[0]["v"]
            if len(names) > 3:
                has_more = True
            examples = "、".join(dict.fromkeys(names[:3]))
            parts.append(
                f"{action} {len(changed)} 条：{examples}"
                + ("等" if len(names) > 3 else "")
            )
        # Retention cleanups and internal scan metadata are not announcements.
        if parts:
            if source == "events":
                target = {"kind": "event", "game": game, "ids": target_ids[:3]}
                if has_more:
                    target["more"] = True
            elif source == "codes":
                target = {"kind": "codes", "game": game}
            else:
                target = {"kind": "pulls", "game": game}
                if target_version:
                    target["version"] = target_version
            yield {
                "title": name + TITLES[source] + "更新",
                "body": "；".join(parts) + "。",
                "target": target,
            }
        stream = after.get("streams", {}).get(game)
        previous = before.get("streams", {}).get(game, {})
        if stream and any(
            stream.get(k) != previous.get(k) for k in ("start", "version")
        ):
            when = dt.datetime.fromtimestamp(stream["start"], CN).strftime(
                "%Y/%m/%d %H:%M"
            )
            version = stream.get("version", "")
            yield {
                "title": f"{name} {version} 前瞻时间更新",
                "body": f"官方预告开播时间：{when}（北京时间）。",
                "target": {"kind": "stream", "game": game},
            }


def summarize(source, before, after):
    for item in summarize_entries(source, before, after):
        yield item["title"], item["body"]


def entries(source, before, after):
    if source in TITLES:
        yield from summarize_entries(source, before, after)
        return
    group, game = source.split("-")
    if group == "roster" and before != after:
        yield {
            "title": GAMES[game] + "养成资料更新",
            "body": f"现收录 {len(after['roles'])} 条角色资料、{len(after['weapons'])} 件武器。",
            "target": {"kind": "materials", "game": game},
        }
    if group == "stages":
        count = sum(before.get(k) != v for k, v in after.items())
        if count:
            yield {
                "title": GAMES[game] + "高难关卡资料更新",
                "body": f"本次更新 {count} 期关卡资料，可在对应期次的详情中查看。",
                "target": {"kind": "events", "game": game, "filterKind": "challenge"},
            }


def changes(source, before, after):
    for item in entries(source, before, after):
        yield item["title"], item["body"]


@contextmanager
def locked(folder):
    # The independent timers can finish at the same time. Lock a stable file,
    # not the JSON inode that is replaced on each write.
    with (folder / ".pulls.lock").open("a+b") as handle:
        if os.name == "nt":
            import msvcrt

            msvcrt.locking(handle.fileno(), msvcrt.LK_LOCK, 1)
        else:
            import fcntl

            fcntl.flock(handle, fcntl.LOCK_EX)
        yield


def publish(temp, dest):
    """Commit the data first. A broken notification log must not stop a sync."""
    previous = dest.read_bytes() if dest.exists() else b"{}"
    temp.replace(dest)
    try:
        updates = list(
            entries(dest.stem, json.loads(previous), json.loads(dest.read_bytes()))
        )
        if not updates:
            return
        at = dt.datetime.now(CN).isoformat(timespec="seconds")
        batch = [
            {
                "id": uuid4().hex,
                "at": at,
                "type": "data",
                "title": item["title"],
                "body": item["body"],
                **({"target": item["target"]} if item.get("target") else {}),
            }
            for item in updates
        ]
        log = dest.with_name("pulls.json")
        with locked(dest.parent):
            history = json.loads(log.read_bytes()) if log.exists() else []
            pending = log.with_suffix(".tmp")
            pending.write_text(
                json.dumps((batch + history)[:100], ensure_ascii=False), encoding="utf8"
            )
            pending.replace(log)
    except (OSError, ValueError, LookupError, TypeError, AttributeError) as exc:
        print(f"Cannot log updates for {dest.name}: {exc}", file=sys.stderr)
