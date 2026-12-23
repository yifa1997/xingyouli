"""CN challenge windows. Keep dated announcements separate from calendar rules."""

import datetime as dt

from guides import challenge_guide

CN = dt.timezone(dt.timedelta(hours=8))
WW = "https://www.taptap.cn/moment/877270234329779173"
MATRIX = "https://www.taptap.cn/moment/883310811454376488"
YS = "https://ys.mihoyo.com/main/news/detail/168367"
SP = "https://tinystatic.happyelements.cn/official/image/20261211/0d4e54be4e5d4acba2549ded2e69f33e.png"
HOTEL = "https://silverpalace.life/zh-hans/database/hotel/"
WAR = "https://buffget.com/zh-CN/news/genshin-impact-7-3-new-returning-players-snezhnaya-deadlines-free-wishes-january-5"


def at(date, hour=4):
    return int(
        dt.datetime.fromisoformat(date).replace(hour=hour, tzinfo=CN).timestamp()
    )


def challenges(now):
    now = int(now)
    events = []

    def add(
        game,
        key,
        name,
        sub,
        start,
        stop,
        reward,
        duration,
        source,
        notes,
        reset=True,
        forecast=False,
        uncertain=False,
        end_estimated=False,
    ):
        if stop <= now - 60 * 86400 or start > now + 65 * 86400:
            return
        row = {
            "id": f"{game}-{key}-{start}",
            "game": game,
            "kind": "challenge",
            "series": key,
            "name": name,
            "sub": sub,
            "start": start,
            "end": stop - 1,
            "reward": reward,
            "duration": duration,
            "source": source,
            "notes": notes,
            "reset": reset,
            "forecast": forecast,
            "uncertain": uncertain,
        }
        if end_estimated:
            row["endEstimated"] = True
        guide = challenge_guide(game, key, sub)
        if guide:
            row["guide"] = guide
        events.append(row)

    for key, name, start, days, sub, reward, duration in [
        (
            "tower",
            "逆境深塔",
            "2026-12-07",
            28,
            "深境区",
            "星声 ×800 · 深境记录 ×840",
            "20–35 分钟",
        ),
        ("wastes", "冥歌海墟", "2026-11-23", 28, "再生海域", "星声 ×800", "15–30 分钟"),
        (
            "hotel",
            "希尔伯特旅馆",
            "2026-12-14",
            7,
            "每周报酬",
            "反应釜晶体 ×50 · 解谜弹 ×1",
            "15–30 分钟",
        ),
    ]:
        weekly = key == "hotel"
        base = at(start, 10 if weekly else 4)
        period = days * 86400
        anchor = at(start)
        index = max(0 if weekly else -2, (now - 60 * 86400 - anchor) // period)
        while anchor + period * index <= now + 65 * 86400:
            a = anchor + index * period
            add(
                "sp" if weekly else "ww",
                key,
                name,
                sub,
                max(a, base) if weekly else a,
                a + period,
                reward,
                duration,
                HOTEL if weekly else WW,
                "每周一 04:00 重置周功绩报酬，奖励按达到 3,000 周功绩计算。"
                if weekly
                else "每四周的周一 04:00 刷新，与另一项挑战错开两周。奖励按本期满额计算。",
                forecast=not weekly and index != 0,
            )
            index += 1

    for key, name, day, reward, duration in [
        ("theater", "幻想真境剧诗", 1, "原石 ×1,000", "35–60 分钟"),
        ("abyss", "深境螺旋", 16, "原石 ×800", "20–40 分钟"),
    ]:
        date = dt.datetime.fromtimestamp(now, CN)
        for delta in range(-3, 4):

            def month(i, date=date, day=day):
                y, m = divmod(date.month - 1 + i, 12)
                return int(
                    dt.datetime(date.year + y, m + 1, day, 4, tzinfo=CN).timestamp()
                )

            add(
                "ys",
                key,
                name,
                "每月轮换",
                month(delta),
                month(delta + 1),
                reward,
                duration,
                YS,
                f"每月 {day} 日 04:00 刷新。奖励为周期挑战满额，不含一次性奖励。",
                forecast=month(delta + 1) > at("2027-01-16"),
            )

    add(
        "ww",
        "matrix",
        "终焉矩阵",
        "第二周期 · 险境强袭",
        at("2026-07-17"),
        at("2026-12-22"),
        "周期累计星声 ×3,300",
        "30–60 分钟",
        "https://mc.kurogames.com/main/news/detail/5779",
        "第二周期在 4.0 版本维护前结束。",
        reset=False,
    )
    add(
        "ww",
        "matrix",
        "终焉矩阵",
        "第三周期 · 心明魇灭",
        at("2026-12-29"),
        at("2027-02-02"),
        "第一阶段星声 ×400",
        "30–60 分钟",
        MATRIX,
        "第三周期覆盖 4.0 至 4.4 版本。第一阶段在 4.1 维护前结束，截止时间按 4.0 版本长度暂估。阶段奖励按累计击败的敌人波次领取。",
        reset=False,
        end_estimated=True,
    )
    add(
        "ys",
        "war",
        "幽境危战",
        "7.3 版本",
        at("2026-12-23", 10),
        at("2027-01-26"),
        "原石 ×450",
        "20–45 分钟",
        WAR,
        "本期挑战按版本活动日程开放，下一期待公告。",
        reset=False,
    )
    dates = ["2026-12-14", "2027-01-11", "2027-01-25", "2027-02-08", "2027-02-22"]
    for i, sub in enumerate(["第一期", "第二期", "认知清扫", "海潮效应"]):
        add(
            "sp",
            "brainstorm",
            "头脑风暴",
            sub,
            at(dates[i], 4 if i else 10),
            at(dates[i + 1]),
            "满星反应釜晶体 ×700",
            "25–45 分钟",
            SP,
            "假想实验中的周期挑战，需要两支队伍。版本日历已列至 2 月 8 日。刷新时刻暂按国服日切估算，奖励参考第一期 21 星。",
            forecast=i == 3,
            uncertain=True,
        )
    return events


def merge_challenges(rows, now):
    # Give dated notices precedence, including when the cached notice is all we have.
    fixed = challenges(now)
    modes = {
        ("ww", "逆境深塔"): "tower",
        ("ww", "冥歌海墟"): "wastes",
        ("ww", "终焉矩阵"): "matrix",
        ("ys", "幽境危战"): "war",
        ("ys", "深境螺旋"): "abyss",
        ("ys", "幻想真境剧诗"): "theater",
        ("sp", "头脑风暴"): "brainstorm",
        ("sp", "希尔伯特旅馆"): "hotel",
    }
    keep = []
    for e in rows:
        if e.get("series") and not e.get("noticeId"):
            continue
        key = e.get("series")
        if e["kind"] == "event":
            key = next(
                (
                    v
                    for (game, name), v in modes.items()
                    if game == e["game"] and name in e["name"]
                ),
                None,
            )
        if not key:
            keep.append(e)
            continue
        match = min(
            (
                f
                for f in fixed
                if f["series"] == key
                and e["start"] <= f["end"]
                and e["end"] >= f["start"]
            ),
            key=lambda f: abs(f["start"] - e["start"]),
            default=None,
        )
        if match:
            fixed.remove(match)
        urls = {
            "ww": "https://mc.kurogames.com/main/news",
            "ys": "https://ys.mihoyo.com/main/news",
            "sp": "https://silverpalace.leyuansu.com/zh-cn/news",
        }
        row = {
            **(match or {}),
            **e,
            "kind": "challenge",
            "series": key,
            "noticeId": e.get("noticeId", e["id"]),
            "id": match["id"] if match else e["id"],
            "forecast": False,
            "uncertain": False,
            "reward": e.get("reward") or (match or {}).get("reward", ""),
            "notes": "本期时间来自国服活动公告。",
            "source": urls[e["game"]],
        }
        row.pop("endEstimated", None)
        keep.append(row)
    return keep + fixed
