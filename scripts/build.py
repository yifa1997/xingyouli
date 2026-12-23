"""Build a clean static site, excluding caches and the official-post scan ledger."""

import argparse
import hashlib
import json
import re
from pathlib import Path

from hp_history import enrich

ROOT = Path(__file__).resolve().parents[1]
PUBLIC = ROOT / "public"
FILES = [
    "index.html",
    "app.js",
    "updates.js",
    "updates.css",
    "updates.json",
    "planner.js",
    "details.js",
    "details.css",
    "assets/stages-ww.json",
    "assets/stages-ys.json",
    "assets/stages-sp.json",
    "assets/roster-ww.json",
    "assets/roster-ys.json",
    "features.css",
    "style.css",
    "icons.svg",
    "materials.json",
    "LICENSE.txt",
    "assets/events.json",
    "assets/codes.json",
    "assets/plans.json",
]
HEADERS = """/*
  X-Content-Type-Options: nosniff
  Referrer-Policy: no-referrer
  Content-Security-Policy: default-src 'self'; img-src 'self'; style-src 'self' 'unsafe-inline'; base-uri 'none'; object-src 'none'; frame-ancestors 'none'
  Cache-Control: public, max-age=0, must-revalidate
/img/*
  ! Cache-Control
  Cache-Control: public, max-age=86400
"""


def stamp_assets(payload):
    """Append content hashes to CSS/JS tags in index.html to avoid stale CDN/browser cache."""
    index = payload["index.html"].decode("utf-8")

    def repl(match):
        attr, path = match.group(1), match.group(2)
        if path in payload:
            ver = hashlib.sha256(payload[path]).hexdigest()[:8]
            return f'{attr}="{path}?v={ver}"'
        return match.group(0)

    payload["index.html"] = re.sub(
        r'(href|src)="([a-zA-Z0-9_.-]+\.(?:css|js))"', repl, index
    ).encode("utf-8")


def build(dest):
    payload = {f: (PUBLIC / f).read_bytes() for f in FILES}
    log = PUBLIC / "assets/pulls.json"
    payload["assets/pulls.json"] = log.read_bytes() if log.exists() else b"[]"
    # Silver Palace rotations are maintained by hand, outside nanoka.py.
    sp = json.loads(payload["assets/stages-sp.json"])
    enrich(sp)
    payload["assets/stages-sp.json"] = json.dumps(sp, ensure_ascii=False, separators=(",", ":")).encode()
    events = json.loads(payload["assets/events.json"])
    codes = json.loads(payload["assets/codes.json"])
    plans = json.loads(payload["assets/plans.json"])
    # Only the sync job needs the ledger of scanned posts.
    plans.pop("processed", None)
    payload["assets/plans.json"] = json.dumps(plans, ensure_ascii=False, separators=(",", ":")).encode()
    if not events["events"] or not isinstance(codes["codes"], list):
        raise ValueError("Missing schedule or code list")
    if any(not plans["games"].get(game, {}).get("versions") for game in ("ww", "ys", "sp")):
        raise ValueError("Missing version resource plans")
    for event in events["events"]:
        for field in ("img", "hero", "mobile"):
            name = event.get(field)
            if not name:
                continue
            if not re.fullmatch(r"(?:assets/[a-zA-Z0-9_-]+\.webp|img/orbit\.svg)", name):
                raise ValueError("Invalid image path")
            payload[name] = (PUBLIC / name).read_bytes()
        guide = event.get("guide")
        if guide:
            url = (guide.get("source") or {}).get("url")
            if url and not url.startswith("https://"):
                raise ValueError("Invalid guide source URL")
    for name in ("mark", "ww", "ys", "sp", "orbit"):
        path = f"img/{name}.svg"
        payload[path] = (PUBLIC / path).read_bytes()
    for season in json.loads(payload["assets/stages-ww.json"]).values():
        for token in season.get("tokens", []):
            icon = token.get("icon")
            if icon and re.fullmatch(r"[0-9]+", icon):
                name = f"assets/tokens/{icon}.webp"
                payload[name] = (PUBLIC / name).read_bytes()
    payload["_headers"] = HEADERS.encode()
    payload["404.html"] = (
        '<!doctype html><meta charset="utf-8"><a href="/">返回星游日历</a>'.encode()
    )
    stamp_assets(payload)
    for path, data in payload.items():
        if path.endswith(".json"):
            json.loads(data)
    # Never mix a new release with unknown files or stale posters in an old one.
    dest.mkdir(parents=True, exist_ok=True)
    if any(dest.iterdir()):
        raise SystemExit(f"Choose an empty output directory: {dest}")
    for path, data in payload.items():
        target = dest / path
        target.parent.mkdir(exist_ok=True, parents=True)
        target.write_bytes(data)
    print(f"Built {len(payload)} public files in {dest}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, default=ROOT / "dist")
    build(parser.parse_args().output)
