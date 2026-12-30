#!/usr/bin/env python3
"""Technical video QC; actual human/visual and business checks remain separate."""
import argparse,json,pathlib,shutil,subprocess,sys,hashlib
from fractions import Fraction
def call(args):
    r=subprocess.run(args,stdout=subprocess.PIPE,stderr=subprocess.PIPE,text=True)
    if r.returncode:raise RuntimeError(r.stderr.strip()[-1500:])
    return r.stdout
def average_frame_rate(stream):
    """Use ffprobe's average rate, not nominal r_frame_rate (VFR is allowed)."""
    try:
        rate=Fraction(stream.get("avg_frame_rate") or "0/0")
    except (TypeError,ValueError,ZeroDivisionError):
        return None
    return rate if rate>0 else None

def happywan_reference_checks(file,fmt,v,a,dur,size):
    """Local, single-file checks only. Model/version and total-reference budget stay separate."""
    suffix=pathlib.Path(file).suffix.lower()
    rate=average_frame_rate(v)
    w,h=int(v["width"]),int(v["height"])
    codecs={"aac","mp3"}
    audio_codec=(a or {}).get("codec_name") or ""
    checks={
        "container":suffix in {".mp4",".mov"} and bool({"mp4","mov"} & set(fmt.get("format_name","").split(","))),
        "video_codec":v.get("codec_name") in {"h264","hevc"},
        "audio_codec":a is None or audio_codec in codecs or (suffix==".mov" and audio_codec.startswith("pcm_")),
        "duration":2<=dur<=45,
        "average_fps":rate is not None and 24<=rate<=60,
        "dimensions":240<=w<=4096 and 240<=h<=4096 and max(w,h)<=8*min(w,h),
        "bytes":0<size<=200_000_000,
    }
    return {"checks":checks,"ok":all(checks.values()),"scope":"single_file_local_preflight"}

def inspect(file,expected=None,ratio="9:16",decode=False,happywan_reference=False):
    # A model-input preflight always decodes the complete file.
    decode=decode or happywan_reference
    for tool in ("ffprobe","ffmpeg") if decode else ("ffprobe",):
        if not shutil.which(tool):raise RuntimeError(tool+" not installed")
    f=pathlib.Path(file);h=hashlib.sha256()
    with f.open("rb") as g:
        for b in iter(lambda:g.read(1024*1024),b""):h.update(b)
    p=json.loads(call(["ffprobe","-v","error","-show_format","-show_streams","-of","json",str(f)]))
    fmt=p["format"];v=next((s for s in p["streams"] if s["codec_type"]=="video"),None);a=next((s for s in p["streams"] if s["codec_type"]=="audio"),None)
    if not v:raise RuntimeError("missing video stream")
    w,hg=int(v["width"]),int(v["height"]);x,y=map(int,ratio.split(":"));dur=float(fmt["duration"])
    out={"file":f.name,"sha256":h.hexdigest(),"bytes":f.stat().st_size,"width":w,"height":hg,"duration_seconds":dur,"ratio_ok":abs(w/hg-x/y)<0.015,"duration_ok":expected is None or abs(dur-expected)<=1,"has_audio":a is not None,"aigc_metadata_present":any(k.lower()=="aigc" for k in fmt.get("tags",{})),"technical_decode":"unknown","visual":"unknown","audio_listening":"unknown","commerce_facts":"unknown"}
    rate=average_frame_rate(v)
    out["average_fps"]=float(rate) if rate is not None else None
    out["average_fps_rational"]=str(rate) if rate is not None else None
    out["video_codec"]=v.get("codec_name")
    out["video_duration_seconds"]=float(v["duration"]) if v.get("duration") not in (None,"N/A") else None
    out["audio_codec"]=(a or {}).get("codec_name")
    if happywan_reference:
        out["happywan_reference"]=happywan_reference_checks(f,fmt,v,a,dur,f.stat().st_size)
    if decode:
        call(["ffmpeg","-nostdin","-v","error","-xerror","-i",str(f),"-f","null","-"])
        out["technical_decode"]="pass"
    return out
def main():
    p=argparse.ArgumentParser();p.add_argument("video");p.add_argument("--expected",type=float);p.add_argument("--ratio",default="9:16");p.add_argument("--decode",action="store_true");p.add_argument("--happywan-reference",action="store_true",help="Check local single HappyWan reference-video compatibility and full decode")
    a=p.parse_args()
    try:
        r=inspect(a.video,a.expected,a.ratio,a.decode,a.happywan_reference);print(json.dumps(r,ensure_ascii=False,indent=2));return 0 if r["ratio_ok"] and r["duration_ok"] and (not a.happywan_reference or r["happywan_reference"]["ok"]) else 2
    except Exception as e:print(e,file=sys.stderr);return 2
if __name__=="__main__":sys.exit(main())
