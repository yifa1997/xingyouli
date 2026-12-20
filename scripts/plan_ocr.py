"""Read new official image announcements using bounded, local Tesseract OCR."""

import csv
import io
import re
import subprocess
import tempfile
from pathlib import Path
from urllib.parse import urlsplit
from urllib.request import Request, urlopen

from PIL import Image, ImageOps

from plans import CONDITIONAL, REWARD, parse_text, version_dates

Image.MAX_IMAGE_PIXELS = 32_000_000
MAX_BYTES = 28 * 1024 * 1024


def recognize(image, mode=11, language="chi_sim+eng", digits=False):
    buf = io.BytesIO()
    image.save(buf, format="PNG")
    cmd = ["tesseract", "stdin", "stdout", "-l", language, "--psm", str(mode)]
    if digits:
        cmd += ["-c", "tessedit_char_whitelist=0123456789"]
    result = subprocess.run(cmd + ["tsv"], input=buf.getvalue(), capture_output=True, check=True, timeout=50)
    lines = {}
    for word in csv.DictReader(io.StringIO(result.stdout.decode("utf8")), delimiter="\t"):
        text = word["text"].strip()
        if not text:
            continue
        key = tuple(word[k] for k in ("page_num", "block_num", "par_num", "line_num"))
        x, y, w, h = (int(word[k]) for k in ("left", "top", "width", "height"))
        lines.setdefault(key, []).append((text, x, y, x + w, y + h, float(word["conf"])))
    return [(
        "".join(w[0] for w in words), min(w[1] for w in words), min(w[2] for w in words),
        max(w[3] for w in words), max(w[4] for w in words), min(w[5] for w in words),
    ) for words in lines.values()]


def download(url, target):
    url = url.replace("http://", "https://", 1)
    host = urlsplit(url).hostname or ""
    if not host.endswith(".hdslb.com") or urlsplit(url).scheme != "https":
        raise ValueError("Unexpected image host")
    with urlopen(Request(url, headers={"User-Agent": "Mozilla/5.0", "Referer": "https://www.bilibili.com/"}), timeout=30) as response, target.open("wb") as out:
        size = 0
        while chunk := response.read(65536):
            size += len(chunk)
            if size > MAX_BYTES:
                raise ValueError("Announcement image too large")
            out.write(chunk)


def digit_from_icon(image, x, y, width):
    # In the official WW layout, the amount is white outlined text in the lower right of the icon.
    factor = width / 1080
    box = (max(0, int(x - 8 * factor)), max(0, int(y - 55 * factor)),
           min(image.width, int(x + 72 * factor)), min(image.height, int(y - 12 * factor)))
    if box[3] <= box[1]:
        return None
    crop = ImageOps.grayscale(image.crop(box))
    readings = []
    for threshold in (180, 205):
        binary = crop.point(lambda p: 0 if p > threshold else 255)
        binary = ImageOps.expand(binary.resize((binary.width * 3, binary.height * 3)), border=12, fill=255)
        lines = recognize(binary, mode=7, language="eng", digits=True)
        if len(lines) == 1 and lines[0][0].isdigit():
            readings.append((int(lines[0][0]), lines[0][5]))
    if len(readings) == 2 and readings[0][0] == readings[1][0] and max(r[1] for r in readings) >= 75:
        return readings[0][0]
    return None


def extract_ww_icons(image, lines, markers, units):
    """Recognize isolated reward grids only when activity name, label and quantity agree."""
    rows = []
    for marker in markers:
        _, _, top, _, bottom, confidence = marker
        if confidence < 75:
            continue
        # A large, left-aligned title precedes the illustration and its reward grid.
        headings = [line for line in lines if line[4] < top and top - line[4] < 2600 and
                    line[1] < image.width * .25 and (line[4] - line[2]) >= image.width * .04 and
                    line[5] >= 75 and 3 <= len(line[0]) <= 32 and
                    not re.search("版本|活动说明|活动时间|奖励|条件|鸣潮|周期持续|开放时间", line[0])]
        if not headings:
            continue
        heading = max(headings, key=lambda line: line[4])
        name = re.sub(r"(?:休闲活动|战斗活动|限时签到活动|七日签到活动|区域探索活动|留影收集活动|限时探索委托活动)$", "", heading[0])
        context = "".join(line[0] for line in lines if heading[2] <= line[2] < top)
        if CONDITIONAL.search(name + context):
            continue
        # Only read the label underneath the icon, never arbitrary numbers in the poster.
        factor = image.width / 1080
        labels = [line for line in lines if line[0] in units and line[5] >= 85 and
                  line[1] > image.width * .29 and top + 45 * factor < line[2] < bottom + 170 * factor]
        reward = [0] * len(units)
        valid = bool(labels)
        for label, left, y, right, _, _ in labels:
            value = digit_from_icon(image, (left + right) / 2, y, image.width)
            if not value or value > (50000 if label == units[0] else 100):
                valid = False
                break
            reward[units.index(label)] = value
        if valid and any(reward):
            rows.append([name, *reward])
    return rows


def read_image(image, game, units):
    lines, markers = [], []
    # Overlap ensures a reward label at a strip boundary is recognized at least once.
    for y in range(0, image.height, 1550):
        strip = image.crop((0, y, image.width, min(y + 1800, image.height))).convert("RGB")
        for text, left, top, right, bottom, conf in recognize(strip):
            if y and top < 120:
                continue
            lines.append((text, left, top + y, right, bottom + y, conf))
        if game == "ww":
            left = ImageOps.grayscale(strip.crop((0, 0, int(strip.width * .30), strip.height)))
            left = left.point(lambda p: 0 if p > 170 else 255)
            for text, x, top, right, bottom, conf in recognize(left):
                if (not y or top >= 120) and "主要奖励" in text:
                    markers.append((text, x, top + y, right, bottom + y, conf))
    lines.sort(key=lambda line: (line[2], line[1]))
    # Do not turn duplicate OCR detections in an overlapping strip into multiple rewards.
    unique = []
    for line in lines:
        if not any(old[0] == line[0] and abs(old[2] - line[2]) < 25 for old in unique[-15:]):
            unique.append(line)
    rows = extract_ww_icons(image, unique, markers, units) if game == "ww" else []
    return "\n".join(line[0] for line in unique if line[5] >= 70), rows, len(markers)


def analyze(images, game, units, version):
    rows, dates = [], None
    pending = False
    with tempfile.TemporaryDirectory(prefix="calendar-ocr-") as folder:
        for index, item in enumerate(images[:8]):
            url = item.get("src") or item.get("url")
            if not url:
                pending = True
                continue
            # Narrow, tall or moderately sized cards can be processed without loading a poster wall.
            target = Path(folder) / f"{index}.image"
            try:
                download(url, target)
                with Image.open(target) as image:
                    text, icon_rows, markers = read_image(image, game, units)
                    dates = dates or version_dates(text, version)
                    parsed = parse_text(text, units)
                    rows.extend(parsed or icon_rows)
                    # OCR can miss decorative text and icons. The public plan retains a review link
                    # whenever a resource image was not fully resolved.
                    if markers > len(icon_rows) or (REWARD.search(text) and not parsed and not icon_rows):
                        pending = True
                    if not parsed and not icon_rows and any(unit in text for unit in units):
                        pending = True
            except (OSError, ValueError, subprocess.SubprocessError) as exc:
                print("OCR image", index, str(exc)[:150], flush=True)
                pending = True
            finally:
                target.unlink(missing_ok=True)
    if not rows:
        pending = True
    return rows, dates, pending
