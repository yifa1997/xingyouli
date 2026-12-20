"""Refresh version budgets and preview dates from public Bilibili official posts."""

import argparse
import datetime as dt
import json
import re
from pathlib import Path
from urllib.parse import urlencode
from urllib.request import Request

from codes import STREAMS, collect_stream
from sync import CN, OUT, fetch
from updates import publish

ACCOUNTS = {"ww": "1955897084", "ys": "401742377", "sp": "3546879304403742"}
API = "https://api.bilibili.com/x/polymer/web-dynamic/v1/"
VERSION = re.compile(r"(?<!\d)(\d{1,2}\.\d{1,2})\s*版本")
RESOURCE = re.compile("活动|福利|资讯|奖励|日历|维护|前瞻|签到")
REWARD = re.compile("主要奖励|活动奖励|奖励内容|奖励一览|发放内容|补偿内容")
CONDITIONAL = re.compile("累计.{0,8}(?:唤取|祈愿|抽取|充值)|付费|礼包|购买|抽奖|转发|限量|概率")
SEPARATOR = re.compile(r"[\s·・、，。！：:《》「」『』【】—_\-]+")


def api(path, mid, **params):
    url = API + path + "?" + urlencode(params)
    response = fetch(Request(url, headers={
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36",
        "Referer": f"https://space.bilibili.com/{mid}/dynamic",
        "Accept": "application/json, text/plain, */*",
    }))
    if response.get("code") != 0:
        raise ValueError(f"Bilibili {response.get('code')}: {response.get('message')}")
    return response["data"]


def day(value):
    return dt.date.fromisoformat(value)


def next_version(version):
    major, minor = version.split(".")
    return f"{major}.{int(minor) + 1}"


def cycles(start, end, anchor, period):
    index = ((start - day(anchor)).days + period - 1) // period
    first = day(anchor) + dt.timedelta(days=index * period)
    return max(0, ((end - first).days + period - 1) // period)


def projected_rows(game, start, end):
    weeks = cycles(start, end, "2026-12-14", 7)
    if game == "ww":
        tower = cycles(start, end, "2026-12-07", 28)
        wastes = cycles(start, end, "2026-11-23", 28)
        return [
            [f"周度游历 · {weeks} 周", 160 * weeks],
            [f"逆境深塔 {tower} 期与冥歌海墟 {wastes} 期", 800 * (tower + wastes)],
            ["终焉矩阵 · 阶段奖励", 400],
            ["版本维护补偿", 300], ["下版本前瞻兑换码", 300],
            ["商店兑换 · 参考上期", 0, 7, 7, 7],
            ["免费电台 · 参考上期", 0, 0, 0, 5],
            ["签到奖励 · 参考上期", 0, 5, 0, 5],
            ["未公布活动奖励 · 参考上期", 2400],
        ]
    if game == "ys":
        dates = (start + dt.timedelta(days=i) for i in range((end - start).days))
        challenge = sum(1000 if d.day == 1 else 800 if d.day == 16 else 0 for d in dates)
        return [
            ["深境螺旋与幻想真境剧诗", challenge], ["幽境危战", 450],
            ["版本维护与问题修复", 600], ["下版本前瞻兑换码", 300],
            ["星尘商店兑换", 0, 5, 0, 5], ["免费纪行", 60, 0, 0, 5],
            ["且试身手", 80], ["未公布活动奖励 · 参考上期", 1800],
        ]
    return [
        [f"希尔伯特旅馆 · {weeks} 周", weeks * 50, 0, weeks],
        ["头脑风暴 · 周期估算", 700 * cycles(start, end, "2027-01-11", 14)],
        ["侦探行令免费档", 0, 0, 0, 5],
    ]


def project(game, previous):
    start = day(previous["end"])
    end = start + (day(previous["end"]) - day(previous["start"]))
    rows = projected_rows(game, start, end)
    return {
        "v": next_version(previous["v"]), "start": str(start), "end": str(end),
        "daily": previous["daily"], "partial": True, "isForecast": True,
        "dateStatus": "forecast", "rows": rows,
        "evidence": {r[0]: {"status": "forecast"} for r in rows},
        "note": "起止日期按相邻版本周期推算，常规收入按全勤和满奖励计算。未公布的地图、任务及特别福利尚未计入，活动奖励会随官宣逐步替换。",
        "sources": previous.get("sources", [])[:1],
        "basedOn": previous["v"],
    }


def ensure_forecasts(data, today):
    for game, plan in data["games"].items():
        versions = plan["versions"]
        latest = versions[-1]
        if not latest.get("isForecast") or day(latest["start"]) <= today:
            versions.append(project(game, latest))
            latest = versions[-1]
        if game in ("ww", "ys") and (not plan.get("forecast") or plan["forecast"][0] != latest["v"]):
            # The existing games' preview cadence is approximately 11–12 days before the update.
            date = day(latest["start"]) - dt.timedelta(days=11 if game == "ww" else 12)
            plan["forecast"] = [latest["v"], f"{date}T{'19' if game == 'ww' else '20'}:00", "根据暂估的下版本更新时间推算。"]


def clean_name(value):
    return SEPARATOR.sub("", value).replace("活动预告", "").replace("活动说明", "")


def amounts(text, units):
    values = []
    for unit in units:
        word = re.escape(unit)
        matches = re.findall(rf"{word}\s*[×xX*：:]?\s*(\d[\d,，]*)|(?<!\d)(\d[\d,，]*)\s*(?:个|枚|张)?\s*{word}", text)
        numbers = {int((a or b).replace(",", "").replace("，", "")) for a, b in matches}
        if len(numbers) > 1:
            return None
        number = next(iter(numbers), 0)
        if number > (50000 if unit == units[0] else 100):
            return None
        values.append(number)
    return values if any(values) else None


def title_for(text):
    lines = [line.strip() for line in text.splitlines() if line.strip() and not line.lstrip().startswith("#")]
    return lines[0][:100] if lines else "官号动态"


def parse_text(text, units):
    """Only accept quantities explicitly paired with a named activity and reward section."""
    text = re.split(r"[—─]{5,}|下载游戏：", text)[0]
    title = title_for(text)
    overview = bool(re.search("版本资讯|活动一览|活动日历|版本活动|前瞻", title))
    rows = []
    name = None if overview else re.sub(r"^《[^》]+》\s*", "", title).split("|")[-1].strip()
    in_rewards = False
    for raw in text.splitlines():
        line = raw.strip()
        if not line or line.startswith("#"):
            continue
        heading = re.fullmatch(r"(?:活动名称\s*[：:]\s*|[【「])(.{2,45}?)[】」]?", line)
        if heading and not REWARD.search(line):
            name, in_rewards = heading[1].strip(), False
            continue
        if REWARD.search(line):
            in_rewards = True
        elif re.search("活动时间|活动说明|活动条件|开放条件|参与条件", line):
            in_rewards = False
        if not in_rewards or not name or CONDITIONAL.search(name + " " + line):
            continue
        reward = amounts(line, units)
        if reward:
            if rows and rows[-1][0] == name:
                old = rows[-1][1:]
                if any(a and b and a != b for a, b in zip(old, reward)):
                    return []
                rows[-1] = [name, *[max(a, b) for a, b in zip(old, reward)]]
            else:
                rows.append([name, *reward])
    if CONDITIONAL.search(title) or (not overview and CONDITIONAL.search(text)):
        return []
    return rows


def version_dates(text, version):
    compact = re.sub(r"\s+", "", text)
    pattern = re.compile(r"(20\d{2})[年./-](\d{1,2})[月./-](\d{1,2})日?(?:更新后|版本更新后|上线)[~～至—-](20\d{2})[年./-](\d{1,2})[月./-](\d{1,2})日?(?:更新维护前|维护前|更新前)")
    if version + "版本" not in compact and version + "版本资讯" not in compact:
        return None
    match = pattern.search(compact)
    if match:
        fields = list(map(int, match.groups()))
        try:
            start, end = dt.date(*fields[:3]), dt.date(*fields[3:])
            if 14 <= (end - start).days <= 84:
                return str(start), str(end)
        except ValueError:
            pass
    return None


def merge_rows(version, rows, source):
    evidence = version.setdefault("evidence", {})
    for row in rows:
        name = row[0]
        key = clean_name(name)
        if not key or len(key) > 70:
            continue
        matched = next((i for i, old in enumerate(version["rows"]) if clean_name(old[0]) == key), None)
        if matched is not None:
            old_name = version["rows"][matched][0]
            row[0] = old_name  # Preserve saved checkbox choices.
            version["rows"][matched] = row
        else:
            version["rows"].append(row)
        evidence[row[0]] = {"status": "official", "source": source}
    if rows:
        sources = version.setdefault("sources", [])
        if not any(s[1] == source for s in sources):
            sources.append(["官号动态", source])
        # Confirmed activity income replaces the overlapping allowance in the forecast.
        pool = next((r for r in version["rows"] if r[0] == "未公布活动奖励 · 参考上期"), None)
        if pool is not None:
            base = version.setdefault("activityAllowance", pool[1])
            confirmed = sum(r[1] for r in version["rows"] if evidence.get(r[0], {}).get("status") == "official" and not re.search("维护|矩阵|商店|电台|纪行|行令|前瞻|深塔|海墟|螺旋|剧诗|旅馆|头脑风暴", r[0]))
            pool[1] = max(0, base - confirmed)


def detail(mid, post_id):
    item = api("detail", mid, id=post_id)["item"]
    author = item["modules"]["module_author"]
    if str(author["mid"]) != mid:
        raise ValueError("Post author does not match official account")
    dynamic = item["modules"]["module_dynamic"]
    major = dynamic.get("major") or {}
    images = (major.get("draw") or {}).get("items", [])
    opus = major.get("opus") or {}
    images += opus.get("pics", [])
    return int(author["pub_ts"]), images


def scan_game(data, game, today, allow_ocr):
    mid = ACCOUNTS[game]
    plan = data["games"][game]
    seen = data.setdefault("processed", {}).setdefault(game, {})
    pending = data.setdefault("pending", {}).setdefault(game, [])
    posts = api("opus/feed/space", mid, host_mid=mid)["items"]
    print(game, "official posts", len(posts), flush=True)
    # Process older posts first so a newer correction wins.
    for post in reversed(posts):
        post_id = str(post.get("opus_id", ""))
        text = post.get("content") or ""
        if not post_id.isdigit() or post_id in seen or not RESOURCE.search(text):
            continue
        title = title_for(text)
        match = VERSION.search(text)
        version = next((v for v in plan["versions"] if match and v["v"] == match[1]), None)
        if version is None and not match and REWARD.search(text):
            version = next((v for v in plan["versions"] if day(v["start"]) <= today < day(v["end"])), None)
        stream = "前瞻" in title and re.search("通讯|节目|直播", title)
        relevant = version is not None and day(version["end"]) >= today and (
            REWARD.search(text) or re.search("版本资讯|活动日历|活动一览|活动预告|福利|更新维护", title))
        if not stream and not relevant:
            continue
        source = f"https://www.bilibili.com/opus/{post_id}"
        try:
            posted, images = detail(mid, post_id)
            if stream:
                collect_stream(game, title, text, posted, source)
            if not relevant:
                seen[post_id] = {"status": "stream", "source": source}
                continue
            units = [plan["currency"], *plan["tickets"]]
            rows = parse_text(text, units)
            dates = version_dates(text, version["v"])
            image_pending = False
            if images and not rows and allow_ocr and not CONDITIONAL.search(title):
                from plan_ocr import analyze
                image_rows, image_dates, image_pending = analyze(images, game, units, version["v"])
                rows += image_rows
                dates = dates or image_dates
            elif images and not rows:
                image_pending = True
            if dates:
                version.update(start=dates[0], end=dates[1], dateStatus="official", isForecast=False)
            merge_rows(version, rows, source)
            if rows or dates or image_pending:
                seen[post_id] = {"status": "pending" if image_pending else "parsed", "source": source, "version": version["v"]}
                if image_pending:
                    pending.append({"version": version["v"], "title": title, "source": source})
                print(game, version["v"], post_id, len(rows), "pending" if image_pending else "parsed", flush=True)
            else:
                seen[post_id] = {"status": "no-resources", "source": source}
        except Exception as exc:  # noqa: BLE001 - keep processing independent posts
            print(game, post_id, str(exc)[:180], flush=True)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--offline", action="store_true", help="Only advance the next-version forecasts")
    parser.add_argument("--no-ocr", action="store_true", help="Only parse publicly available text")
    parser.add_argument("--file", type=Path, default=OUT / "plans.json")
    args = parser.parse_args()
    data = json.loads(args.file.read_text(encoding="utf8"))
    original = json.dumps(data, ensure_ascii=False, sort_keys=True)
    today = dt.datetime.now(CN).date()
    ensure_forecasts(data, today)
    STREAMS.update(data.get("streams", {}))
    if not args.offline:
        for game in ACCOUNTS:
            try:
                scan_game(data, game, today, not args.no_ocr)
            except Exception as exc:  # noqa: BLE001 - preserve other games on failure
                print(game, "scan failed:", str(exc)[:180], flush=True)
    data["streams"] = STREAMS
    ensure_forecasts(data, today)
    if json.dumps(data, ensure_ascii=False, sort_keys=True) != original:
        temp = args.file.with_suffix(".tmp")
        temp.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf8")
        if args.file.resolve() == (OUT / "plans.json").resolve():
            publish(temp, args.file)
        else:
            temp.replace(args.file)
        print("Version plans updated", flush=True)
    else:
        print("No version plan changes", flush=True)


if __name__ == "__main__":
    main()
