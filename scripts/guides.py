"""Extract structured gameplay guides from official notices and Bilibili dynamics."""

import html
import re
from urllib.parse import urlencode, urlsplit
from urllib.request import Request

ACCOUNTS = {"ww": "1955897084", "ys": "401742377", "sp": "3546879304403742"}
BILI_API = "https://api.bilibili.com/x/polymer/web-dynamic/v1/"
DATE_RE = re.compile(r"20\d\d[/年.-]\d{1,2}[/月.-]\d{1,2}日?\s*\d{1,2}:\d\d(?::\d\d)?")
HTML_TAG_RE = re.compile(r"<(?:/?[a-zA-Z][a-zA-Z0-9_-]*(?:\s+[^<>]*)?/?|!--[\s\S]*?--)>")
MHY_TIME_TAG_RE = re.compile(r"</?t(?:\s+[^<>]*)?>")
NORM_RE = re.compile(r"[\s·・•、，。！？：:《》「」『』【】\[\]()（）<>—_\-～~“”\"'‘’]+")
CYCLE_ORDINAL_RE = re.compile(r"第([一二三四五六七八九十\d]+)(?:挑战)?周?期")

HEADING_PATTERNS = [
    re.compile(r"^[✦◆◇★☆▍■]+\s*【?([^✦◆◇★☆▍■【】〓]{2,22})】?\s*[✦◆◇★☆]*$"),
    re.compile(r"^〓\s*([^〓]{2,22})\s*〓$"),
    re.compile(r"^【([^【】]{2,22})】$"),
]

TIME_HEADINGS = re.compile(
    r"^(?:活动时间|开放时间|开启时间|上架时间|获取奖励时限|祈愿时间|更新维护时间|维护时间)$"
)
REQ_HEADINGS = re.compile(
    r"^(?:开放条件|参与条件|领取条件|发放条件|解锁条件|.*前置条件)$"
)
REWARD_ONLY_HEADINGS = re.compile(r"^(?:奖励内容|活动奖励|奖励一览)$")

BOILERPLATE_RE = re.compile(
    r"^(?:"
    r"亲爱的(?:漂泊者|旅行者|侦探)[：:,，]?|"
    r"欢迎回到白银城[！!]?|"
    r"活动期间，旅行者可以在(?:「神铸赋形」)?活动祈愿中获得更多.*|"
    r"不同地区的具体时间请以游戏内显示为准[。.]?|"
    r"※?\s*更多(?:活动|祈愿)?详细说明.*(?:游戏内|界面|页面).*(?:查看|查阅).*|"
    r"◇\s*更多详细说明.*(?:游戏内|界面|页面).*(?:查看|查阅).*|"
    r"※?\s*更多祈愿信息可点击祈愿界面.*|"
    r"[◆●-]?\s*完整概率、可获取内容.*(?:查看|查阅).*|"
    r"下载游戏[：:].*|"
    r"前往下载[：:].*|"
    r"点击(?:快捷)?(?:前往|参与).*|"
    r"网页链接|"
    r"[—─-]{4,}|"
    r"《(?:鸣潮|原神|白银之城).*》.*(?:已开启|即将开启|正式开启)[！!]?|"
    r"活动详情、参与规则可详见长图.*|"
    r"更多活动与联动产品信息详见下图.*|"
    r"🎁.*|"
    r"转发.{0,8}关注.*抽取.*"
    r")$"
)

EXCLUDED_POST_RE = re.compile(
    r"OST|原声|音乐总监|主题曲|单曲|OP——|互动抽奖|生日快乐|周边|预售|盲盒|"
    r"主题展|快闪|交通卡|授权专营店|创作激励|创作者激励|UP主激励|动画二创|"
    r"年度报告|表情包|开发组播报|档案回顾|角色PV|角色预告|展示视频|声优|"
    r"百屏共贺|联名|联动产品|痛车|QQ音乐|瑞幸|卡士|拯救者|雷蛇|万达|Apple|iPhone|"
    r"跨年晚会|最美的夜|线下|纪念站|纪念册|工作室信笺|充值问题修复|防沉迷|封禁"
)

RAFFLE_BODY_RE = re.compile(r"(?:转发.{0,8}关注|关注.{0,8}转发).{0,24}(?:抽取|抽选|送出)")
OVERVIEW_POST_RE = re.compile(
    r"(?:版本内容说明|版本.*更新说明|更新维护预告|进行版本更新维护|预下载现已开启|前瞻特别节目|前瞻通讯)"
)

ACTIVITY_SIGNAL_RE = re.compile(
    r"活动预告|活动说明|玩法说明|玩法介绍|活动规则|唤取|祈愿|剧目|独白|"
    r"签到|双倍|更新维护|挑战周期|限时|行令|电台|纪行|服饰|特惠|补给|见面礼|说明"
)

STRUCTURED_SIGNAL_RE = re.compile(
    r"✦|〓|◇【|【(?:领取规则|活动规则|奖励说明|任务说明|注意事项)】|"
    r"(?:活动说明|玩法说明|开放条件|参与条件|唤取说明|祈愿介绍|破幕说明|获取方式|奖励内容)"
)

CHALLENGE_GUIDES = {
    ("ww", "tower"): {
        "summary": "「逆境深塔」是分塔配队的周期性高难战斗挑战，深境区每 4 周周一 04:00 轮换更新。",
        "requirement": "联觉等级达到 15 级，并通关稳定区与实验区后解锁深境区。",
        "sections": [
            {
                "title": "玩法规则",
                "items": [
                    "深境区由「残响之塔」「回音之塔」（左右塔）与「深境之塔」（中塔）组成，各塔拥有独立的环境增益效果。",
                    "每名共鸣者拥有固定疲劳值，出战不同层数会消耗对应疲劳值，需要合理规划多支队伍。",
                    "按各层通关剩余时间评定星级（至多 3 星），累计星级领取当期星声与深境记录奖励。",
                ],
            }
        ],
    },
    ("ww", "wastes"): {
        "summary": "「冥歌海墟」是以多波次清怪与信物搭配为核心的周期挑战，再生海域每 4 周周一 04:00 轮换更新。",
        "requirement": "完成前置引导任务后解锁，与逆境深塔错开两周刷新。",
        "sections": [
            {
                "title": "玩法规则",
                "items": [
                    "挑战分为上下半场，需分别配置两支不重复的队伍，并在出战前为队伍搭配当期金色信物或常规信物。",
                    "在限定时间内连续击败多波敌人以累计积分，按总积分达到对应评级领取星声等周期奖励。",
                    "「无尽湍渊」不限信物使用次数，可根据敌方波次特点反复调整配队与信物组合。",
                ],
            }
        ],
    },
    ("ww", "matrix"): {
        "summary": "「终焉矩阵」是跨版本持续的高难多队轮战挑战，按阶段开放并更新回路增益与角色强化。",
        "requirement": "达到对应联觉等级后通过活动界面进入挑战。",
        "sections": [
            {
                "title": "玩法规则",
                "items": [
                    "挑战包含多个轮次与敌人波次，每期提供不同的回路增益与角色强化，需准备多支队伍分段迎战。",
                    "阶段奖励按累计击败的敌人波次与评分进度解锁，跨阶段推进可累计获取周期星声奖励。",
                ],
            }
        ],
    },
    ("ys", "abyss"): {
        "summary": "「深境螺旋」渊月螺旋（第 9–12 层）每月 16 日 04:00 重置，需配置两支队伍挑战上下半间。",
        "requirement": "冒险等阶≥20 级，通关深境回廊（第 1–8 层）后解锁渊月螺旋。",
        "sections": [
            {
                "title": "玩法规则",
                "items": [
                    "第 9–12 层每层共 3 间，每间分为上半与下半，需提前编组两支互不重复的四人队伍连续作战。",
                    "每期提供「渊月祝福」与各层专属地脉异常，合理利用当期祝福与元素克制可大幅降低通关难度。",
                    "依据剩余时间或守护目标血量评定星级，累计渊星可领取当期原石与摩拉等满额周期奖励。",
                ],
            }
        ],
    },
    ("ys", "theater"): {
        "summary": "「幻想真境剧诗」每月 1 日 04:00 轮换，围绕当期指定的三种元素组建大规模角色阵容完成多幕演出。",
        "requirement": "冒险等阶≥35 级并完成前置任务「没有故事的夜晚」后解锁。",
        "sections": [
            {
                "title": "玩法规则",
                "items": [
                    "每期限定 3 种元素，并提供固定的「开幕角色」（可试用）与「特邀角色」；同时支持借用好友的助演角色。",
                    "每位参演角色初始拥有 2 点耐力值，每参与一幕战斗消耗 1 点，需在关卡间隙通过「幻剧之花」招募待命角色或选取辉彩祝福。",
                    "依据所选模式（轻简/普通/困难/卓越）完成全部幕次与首领战，即可领取每期原石与演出奖励。",
                ],
            }
        ],
    },
    ("ys", "war"): {
        "summary": "「幽境危战」是按版本活动日程开放的紊乱地脉高难挑战，需要连续完成三场限时首领战斗。",
        "requirement": "冒险等阶≥20 级，且完成魔神任务序章·第三幕「巨龙与自由之歌」。",
        "sections": [
            {
                "title": "玩法规则",
                "items": [
                    "由简至难分为「普通」「进阶」「困难」「险恶」「无畏」「绝境」六个难度，进入后需连续完成三场限时战斗。",
                    "挑战中至多 16 位角色成为「赋光之人」并获得增益（绝境难度不生效）；完成高难度可一并领取较低难度奖励。",
                    "挑战开启前 10 天为「紊乱爆发期」，冒险等阶≥45 级在困难及以上难度通关后可消耗树脂刷取自选圣遗物并累计危战勋望。",
                ],
            }
        ],
    },
    ("sp", "hotel"): {
        "summary": "「希尔伯特旅馆」是每周轮换的探索战斗挑战，每周一 04:00 重置周功绩报酬。",
        "requirement": "推进主线解锁希尔伯特旅馆玩法后即可每周参与。",
        "sections": [
            {
                "title": "玩法规则",
                "items": [
                    "选择路线并挑战各房间遭遇的敌人，根据通关表现累计「周功绩」。",
                    "当周累计达到 3,000 周功绩即可领满反应釜晶体与解谜弹等每周报酬。",
                ],
            }
        ],
    },
    ("sp", "brainstorm"): {
        "summary": "「头脑风暴」是假想实验中的周期性双队高难挑战，按期次轮换主题词条与敌人阵容。",
        "requirement": "完成长期课题第 10 假说后解锁。",
        "sections": [
            {
                "title": "玩法规则",
                "items": [
                    "每期需准备两支队伍分别挑战对应假说关卡，合理应对每期独特的战场机制与环境效果。",
                    "依据各关卡通关剩余时间评定星级，累计星级领取当期反应釜晶体等周期奖励。",
                ],
            }
        ],
    },
}


def norm(text):
    return NORM_RE.sub("", text or "").lower()


def clean_line(text):
    text = re.sub(r"[\t\r\xa0]+", " ", text)
    text = re.sub(r" {2,}", " ", text)
    text = re.sub(r"(?<=[\u4e00-\u9fff」』】）)])\*(?=\d)", "×", text)
    return text.strip()


def strip_bullet(line):
    return re.sub(
        r"^(?:[-•●◆◇·・]|(?:\d+[.、](?!\d))|(?:[一二三四五六七八九十][、.]))\s*",
        "",
        line,
    ).strip()


def is_bullet_line(line):
    return bool(
        re.match(
            r"^(?:[-•●◆◇※]|(?:\d+[.、](?!\d))|(?:[①②③④⑤⑥⑦⑧⑨⑩][.、\s]?)|"
            r"第[一二三四五六七八九十\d]+[封天阶段]|[\u4e00-\u9fff]{2,8}[：:])",
            line,
        )
    )


def parse_heading(line):
    if len(line) > 28 or line.endswith(("。", "！", "!", "？", "?")) or "：" in line or ":" in line:
        return None
    for pat in HEADING_PATTERNS:
        m = pat.fullmatch(line)
        if m:
            title = m[1].strip()
            if title and not DATE_RE.search(title):
                return title
    return None


def _render_table(match):
    raw = match.group(0)
    rows = []
    for tr in re.findall(r"<tr\b[^>]*>([\s\S]*?)</tr>", raw, flags=re.I):
        cells = []
        for td in re.findall(r"<t[dh]\b[^>]*>([\s\S]*?)</t[dh]>", tr, flags=re.I):
            cell = HTML_TAG_RE.sub(" ", td)
            cell = MHY_TIME_TAG_RE.sub("", html.unescape(cell))
            cell = clean_line(cell)
            if cell:
                cells.append(cell)
        if cells:
            rows.append(cells)
    if not rows:
        return "\n"
    header_joined = " ".join(rows[0])
    # Skip Genshin banner summary tables (the bullet points below repeat them cleanly).
    if "祈愿时间" in header_joined or "概率提升角色" in header_joined or "概率提升武器" in header_joined:
        return "\n"
    if len(rows[0]) == 2 and len(rows) >= 2:
        h0, _ = rows[0]
        is_count = "次数" in h0
        out = []
        for row in rows[1:]:
            if len(row) != 2:
                continue
            k, v = row[0], row[1]
            if is_count and k.isdigit():
                out.append(f"__ROW__累计 {k} 次：{v}")
            else:
                out.append(f"__ROW__{k}：{v}")
        return "\n" + "\n".join(out) + "\n"
    return "\n"


def html_to_lines(raw_html):
    text = re.sub(r"<table\b[^>]*>[\s\S]*?</table>", _render_table, raw_html or "", flags=re.I)
    text = re.sub(r"<br\s*/?>", "\n", text, flags=re.I)
    text = re.sub(r"</(?:p|div|h[1-6]|li|tr|section|article)>", "\n", text, flags=re.I)
    text = HTML_TAG_RE.sub("", text)
    text = html.unescape(text)
    text = MHY_TIME_TAG_RE.sub("", text)
    lines = []
    for raw in text.splitlines():
        line = clean_line(raw)
        if line:
            lines.append(line)
    return lines


def _join_wrapped(lines):
    """Merge lines broken mid-sentence or continuation lines of a bullet."""
    merged = []
    for line in lines:
        if line.startswith("__ROW__"):
            merged.append(line)
            continue
        if BOILERPLATE_RE.match(line):
            continue
        if not merged or merged[-1].startswith("__ROW__") or is_bullet_line(line):
            merged.append(line)
            continue
        prev = merged[-1]
        # Never glue a new paragraph onto a key:value metadata line or standalone heading-like title.
        if re.match(r"^[\u4e00-\u9fff]{2,8}[：:]", prev) and not prev.startswith(("●", "◆", "-")):
            merged.append(line)
            continue
        if prev.endswith(("。", "！", "!", "？", "?", "…", "；", ";")):
            if prev.startswith(("●", "◆", "-")) and not line.startswith(("※", "注：")):
                merged[-1] = prev + line
            else:
                merged.append(line)
        elif prev.endswith(("：", ":")):
            merged.append(line)
        elif len(prev) <= 36 and not re.search(r"[，,、；;]", prev) and re.match(r"^[《「【\[]", line):
            merged.append(line)
        else:
            sep = " " if re.search(r"[A-Za-z0-9]$", prev) and re.match(r"^[A-Za-z0-9]", line) else ""
            merged[-1] = prev + sep + line
    return merged


def _strip_bili_chrome(text):
    text = re.split(
        r"\n\s*(?:[—─-]{5,}|下载游戏[：:]|🎁|互动抽奖|关注\s*并转发|转发(?:本贴|\+关注))",
        text or "",
    )[0]
    lines = []
    for raw in text.splitlines():
        line = clean_line(raw)
        if not line:
            continue
        if re.fullmatch(r"(?:#[^#]+#\s*)+(?:互动抽奖)?", line):
            continue
        lines.append(line)
    if lines and re.match(
        r"^(?:活动预告\s*[|｜]|[\[「【][^\]」】]+[\]」】].*(?:活动|唤取|祈愿|说明|预告|返场资讯)$|"
        r"《[^》]+》.*(?:返场资讯|活动说明|活动预告|版本资讯)$)",
        lines[0],
    ):
        lines = lines[1:]
    return lines


def extract_text_guide(lines, kind="event"):
    """Parse normalized lines into a compact, structured gameplay guide dict."""
    lead = []
    req_lines = []
    time_tips = []
    table_rows = []
    sections = []
    current_title = None
    current_lines = []

    def flush():
        nonlocal current_title, current_lines
        if current_title is None:
            lead.extend(current_lines)
        elif TIME_HEADINGS.match(current_title):
            for l in current_lines:
                cleaned = strip_bullet(l)
                if not cleaned or BOILERPLATE_RE.match(cleaned):
                    continue
                if re.search(r"关闭.*购买|爆发期|停止|截止购买|提前", cleaned):
                    time_tips.append(cleaned)
        elif REQ_HEADINGS.match(current_title):
            for l in current_lines:
                cleaned = strip_bullet(l)
                if cleaned and not BOILERPLATE_RE.match(cleaned):
                    req_lines.append(cleaned)
        elif REWARD_ONLY_HEADINGS.match(current_title):
            for l in current_lines:
                if l.startswith("__ROW__"):
                    table_rows.append(l[7:])
                elif l.startswith("※"):
                    cleaned = l.strip()
                    if not BOILERPLATE_RE.match(cleaned):
                        time_tips.append(cleaned)
        else:
            items = []
            for l in _join_wrapped(current_lines):
                if l.startswith("__ROW__"):
                    items.append(l[7:])
                    continue
                cleaned = l.strip()
                if not cleaned or BOILERPLATE_RE.match(cleaned):
                    continue
                m_req = re.match(r"^(?:发放条件|领取条件|参与条件|开放条件)[：:]\s*(.+)$", cleaned)
                if m_req:
                    req_lines.append(m_req[1].strip())
                    continue
                if re.match(r"^(?:发放时间|活动时间|开放时间)[：:]", cleaned):
                    continue
                if re.match(r"^(?:总计)?发放内容[：:]", cleaned):
                    continue
                if not cleaned.startswith("※"):
                    cleaned = strip_bullet(cleaned)
                if cleaned and not BOILERPLATE_RE.match(cleaned):
                    items.append(cleaned)
            if items:
                title = "活动说明" if current_title == "说明" else current_title
                sections.append({"title": title, "items": items})
        current_lines = []

    for line in lines:
        if line.startswith("__ROW__"):
            current_lines.append(line)
            continue
        heading = parse_heading(line)
        if heading:
            flush()
            current_title = heading
            continue
        current_lines.append(line)
    flush()

    lead_clean = [
        strip_bullet(l)
        for l in _join_wrapped(lead)
        if not l.startswith("__ROW__") and not BOILERPLATE_RE.match(l.strip())
    ]
    lead_clean = [l for l in lead_clean if l and not re.fullmatch(r"亲爱的.+", l)]
    if len(lead_clean) > 2:
        actionable = [l for l in lead_clean if re.search(r"活动|奖励|见面礼|邮件|参与|挑战|规则|开启|赠送|领取", l)]
        if actionable:
            lead_clean = actionable[:2]
    summary = " ".join(lead_clean[:2]).strip()
    if len(summary) > 220:
        summary = lead_clean[0][:220].rstrip("，、 ") + ("…" if len(lead_clean[0]) > 220 else "")

    if not summary and kind in ("role", "weapon"):
        for sec in sections:
            up_lines = [it for it in sec["items"] if "概率将大幅提升" in it or "概率提升" in it]
            if up_lines:
                summary = " ".join(up_lines[:2])
                sec["items"] = [it for it in sec["items"] if it not in up_lines[:2]]
                break
        sections = [sec for sec in sections if sec["items"]]

    if kind in ("role", "weapon"):
        kept = []
        for sec in sections:
            if sec["title"] in ("概率提升角色", "概率提升动机") and len(sec["items"]) == 1:
                if sec["items"][0] not in summary:
                    summary = (summary + " " + sec["items"][0]).strip() if summary else sec["items"][0]
            else:
                kept.append(sec)
        sections = kept

    if table_rows:
        table_title = "签到明细" if any(r.startswith("第") and "天：" in r for r in table_rows) else "累计奖励"
        if table_title == "签到明细":
            sections.append({"title": table_title, "items": [" · ".join(table_rows)]})
        else:
            sections.append({"title": table_title, "items": table_rows})

    if time_tips:
        note_sec = next((s for s in sections if s["title"] in ("注意事项", "特别说明")), None)
        if note_sec:
            for tip in time_tips:
                if norm(tip) not in {norm(i) for i in note_sec["items"]}:
                    note_sec["items"].insert(0, tip)
        else:
            sections.append({"title": "注意事项", "items": time_tips})

    priority = {
        "玩法说明": 0, "玩法介绍": 0, "活动玩法": 0, "活动规则": 1, "活动说明": 1,
        "任务说明": 2, "领取规则": 2, "获取方式": 2, "唤取说明": 2, "祈愿介绍": 2, "破幕说明": 2,
        "奖池说明": 3, "奖励说明": 4, "签到明细": 5, "累计奖励": 5, "特别说明": 6, "注意事项": 7,
    }
    sections.sort(key=lambda s: priority.get(s["title"], 3))

    # Avoid repeating the exact same sentence in summary and the first section item.
    if summary and sections:
        sum_norm = norm(summary)
        for sec in sections:
            sec["items"] = [it for it in sec["items"] if norm(it) != sum_norm]
        sections = [sec for sec in sections if sec["items"]]

    req_parts = [r.rstrip("。；;") for r in dict.fromkeys(req_lines) if r.strip()]
    requirement = "；".join(req_parts) + ("。" if req_parts and req_lines[-1].endswith("。") else "")
    if len(requirement) > 220:
        requirement = requirement[:218].rstrip("；， ") + "…"

    guide = {}
    if summary:
        guide["summary"] = summary
    if requirement:
        guide["requirement"] = requirement
    if sections:
        guide["sections"] = sections
    return guide


def extract_notice_guide(game, kind, name, raw_html, official_url="", source_label="官方公告"):
    lines = html_to_lines(raw_html)
    guide = extract_text_guide(lines, kind=kind)
    if not guide:
        return None
    if official_url and safe_https(official_url):
        guide["source"] = {"label": source_label, "url": official_url}
    return guide


def extract_overview_blurbs(raw_html):
    """Extract short activity descriptions from a version-content overview notice."""
    lines = html_to_lines(raw_html)
    blurbs = {}
    pat = re.compile(
        r"^[\[「【]([^\]」】]{2,30})[\]」】]\s*(?:休闲|战斗|区域探索|留影收集|限时探索委托|七日签到|限时签到|联动|挑战)?活动$"
    )
    i = 0
    while i < len(lines):
        m = pat.match(lines[i])
        if m:
            key = norm(m[1])
            desc = []
            j = i + 1
            while j < len(lines) and not lines[j].startswith(("✦", "〓", "●", "[", "「", "【")):
                desc.append(lines[j])
                j += 1
            text = " ".join(_join_wrapped(desc)).strip()
            if key and len(text) >= 12:
                blurbs[key] = text[:220]
            i = j
        else:
            i += 1
    return blurbs


def challenge_guide(game, series, sub=""):
    base = CHALLENGE_GUIDES.get((game, series))
    if not base:
        return None
    return {
        "summary": base["summary"],
        "requirement": base["requirement"],
        "sections": [{"title": s["title"], "items": list(s["items"])} for s in base["sections"]],
    }


def safe_https(url):
    try:
        parts = urlsplit(url)
        return parts.scheme == "https" and bool(parts.netloc)
    except ValueError:
        return False


def _merge_guides(primary, secondary, source=None, prefer_secondary_summary=False, merge_sections=True):
    """Merge secondary (e.g. official Bilibili dynamic) details into primary without duplication."""
    result = {}
    if primary:
        if primary.get("summary"):
            result["summary"] = primary["summary"]
        if primary.get("requirement"):
            result["requirement"] = primary["requirement"]
        if primary.get("sections"):
            result["sections"] = [
                {"title": s["title"], "items": list(s["items"])} for s in primary["sections"]
            ]
        if primary.get("source"):
            result["source"] = dict(primary["source"])

    if secondary:
        sec_summary = secondary.get("summary", "").strip()
        if sec_summary:
            if not result.get("summary"):
                result["summary"] = sec_summary
            elif prefer_secondary_summary and norm(sec_summary) not in norm(result["summary"]):
                if norm(result["summary"]) in norm(sec_summary):
                    result["summary"] = sec_summary
                else:
                    result["summary"] = sec_summary + " " + result["summary"]
        if secondary.get("requirement") and not result.get("requirement"):
            result["requirement"] = secondary["requirement"]

        if merge_sections or not result.get("sections"):
            existing_norms = {norm(result.get("summary", ""))}
            for sec in result.get("sections", []):
                for item in sec["items"]:
                    existing_norms.add(norm(item))

            extra_sections = []
            for sec in secondary.get("sections", []):
                fresh = []
                for item in sec["items"]:
                    key = norm(item)
                    if not key or key in existing_norms:
                        continue
                    if len(key) >= 12 and any(key in old or old in key for old in existing_norms if len(old) >= 12):
                        continue
                    existing_norms.add(key)
                    fresh.append(item)
                if fresh:
                    extra_sections.append({"title": sec["title"], "items": fresh})
            if extra_sections:
                result.setdefault("sections", []).extend(extra_sections)

    if source and safe_https(source.get("url", "")):
        result["source"] = source
    return result or None


def _bili_api(fetch_fn, path, mid, **params):
    url = BILI_API + path + "?" + urlencode(params)
    response = fetch_fn(
        Request(
            url,
            headers={
                "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36",
                "Referer": f"https://space.bilibili.com/{mid}/dynamic",
                "Accept": "application/json, text/plain, */*",
            },
        )
    )
    if response.get("code") != 0:
        raise ValueError(f"Bilibili {response.get('code')}: {response.get('message')}")
    return response["data"]


def _post_header(content):
    lines = [clean_line(l) for l in (content or "").splitlines() if clean_line(l)]
    non_tag = [l for l in lines if not re.fullmatch(r"(?:#[^#]+#\s*)+(?:互动抽奖)?", l)]
    return non_tag[:3]


def _post_title(content, opus_title=""):
    if opus_title:
        return clean_line(opus_title)[:60]
    header = _post_header(content)
    return header[0][:60] if header else "B站官方动态"


def _match_score(event, content):
    header_lines = _post_header(content)
    if not header_lines:
        return 0
    header = " ".join(header_lines)
    top_text = "\n".join((content or "").splitlines()[:4])
    if EXCLUDED_POST_RE.search(top_text) or RAFFLE_BODY_RE.search(content or ""):
        return 0
    if "维护" not in event.get("name", "") and OVERVIEW_POST_RE.search(header):
        return 0

    head_norm = norm(header)
    first_norm = norm(header_lines[0])
    name_norm = norm(event.get("name", ""))
    sub_norm = norm(event.get("sub", ""))
    kind = event.get("kind", "")

    if kind in ("role", "weapon"):
        is_gacha = bool(re.search(r"唤取|祈愿|剧目|独白|概率", header))
        if not is_gacha:
            return 0
        sub_hit = (
            len(sub_norm) >= 3
            and sub_norm not in ("武器活动唤取", "角色活动唤取")
            and sub_norm in head_norm
        )
        parts = [norm(p) for p in re.split(r"[/／、]", event.get("name", "")) if len(norm(p)) >= 2]
        name_hit = bool(parts) and all(p in head_norm for p in parts)
        if not (sub_hit or name_hit):
            return 0
        combined = bool(re.search(r"第一阶段|第二阶段|第一期|第二期|角色/武器", header_lines[0]))
        score = 30 if (sub_hit and name_hit) else 20
        if not combined:
            score += 15
        if STRUCTURED_SIGNAL_RE.search(content):
            score += 10
        return score

    if len(name_norm) < 2:
        return 0
    name_hit = name_norm in head_norm
    if not name_hit:
        for sep in ("・", "·", "：", ":"):
            if sep in event.get("name", ""):
                parts = [norm(p) for p in event["name"].split(sep) if p.strip()]
                if parts and len(parts[0]) >= 4 and parts[0] in head_norm:
                    name_hit = True
                    break
                if len(parts) >= 2 and len(parts[0]) >= 2 and len(parts[1]) >= 3 and all(p in head_norm for p in parts[:2]):
                    name_hit = True
                    break
    if not name_hit:
        return 0

    if event.get("series"):
        # Prevent attaching a cycle-specific post (e.g. 第三挑战周期) to a different cycle (第二周期).
        ev_ord = CYCLE_ORDINAL_RE.search(event.get("sub", ""))
        post_ord = CYCLE_ORDINAL_RE.search(content or "")
        if ev_ord and post_ord and ev_ord[1] != post_ord[1]:
            return 0
        cycle_sub = [norm(s) for s in re.split(r"[·・\s]+", event.get("sub", "")) if len(norm(s)) >= 3]
        if cycle_sub and any(s in norm(content) for s in cycle_sub):
            score = 40
        elif "挑战周期" in header or "活动" in header:
            score = 22
        else:
            return 0
    else:
        score = 30 if name_norm in first_norm else 20
        if re.search(r"DAY\s*\d+|第\d+天", header_lines[0], flags=re.I):
            score -= 10

    if ACTIVITY_SIGNAL_RE.search(header):
        score += 12
    if STRUCTURED_SIGNAL_RE.search(content):
        score += 10
    return score


def enrich_from_bilibili(events, previous_events=None, fetch_fn=None, pages=3):
    """Attach matching official Bilibili dynamics and extra gameplay details to events."""
    if fetch_fn is None:
        from sync import fetch as fetch_fn

    prev_by_id = {e["id"]: e for e in (previous_events or []) if isinstance(e, dict) and e.get("id")}

    for game, mid in ACCOUNTS.items():
        targets = [e for e in events if e.get("game") == game]
        if not targets:
            continue
        posts = []
        try:
            offset = ""
            for _ in range(pages):
                params = {"host_mid": mid}
                if offset:
                    params["offset"] = offset
                data = _bili_api(fetch_fn, "opus/feed/space", mid, **params)
                posts.extend(data.get("items") or [])
                offset = data.get("offset") or ""
                if not data.get("has_more") or not offset:
                    break
        except Exception as exc:  # noqa: BLE001 - isolate Bilibili failures per game
            print("bili-guide", game, str(exc)[:140], flush=True)
            for event in targets:
                prev_guide = (prev_by_id.get(event["id"]) or {}).get("guide")
                if prev_guide and (prev_guide.get("source") or {}).get("url", "").startswith(
                    "https://www.bilibili.com/opus/"
                ):
                    has_notice_sections = bool((event.get("guide") or {}).get("sections")) and not (
                        event.get("series") and not event.get("noticeId")
                    )
                    event["guide"] = _merge_guides(
                        event.get("guide"),
                        prev_guide,
                        source=prev_guide["source"],
                        prefer_secondary_summary=bool(event.get("series") and not event.get("noticeId")),
                        merge_sections=not has_notice_sections,
                    )
            continue

        detail_cache = {}

        def get_detail(post_id):
            if post_id not in detail_cache:
                item = _bili_api(fetch_fn, "detail", mid, id=post_id, features="itemOpusStyle")["item"]
                author = item["modules"]["module_author"]
                if str(author["mid"]) != mid:
                    raise ValueError("Official author mismatch")
                dyn = item["modules"]["module_dynamic"]
                major = dyn.get("major") or {}
                opus = major.get("opus") or {}
                draw = major.get("draw") or {}
                text = (opus.get("summary") or {}).get("text") or (dyn.get("desc") or {}).get("text") or ""
                pics = len(opus.get("pics") or []) + len(draw.get("items") or [])
                detail_cache[post_id] = {
                    "pub_ts": int(author["pub_ts"]),
                    "title": _post_title(text, opus.get("title") or ""),
                    "text": text,
                    "pics": pics,
                }
            return detail_cache[post_id]

        for event in targets:
            candidates = []
            for post in posts:
                post_id = str(post.get("opus_id") or "")
                content = post.get("content") or ""
                if not post_id.isdigit():
                    continue
                score = _match_score(event, content)
                if score > 0:
                    candidates.append((score, post_id, content))
            if not candidates:
                continue
            candidates.sort(key=lambda item: (-item[0], -int(item[1])))

            prev_guide = (prev_by_id.get(event["id"]) or {}).get("guide") or {}
            prev_source = prev_guide.get("source") or {}

            for _, post_id, _ in candidates[:3]:
                url = f"https://www.bilibili.com/opus/{post_id}"
                has_notice_sections = bool((event.get("guide") or {}).get("sections")) and not (
                    event.get("series") and not event.get("noticeId")
                )
                if prev_source.get("url") == url:
                    event["guide"] = _merge_guides(
                        event.get("guide"),
                        prev_guide,
                        source=prev_source,
                        prefer_secondary_summary=bool(event.get("series") and not event.get("noticeId")),
                        merge_sections=not has_notice_sections,
                    )
                    break
                try:
                    info = get_detail(post_id)
                except Exception as exc:  # noqa: BLE001 - try next candidate
                    print("bili-detail", game, post_id, str(exc)[:120], flush=True)
                    continue
                if RAFFLE_BODY_RE.search(info["text"]):
                    continue
                pub_ts = info["pub_ts"]
                if not (event["start"] - 28 * 86400 <= pub_ts <= event["end"] + 7 * 86400):
                    continue
                bili_lines = _strip_bili_chrome(info["text"])
                bili_guide = extract_text_guide(bili_lines, kind=event.get("kind", "event"))
                source = {"label": "B站官方动态", "url": url, "title": info["title"]}
                if info["pics"] > 0:
                    source["pics"] = info["pics"]
                event["guide"] = _merge_guides(
                    event.get("guide"),
                    bili_guide,
                    source=source,
                    prefer_secondary_summary=bool(event.get("series") and not event.get("noticeId")),
                    merge_sections=not has_notice_sections,
                )
                break
