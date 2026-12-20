"""Collect public CN codes without logging into the games or submitting redemptions."""

import datetime as dt
import json
import re
import time
from urllib.parse import urlencode
from urllib.request import Request

from sync import CN, DATE, OUT, SP, fetch, plain, request, stamp
from updates import publish

GAMES = {"ww": "wuwa", "ys": "genshin", "sp": "silverpalace"}
NOW = int(time.time())
DAY = 86400
CODE = re.compile(r"[A-Za-z0-9_\-\u3400-\u9fff]{3,40}")
STREAMS = {}
STREAM_DATE = re.compile(
    r"(?:将于|定于|播出时间[：:]?|直播时间[：:]?|开播时间[：:]?)\s*"
    r"(?:(20\d{2})[年./-])?(\d{1,2})[月./-](\d{1,2})日?"
    r"(?:[（(][^()（）]{1,12}[）)])?\s*(晚上|晚|下午)?\s*(\d{1,2})[:：](\d{2})"
)


def collect_stream(game, title, body, posted, link):
    """Reuse official posts already fetched for codes. Pre-show video can start early."""
    if "前瞻" not in title or re.search("回顾|回放|总结|兑换码", title):
        return
    if not re.search("通讯|节目|直播", title):
        return
    version = re.search(r"(?<!\d)(\d{1,2}\.\d{1,2})\s*版本", title + " " + body[:100])
    posted = int(posted)
    published = dt.datetime.fromtimestamp(posted, CN)
    body = " ".join(body.split())
    for m in STREAM_DATE.finditer(body):
        if re.match(r".{0,6}(上线|更新|结束|截止|维护)", body[m.end() : m.end() + 20]):
            continue
        year, month, date, period, hour, minute = m.groups()
        y = (
            int(year)
            if year
            else published.year + int(published.month == 12 and int(month) == 1)
        )
        try:
            start = int(
                dt.datetime(
                    y,
                    int(month),
                    int(date),
                    int(hour) + (12 if period and int(hour) < 12 else 0),
                    int(minute),
                    tzinfo=CN,
                ).timestamp()
            )
        except ValueError:
            continue
        if not posted - 3600 <= start <= posted + 31 * DAY:
            continue
        prev = STREAMS.get(game, {})
        if posted >= prev.get("posted", 0):
            STREAMS[game] = {
                "start": start,
                "posted": posted,
                "version": version[1] if version else "",
                "link": link,
            }
        return


def community(game):
    link = "https://gachage.win/zh/" + GAMES[game] + "/codes/"
    data = request(
        Request(
            link,
            headers={
                "User-Agent": "StarCalendar/1.0 (+https://yifaup.cn/)"
            },
        )
    ).decode()
    region = data.split('data-panel="国服">', 1)[1].split("</section>", 1)[0]
    for row in region.split('class="card code-row')[1:]:
        code = re.search(r'data-code-row="([^"]+)"', row)
        until = re.search(r'data-expires="([^"]+)"', row)
        end = int(dt.datetime.fromisoformat(until[1]).timestamp()) if until else 0
        if not code or ("is-expired" in row[:55] and not end):
            continue
        preview = re.search(r"(\d+\.\d+)\s*前瞻", plain(row))
        tag = preview[1] + " 前瞻" if preview else "礼包码"
        if code[1] == "SILVERPALACE1214":
            tag = "公测前瞻"
        yield code[1], end, tag, link, "社区收录"


def expires(body):
    m = re.search(rf"(?:有效期|兑换码|礼包码).{{0,55}}?({DATE})", body)
    return stamp(m[1], True) if m else 0


def genshin():
    uid = "75276539"
    base = "https://api-takumi.mihoyo.com/event/miyolive/"
    r = fetch(
        Request(
            "https://bbs-api.miyoushe.com/post/wapi/userPost?uid=" + uid + "&size=50",
            headers={"Referer": "https://www.miyoushe.com/"},
        )
    )
    posts = [v["post"] for v in r["data"]["list"] if str(v["post"]["uid"]) == uid]
    acts = []
    for p in posts:
        if "前瞻" in p["subject"]:
            collect_stream(
                "ys",
                p["subject"],
                p["content"],
                p["created_at"],
                "https://www.miyoushe.com/ys/article/" + str(p["post_id"]),
            )
            acts.extend(re.findall(r"act_id=(\w+)", json.dumps(p)))
    if not acts:
        home = fetch(
            Request(
                "https://bbs-api.mihoyo.com/apihub/api/home/new?gids=2",
                headers={"x-rpc-client_type": "2"},
            )
        )
        for n in home["data"]["navigator"]:
            if "兑换码" in n["name"]:
                acts.extend(re.findall(r"act_id=(\w+)", json.dumps(n)))
    for act in list(dict.fromkeys(acts))[:2]:

        def live(path, act=act):
            return fetch(Request(base + path, headers={"x-rpc-act_id": act}))["data"]

        info = live("index")
        if str(info["streamer"]["aid"]) != uid:
            continue
        meta = info["live"]
        ver = re.search(r"\d+\.\d+", meta["title"])
        if not ver or "前瞻" not in meta["title"]:
            continue
        matched = next(
            (
                p
                for p in posts
                if ver[0] in p["subject"]
                and "兑换码" in p["content"]
                and "前瞻" in p["subject"]
            ),
            None,
        )
        end = expires(matched["content"]) if matched else 0
        link = (
            "https://www.miyoushe.com/ys/article/" + matched["post_id"]
            if matched
            else "https://webstatic.mihoyo.com/bbs/event/live/index.html?act_id=" + act
        )
        if not end and NOW - stamp(meta["start"]) > 4 * DAY:
            continue
        for item in live(
            "refreshCode?" + urlencode({"version": meta["code_ver"], "time": NOW})
        )["code_list"]:
            if item.get("code") and int(item.get("to_get_time") or 0) <= NOW:
                yield item["code"].strip(), end, ver[0] + " 前瞻", link, "米游社"


def extract(body):
    if not re.search("兑换码|礼包码|礼品码", body):
        return []
    return re.findall(r"(?<![A-Za-z0-9])[A-Z][A-Z0-9]{5,31}(?![A-Za-z0-9])", body)


def wuwa():
    def kuro(path, **params):
        req = Request(
            "https://api.kurobbs.com/forum/" + path,
            data=urlencode(params).encode(),
            headers={
                "source": "android",
                "devCode": "star-calendar",
                "version": "2.2.0",
            },
        )
        return fetch(req)["data"]

    posts = kuro(
        "search/v2/post", keyword="前瞻通讯预告", gameId=3, pageIndex=1, pageSize=20
    )["postList"]
    for p in sorted(posts, key=lambda n: int(n["createTimestamp"]), reverse=True):
        if str(p["userId"]) != "10012001" or "前瞻" not in p["postTitle"]:
            continue
        if int(p["createTimestamp"]) // 1000 < NOW - 18 * DAY:
            continue
        ident = p["postId"]
        data = kuro(
            "getPostDetail",
            postId=ident,
            showOrderType=2,
            isOnlyPublisher=1,
            pageIndex=1,
            pageSize=20,
        )
        groups = [data["postDetail"]["postContent"]] + [
            n["commentContent"]
            for n in data.get("comment", [])
            if str(n.get("userId")) == "10012001"
        ]
        collect_stream(
            "ww",
            plain(p["postTitle"]),
            " ".join(v.get("content", "") for v in groups[0] if isinstance(v, dict)),
            int(p["createTimestamp"]) // 1000,
            "https://www.kurobbs.com/mc/post/" + ident,
        )
        for group in groups:
            body = " ".join(v.get("content", "") for v in group if isinstance(v, dict))
            for code in extract(body):
                yield (
                    code,
                    expires(body),
                    "前瞻兑换码",
                    "https://www.kurobbs.com/mc/post/" + ident,
                    "库街区",
                )


def silver():
    for n in fetch(SP + "news_list?lang=zh-cn&page=1&size=10")["data"]["list"]:
        if not re.search("前瞻|兑换码|礼包码|特别节目|福利", n["title"] + n["desc"]):
            continue
        if int(n["show_time"]) < NOW - 14 * DAY:
            continue
        body = plain(
            fetch(SP + "news_detail?lang=zh-cn&id=" + n["id"])["data"]["content"]
        )
        collect_stream(
            "sp",
            n["title"],
            body,
            n["show_time"],
            "https://silverpalace.leyuansu.com/zh-cn/news",
        )
        for code in extract(body):
            yield (
                code,
                expires(body),
                "前瞻兑换码" if "前瞻" in n["title"] else "礼包码",
                "https://silverpalace.leyuansu.com/zh-cn/news",
                "游戏官网",
            )


def main():
    OUT.mkdir(exist_ok=True, parents=True)
    file = OUT / "codes.json"
    old = (
        json.loads(file.read_text(encoding="utf8"))
        if file.exists()
        else {"codes": [], "sync": {}}
    )
    STREAMS.update(old.get("streams", {}))
    old["streams"] = STREAMS
    saved = {(row["game"], row["code"].upper()): row for row in old["codes"]}
    for game, official in [("ww", wuwa), ("sp", silver), ("ys", genshin)]:
        for fn in [lambda g=game: community(g), official]:
            try:
                rows = list(fn())
                print(game, fn.__name__, len(rows), flush=True)
                for code, end, tag, link, source in rows:
                    if not CODE.fullmatch(code) or code in (
                        "SILVERPALACE",
                        "WUTHERINGWAVES",
                    ):
                        continue
                    key = (game, code.upper())
                    prev = saved.get(key, {})
                    if source == "社区收录" and prev.get("official"):
                        continue
                    if "前瞻" in tag and not end and prev.get("end"):
                        end = prev["end"]
                    saved[key] = {
                        "game": game,
                        "code": code,
                        "end": end,
                        "tag": tag,
                        "link": link,
                        "source": source,
                        "official": source != "社区收录",
                        "first": prev.get("first", NOW),
                        "seen": NOW,
                    }
                if rows:
                    old["sync"][game] = NOW
            except Exception as exc:  # noqa: BLE001 - keep previous data if one source is down
                print(game, fn.__name__, str(exc)[:140], flush=True)
    old["codes"] = [
        r
        for r in saved.values()
        if (
            r["end"] >= NOW - 45 * DAY
            if r["end"]
            else r["seen"] > NOW - 7 * DAY
            and ("前瞻" not in r["tag"] or r["first"] > NOW - 3 * DAY)
        )
    ]
    tmp = OUT / "codes.tmp"
    tmp.write_text(
        json.dumps(old, ensure_ascii=False, separators=(",", ":")), encoding="utf8"
    )
    publish(tmp, file)


if __name__ == "__main__":
    main()
