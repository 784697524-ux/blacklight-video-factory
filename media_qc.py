#!/usr/bin/env python3
"""Technical video QC; actual human/visual and business checks remain separate."""
import argparse,json,pathlib,shutil,subprocess,sys,hashlib
def call(args):
    r=subprocess.run(args,stdout=subprocess.PIPE,stderr=subprocess.PIPE,text=True)
    if r.returncode:raise RuntimeError(r.stderr.strip()[-1500:])
    return r.stdout
def inspect(file,expected=None,ratio="9:16",decode=False):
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
    if decode:
        call(["ffmpeg","-nostdin","-v","error","-xerror","-i",str(f),"-f","null","-"])
        out["technical_decode"]="pass"
    return out
def main():
    p=argparse.ArgumentParser();p.add_argument("video");p.add_argument("--expected",type=float);p.add_argument("--ratio",default="9:16");p.add_argument("--decode",action="store_true")
    a=p.parse_args()
    try:
        r=inspect(a.video,a.expected,a.ratio,a.decode);print(json.dumps(r,ensure_ascii=False,indent=2));return 0 if r["ratio_ok"] and r["duration_ok"] else 2
    except Exception as e:print(e,file=sys.stderr);return 2
if __name__=="__main__":sys.exit(main())
