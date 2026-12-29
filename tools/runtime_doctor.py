#!/usr/bin/env python3
"""Read-only local diagnostics; no account inspection or browser launch."""
import argparse
import json
from pathlib import Path
import shutil
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[1]

def executable(name, override=None):
    if override:
        p = Path(override).expanduser()
        return str(p.resolve()) if p.is_file() else None
    return shutil.which(name)

def probe(name, args, override=None):
    location = executable(name, override)
    if not location:
        return {"present": False, "usable": False, "version": None}
    try:
        p = subprocess.run([location, *args], capture_output=True, text=True, timeout=12)
        # Do not expose arbitrary stderr, filesystem path, credentials, or environment.
        line = (p.stdout or "").strip().splitlines()
        return {"present": True, "usable": p.returncode == 0,
                "version": line[0][:160] if p.returncode == 0 and line else None}
    except (OSError, subprocess.TimeoutExpired):
        return {"present": True, "usable": False, "version": None}

def report(mode, opencli_path=None):
    items = {
        "python": {"present": True, "usable": sys.version_info >= (3,10),
                   "version": ".".join(map(str,sys.version_info[:3]))},
        "curl": probe("curl", ["--version"]),
        "ffprobe": probe("ffprobe", ["-version"]),
        "ffmpeg": probe("ffmpeg", ["-version"]),
        "node": probe("node", ["--version"]),
        "npm": probe("npm", ["--version"]),
        "opencli": probe("opencli", ["--version"], opencli_path),
    }
    files = {p: (ROOT / p).is_file() for p in (
        "factory.py", "host_bridge.py", "media_qc.py", "material_download.py",
        "skill/blacklight-video-factory/SKILL.md", "docs/operations/douyin-local.md",
        "adapters/opencli/README.md", "config.example.json")}
    required = ["python"] if mode == "offline" else ["python","curl","ffprobe","ffmpeg"]
    if mode == "opencli":
        required += ["node","opencli"]
    return {
        "mode": mode, "local_requirements_ok": all(items[x]["usable"] for x in required) and all(files.values()),
        "required": required, "local": items, "required_files": files,
        "browser_session": "host_must_verify",
        "merchant_account": "host_must_verify",
        "opencli_browser_bridge": "not_checked",
        "yingxu_connector_and_model": "host_must_verify",
        "publish_permission": "not_granted_by_doctor",
        "paid_or_public_actions": False,
    }

def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--mode", choices=("offline","native","opencli"), default="native")
    p.add_argument("--opencli-path")
    a = p.parse_args()
    result = report(a.mode, a.opencli_path)
    print(json.dumps(result, ensure_ascii=False, indent=2))
    return 0 if result["local_requirements_ok"] else 1

if __name__ == "__main__":
    raise SystemExit(main())
