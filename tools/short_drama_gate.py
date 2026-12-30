#!/usr/bin/env python3
"""Read-only evidence gate for a completed short-drama production or cover edit.

Does not select goods, generate, publish, or infer permission. Reports human
checks separately from technical checks. Keep receipts in a private workdir.
"""
import argparse
import json
import math
import re
import sys

SHA256 = re.compile(r"^[0-9a-f]{64}$")
EXACT_ID = re.compile(r"^[0-9]{10,25}$")
PUBLIC = re.compile(r"^https://www\.douyin\.com/video/([0-9]{10,25})/?$")

def validate(r):
    errors = []
    def need(condition, message):
        if not condition:
            errors.append(message)
    def section(name):
        v = r.get(name)
        if not isinstance(v, dict):
            errors.append(name + " missing or invalid")
            return {}
        return v
    product, final, cover, publication = [section(s) for s in
        ("product", "final", "cover", "publication")]
    pid = product.get("id")
    need(isinstance(pid, str) and EXACT_ID.fullmatch(pid), "exact SKU must be a decimal string")
    need(product.get("live_verified") is True, "stock/price/terms must be verified live")
    need(product.get("official_image_verified") is True, "official product image not verified")
    for name in ("sha256",):
        v = final.get(name)
        need(isinstance(v, str) and SHA256.fullmatch(v), "final SHA256 missing")
    need(final.get("decode") == "pass", "full media decode required")
    need(final.get("width") == 1080 and final.get("height") == 1920, "final must be 1080x1920")
    for k in ("visual_continuity", "lip_sync", "subtitle_audio", "commerce_facts", "tail_card_readable"):
        need(final.get(k) is True, "human review missing or failed: " + k)
    try:
        v, a, t, f = [float(final[k]) for k in ("video_seconds", "audio_seconds", "tail_seconds", "fps")]
        need(all(math.isfinite(n) for n in (v,a,t,f)) and v > 0 and a > 0 and f > 0 and abs(v-a) <= max(0.08, 1/f), "A/V stream duration mismatch")
        need(t >= 2.6 and t <= v, "tail card needs at least 2.6 seconds")
    except (KeyError, TypeError, ValueError, ZeroDivisionError):
        errors.append("invalid duration/fps evidence")
    need(cover.get("width") == 1086 and cover.get("height") == 1448, "portrait cover must be 1086x1448 (3:4)")
    need(cover.get("safe_area_verified") is True and cover.get("text_verified") is True, "cover readability/safe area not verified")
    need(publication.get("anchor_type") == "groupbuy", "must use product group-buy anchor, not POI")
    need(pid is not None and publication.get("product_id") == pid, "published SKU mismatch")
    link = publication.get("public_link")
    m = PUBLIC.fullmatch(link) if isinstance(link, str) else None
    need(m is not None and m.group(1) == publication.get("work_id"), "public link/work ID mismatch")
    need(publication.get("status") == "public_verified", "public status not verified")
    need(publication.get("account_verified") is True, "published account not verified")
    if "cover_edit" in r:
        edit = section("cover_edit")
        need(edit.get("work_id") == publication.get("work_id") and edit.get("product_id") == pid and edit.get("public_link") == link, "cover edit changed work identity, link or SKU")
        need(edit.get("portrait_only") is True, "non-portrait fields must be unchanged")
        need(edit.get("status") in ("reviewing", "approved"), "cover edit receipt missing")
        if edit.get("status") == "approved":
            need(edit.get("thumbnail_verified") is True, "approved cover thumbnail not verified")
    return {"passed": not errors, "errors": errors,
            "cover_pending": r.get("cover_edit", {}).get("status") == "reviewing" if isinstance(r.get("cover_edit", {}), dict) else False}

def main(argv=None):
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("receipt", help="private JSON evidence receipt, use - for stdin")
    args = p.parse_args(argv)
    try:
        if args.receipt == "-":
            receipt = json.load(sys.stdin)
        else:
            with open(args.receipt, encoding="utf-8") as f:
                receipt = json.load(f)
        if not isinstance(receipt, dict):
            raise ValueError("receipt must be a JSON object")
        out = validate(receipt)
    except (OSError, ValueError) as e:
        out = {"passed": False, "errors": [str(e)], "cover_pending": False}
    print(json.dumps(out, ensure_ascii=False, indent=2))
    return 0 if out["passed"] else 2

if __name__ == "__main__":
    sys.exit(main())
