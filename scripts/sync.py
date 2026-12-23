"""Build a static calendar from public CN announcements. No per-request backend."""

import datetime as dt
import hashlib
import html
import json
import re
import shutil
import subprocess
import sys
import time
import traceback
from pathlib import Path
from urllib.parse import urlsplit
from urllib.request import urlopen

from cycles import merge_challenges
from guides import (
    enrich_from_bilibili,
    extract_notice_guide,
    extract_overview_blurbs,
    norm,
)
from updates import publish

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "public/assets"
CN = dt.timezone(dt.timedelta(hours=8))
WW = "https://aki-gm-resources-back.aki-game.com/gamenotice/G152/76402e5b20be2c39f095a152090afddc/zh-Hans.json"
YS = "https://hk4e-api.mihoyo.com/common/hk4e_cn/announcement/api/getAnnContent?game=hk4e&game_biz=hk4e_cn&lang=zh-cn&bundle_id=hk4e_cn&platform=pc&region=cn_gf01&level=55&uid=100000000"
SP = "https://silverpalace.leyuansu.com/server/index.php/home/"
DATE = r"20\d\d[/年.-]\d{1,2}[/月.-]\d{1,2}日?\s*\d{1,2}:\d\d(?::\d\d)?"
VERSION = r"\d+\.\d+版本更新后|服务器开放后|公测开启后"
SPAN = re.compile(rf"({DATE}|{VERSION})\s*(?:~|～|至|—|-)\s*({DATE})")


def request(url):
    with urlopen(url, timeout=12) as response:
        data = response.read(8 * 1024**2 + 1)
        if len(data) > 8 * 1024**2:
            raise ValueError("oversized response")
        return data


def fetch(url):
    return json.loads(request(url))


def plain(value):
    return " ".join(re.sub("<[^>]*>", " ", html.unescape(value)).split())


def stamp(s, end=False):
    fields = list(map(int, re.findall(r"\d+", s)))
    if len(fields) == 5:
        fields.append(59 if end and fields[-1] == 59 else 0)
    return int(dt.datetime(*fields, tzinfo=CN).timestamp())


def reward_text(body):
    """Collect explicitly quantified rewards, avoiding shop costs and banner odds."""
    if "双倍奖励" in body:
        daily = re.search(r"每日可领取双倍奖励\s*(\d+)\s*次", body)
        return "挑战奖励 ×2" + ("，每天 " + daily[1] + " 次" if daily else "")
    section = re.search(
        r"(?:奖励内容|活动奖励|发放内容|更新维护补偿)[✦〓】\s：:]*([^✦〓◆【]{1,600})",
        body,
    )
    if not section:
        return ""
    text = section[1].split("活动时间")[0].split("购买")[0]
    quantities = {}
    for name, count in re.findall(
        r"(「[^」]{1,18}」|[\u4e00-\u9fff·・]{2,14})\s*[×*]\s*([\d,]+)", text
    ):
        name = re.sub(r"^(?:可获得|签到奖励|奖励为|以及|和)", "", name)
        if not name or not count.replace(",", "").isdigit():
            continue
        quantities[name] = quantities.get(name, 0) + int(count.replace(",", ""))
    return "、".join(f"{n} ×{v:,}" for n, v in quantities.items())


def record(game, key, kind, name, sub, url, span, versions, body, guide=None):
    a, b = span
    estimate = a in versions
    if not estimate and not re.fullmatch(DATE, a):
        return
    start = versions[a] if estimate else stamp(a)
    end = stamp(b, True)
    if not 0 < end - start < 366 * 86400:
        return
    if not str(key).isdigit():
        return
    row = {
        "id": game + "-" + str(key),
        "game": game,
        "kind": kind,
        "name": name.strip(),
        "sub": sub.strip(),
        "start": start,
        "end": end,
        "estimated": estimate,
        "reward": reward_text(body) if kind in {"double", "event", "gift"} else "",
        "url": url,
    }
    if guide:
        row["guide"] = guide
    return row


def wuwa():
    data = fetch(WW)
    versions = {"3.8版本更新后": stamp("2026/11/12 11:00")}
    blurbs = {}
    for n in data["game"]:
        tab_title = plain(n["tabTitle"])
        ver = re.search(r"(\d+\.\d+)版本", tab_title)
        match = SPAN.search(plain(n["content"]))
        if ver and match and "更新维护时间" in plain(n["content"]):
            versions[ver[1] + "版本更新后"] = stamp(match[2])
        if "内容说明" in tab_title:
            blurbs.update(extract_overview_blurbs(n["content"]))
    for n in data["recommend"] + data["game"] + data["activity"]:
        title, body = plain(n["tabTitle"]), plain(n["content"])
        match = SPAN.search(body)
        if not match or re.search("内容说明|已知问题|礼包|周边", title):
            continue
        label = re.match(r"[\[「【](.+?)[\]」】](.*)", title)
        name, sub = label.groups() if label else (title, "")
        if "更新维护预告" in title:
            name, sub, kind = (
                title.replace("《鸣潮》", "").replace("预告", ""),
                "预计维护时段",
                "event",
            )
        elif "忆旅唤取" in title:
            kind = "role" if "角色" in title else "weapon"
            sub = "自选" + ("角色" if kind == "role" else "武器") + " · 忆旅唤取"
        elif "唤取" in title:
            role = re.search(r"5星(角色|武器)「(.+?)」", body)
            if not role:
                continue
            kind = "role" if role[1] == "角色" else "weapon"
            if kind == "role":
                name, sub = role[2], name
            else:
                name, sub = role[2], "武器活动唤取"
        elif "双倍" in title:
            kind = "double"
        elif "签到" in title:
            kind = "gift"
        elif "服饰" in title:
            name, sub, kind = (
                "绯雪 · 月沉霜" if n["id"] == "50922" else name,
                "服饰限时特惠",
                "event",
            )
        elif re.search("逆境深塔|冥歌海墟|终焉矩阵", title):
            kind = "event"
        elif not label or "活动时间" not in body:
            continue
        else:
            kind = "event"
        guide = extract_notice_guide("ww", kind, name.strip(), n["content"])
        blurb = blurbs.get(norm(name))
        if blurb:
            existing = {
                norm(item)
                for sec in (guide or {}).get("sections", [])
                for item in sec.get("items", [])
            }
            if not guide:
                guide = {"summary": blurb}
            elif not guide.get("summary") and norm(blurb) not in existing:
                guide["summary"] = blurb
        yield record(
            "ww",
            n["id"],
            kind,
            name,
            sub,
            n["tabBanner"],
            match.groups(),
            versions,
            body,
            guide=guide,
        )


def genshin():
    rows = fetch(YS)["data"]["list"]
    versions = {"7.2版本更新后": stamp("2026/11/04 11:00")}
    for n in rows:
        ver = re.search(r"(\d+\.\d+)版本更新说明", n["title"])
        when = re.search(
            rf"〓更新时间〓\s*({DATE}).{{0,12}}预计(\d+)个小时", plain(n["content"])
        )
        if ver and when:
            versions[ver[1] + "版本更新后"] = stamp(when[1]) + int(when[2]) * 3600
    for n in rows:
        title, body = plain(n["title"]), plain(n["content"])
        label = re.match("「(.+?)」(.*)", title)
        if not label or re.search("更新说明|创作|赛季|礼包|装扮上|调研", title):
            continue
        match = SPAN.search(body)
        if not match:
            continue
        name, sub = label.groups()
        if "祈愿：" in title:
            kind = "weapon" if "神铸赋形" in title or "武器活动祈愿" in body else "role"
            up = re.findall("「(.*?)」", sub)
            if not up:
                continue
            name, sub = (
                " / ".join(re.split("[（(]", s.split("·")[-1])[0] for s in up),
                name,
            )
        else:
            kind = (
                "double"
                if "双倍" in title + body[:500]
                else "gift"
                if "签到" in title
                else "event"
            )
            sub = sub.replace("活动：", "").strip("：")
            if len(sub) > 14:
                sub = "限时奖励"
        guide = extract_notice_guide("ys", kind, name.strip(), n["content"])
        yield record(
            "ys",
            n["ann_id"],
            kind,
            name,
            sub,
            n["banner"],
            match.groups(),
            versions,
            body,
            guide=guide,
        )


def silver():
    versions = {
        k: stamp("2026/12/14 10:00")
        for k in ["服务器开放后", "公测开启后", "1.0版本更新后"]
    }
    for page in (1, 2):
        rows = fetch(SP + f"news_list?lang=zh-cn&page={page}&size=10")["data"]["list"]
        for item in rows:
            if item["category"] != "events" and item["id"] not in ("37", "50"):
                continue
            n = fetch(SP + "news_detail?lang=zh-cn&id=" + item["id"])["data"]
            title, body = n["title"], plain(n["content"])
            match = SPAN.search(body)
            name = re.sub("^「([^」]+)」.*", r"\1", title)
            kind, sub = "event", ""
            if n["id"] in ("37", "50"):
                times = re.findall(DATE, body)
                span, kind, sub = times[:2], "gift", "邮件发放资格截止"
            elif match:
                span = match.groups()
                role = re.search(r"限定5星(角色|动机)「(.+?)」", body)
                if role:
                    kind = "role" if role[1] == "角色" else "weapon"
                    name, sub = role[2], name
                elif "双倍" in title:
                    kind = "double"
                elif "签到" in title:
                    kind = "gift"
            else:
                continue
            guide = extract_notice_guide(
                "sp",
                kind,
                name.strip(),
                n["content"],
                official_url="https://silverpalace.leyuansu.com/zh-cn/news",
            )
            yield record(
                "sp",
                n["id"],
                kind,
                name,
                sub,
                n["cover"],
                span,
                versions,
                body,
                guide=guide,
            )


last_image = (None, None)


def encode(url, width, quality):
    if urlsplit(url).hostname not in {
        "tinystatic.happyelements.cn",
        "sdk-webstatic.mihoyo.com",
        "aki-gm-resources-back.aki-game.com",
        "webstatic.mihoyo.com",
    } or not url.startswith("https://"):
        raise ValueError("unexpected image host")
    key = hashlib.sha256(f"{url}/{width}/{quality}".encode()).hexdigest()[:18]
    dest = OUT / (key + ".webp")
    if not dest.exists():
        global last_image
        if last_image[0] != url:
            last_image = (url, request(url))
        data = last_image[1]
        temp = OUT / (key + ".tmp")
        if shutil.which("cwebp"):
            subprocess.run(
                [
                    "cwebp",
                    "-quiet",
                    "-resize",
                    str(width),
                    "0",
                    "-q",
                    str(quality),
                    "-m",
                    "3",
                    "-o",
                    str(temp),
                    "--",
                    "-",
                ],
                input=data,
                check=True,
                timeout=25,
            )
        else:
            subprocess.run(
                [
                    "node",
                    str(ROOT / "scripts/encode.cjs"),
                    str(width),
                    str(quality),
                    str(temp),
                ],
                input=data,
                check=True,
                timeout=25,
            )
        temp.replace(dest)
    return "assets/" + dest.name


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    file = OUT / "events.json"
    old = (
        json.loads(file.read_text(encoding="utf-8"))
        if file.exists()
        else {"events": [], "sync": {}}
    )
    saved = {
        e.get("noticeId", e["id"]): e
        for e in old["events"]
        if not e.get("series") or e.get("noticeId")
    }
    now = int(time.time())
    failed = []
    for game, loader in [("ww", wuwa), ("ys", genshin), ("sp", silver)]:
        try:
            rows = list(filter(None, loader()))
            if not rows:
                raise ValueError("no parseable dates")
            for row in rows:
                url = row.pop("url")
                try:
                    row["img"] = encode(url, 340, 72)
                    if row["kind"] == "role" and "忆旅" not in row["name"]:
                        row["hero"] = encode(url, 1540 if game == "ww" else 1080, 79)
                        row["mobile"] = encode(url, 872, 72)
                except (OSError, ValueError, subprocess.SubprocessError) as e:
                    print("image", row["id"], e, flush=True)
                    if row["id"] in saved and not row.get("img"):
                        for k in ["img", "hero", "mobile"]:
                            if k in saved[row["id"]]:
                                row[k] = saved[row["id"]][k]
                saved[row["id"]] = row
            old["sync"][game] = now
            print(game, len(rows), flush=True)
        except Exception:  # noqa: BLE001 - isolate upstream failures by game
            traceback.print_exc()
            failed.append(game)
    previous_events = list(old.get("events", []))
    old["events"] = merge_challenges(
        [e for e in saved.values() if e["end"] > now - 60 * 86400], now
    )
    enrich_from_bilibili(old["events"], previous_events=previous_events, fetch_fn=fetch)
    temp = OUT / "events.tmp"
    temp.write_text(
        json.dumps(old, ensure_ascii=False, separators=(",", ":")), encoding="utf-8"
    )
    publish(temp, file)
    used = {e.get(k) for e in old["events"] for k in ["img", "hero", "mobile"]}
    for path in OUT.glob("*.webp"):
        if "assets/" + path.name not in used and path.stat().st_mtime < now - 7 * 86400:
            path.unlink()
    return int(bool(failed))


if __name__ == "__main__":
    sys.exit(main())
