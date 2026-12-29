#!/usr/bin/env python3
"""Fetch a reviewed Douyin media source; fail closed on unknown soundtrack/identity."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import tempfile
from urllib.parse import parse_qs, urlsplit

MAX_BYTES = 50 * 1024 * 1024

def validate(meta):
    vid = meta.get("video_id", "")
    if not isinstance(vid, str) or not re.fullmatch(r"[0-9]{15,22}", vid):
        raise ValueError("invalid video_id")
    if meta.get("page_url") != f"https://www.douyin.com/video/{vid}":
        raise ValueError("page URL and video ID must match")
    if meta.get("audio_review") not in ("nonmusical_original", "verified_video_only"):
        raise ValueError("unknown or protected soundtrack: stop before downloading")
    if not str(meta.get("audio_evidence", "")).strip():
        raise ValueError("record observed source audio evidence")
    if meta.get("purpose") not in ("private_visual_study", "authorized_production"):
        raise ValueError("state the purpose")
    if meta["purpose"] == "authorized_production" and not str(meta.get("rights_evidence", "")).strip():
        raise ValueError("production requires verified usage rights")
    if meta.get("source_method") not in ("browser_visible_player", "opencli_authorized_detail"):
        raise ValueError("unsupported source method")
    u = urlsplit(meta["media_url"])
    host = u.hostname or ""
    if (u.scheme != "https" or u.username or u.password or u.port not in (None, 443)
            or u.fragment or not (host in ("v3-dy-o.zjcdn.com", "v5-dy-ov-experiment.zjcdn.com")
                      or host == "douyinvod.com" or host.endswith(".douyinvod.com"))):
        raise ValueError("unsupported HTTPS media origin")
    q = parse_qs(u.query)
    if host.endswith(".zjcdn.com"):
        if "/video/tos/" not in u.path or q.get("__vid") != [vid] or q.get("mime_type") != ["video_mp4"]:
            raise ValueError("CDN source not bound to the reviewed video")
    elif q.get("__vid") is not None and q["__vid"] != [vid]:
        raise ValueError("video ID mismatch")
    expected = float(meta["duration_s"])
    if not 0 < expected <= 180:
        raise ValueError("duration outside supported short-video range")
    return expected

def download(meta, dest):
    expected = validate(meta)
    dest = Path(dest).resolve()
    if dest.suffix.lower() != ".mp4" or dest.exists():
        raise ValueError("select a new .mp4 output; never overwrite")
    dest.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="douyin-", dir=dest.parent) as tmp:
        stage = Path(tmp) / "media.part"
        # No cookies, credentials, redirect following, or security challenge bypass.
        proc = subprocess.run(["curl", "-fsS", "--proto", "=https", "--max-time", "90",
                               "--max-filesize", str(MAX_BYTES), "-o", str(stage), "--", meta["media_url"]],
                              stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)
        if proc.returncode:
            raise RuntimeError(f"download failed (curl exit {proc.returncode}); no retry or alternate route")
        if not stage.exists() or not 0 < stage.stat().st_size <= MAX_BYTES:
            raise ValueError("empty or oversized media")
        info = json.loads(subprocess.check_output(["ffprobe", "-v", "error", "-show_format",
                                                   "-show_streams", "-of", "json", str(stage)]))
        video = next((s for s in info["streams"] if s["codec_type"] == "video"), None)
        audio = [s for s in info["streams"] if s["codec_type"] == "audio"]
        if not video or "mp4" not in info["format"]["format_name"].split(","):
            raise ValueError("not valid MP4 video")
        if meta["audio_review"] == "verified_video_only" and audio:
            raise ValueError("unexpected audio stream; quarantine/delete staged bytes")
        duration = float(info["format"]["duration"])
        if abs(duration - expected) > max(0.5, expected * 0.02):
            raise ValueError("downloaded duration mismatches reviewed player")
        subprocess.run(["ffmpeg", "-v", "error", "-xerror", "-i", str(stage),
                        "-f", "null", "-"], check=True)
        sha = hashlib.sha256(stage.read_bytes()).hexdigest()
        size = stage.stat().st_size
        os.link(stage, dest)  # exclusive creation, same filesystem
        return {"ok": True, "video_id": meta["video_id"], "page_url": meta["page_url"],
                "purpose": meta["purpose"], "duration_s": duration, "bytes": size,
                "width": video["width"], "height": video["height"], "sha256": sha,
                "decode_exit": 0, "visual_review": "pending",
                "production_allowed": meta["purpose"] == "authorized_production"}

def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--source", required=True, help="private reviewed evidence JSON")
    p.add_argument("--output", required=True)
    p.add_argument("--check", action="store_true", help="validate inputs without network")
    a = p.parse_args()
    try:
        meta = json.loads(Path(a.source).read_text(encoding="utf-8"))
        validate(meta)
        print(json.dumps({"ok": True, "checked": True} if a.check else download(meta, a.output),
                         ensure_ascii=False))
        return 0
    except (ValueError, KeyError, TypeError, OSError, RuntimeError, subprocess.SubprocessError) as exc:
        # Avoid logging signed media URLs, including subprocess arguments.
        print(json.dumps({"ok": False, "error_type": type(exc).__name__,
                          "error": str(exc) if not isinstance(exc, subprocess.SubprocessError) else "media verification failed"},
                         ensure_ascii=False))
        return 1
if __name__ == "__main__":
    raise SystemExit(main())
