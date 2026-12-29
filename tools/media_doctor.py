"""Local checks only by default. --bridge runs OpenCLI's own active diagnostic."""
import argparse, json, os, platform, shutil, subprocess, sys, tempfile
from pathlib import Path
p=argparse.ArgumentParser()
p.add_argument('--bridge',action='store_true')
args=p.parse_args()
root=Path(__file__).resolve().parents[1]
def run(cmd):
    try:
        r=subprocess.run(cmd,capture_output=True,text=True,timeout=35,encoding="utf-8",errors="replace")
        return r.returncode,r.stdout
    except (OSError,subprocess.TimeoutExpired):
        return -1,''
report=dict(system=platform.system(),python=platform.python_version())
for name in ['node','npm','opencli','curl','ffmpeg','ffprobe']:
    path=shutil.which(name)
    if not path:
        report[name]='missing'
        continue
    code,out=run([path,'-version' if name in ['ffmpeg','ffprobe'] else '--version'])
    report[name]=out.strip().splitlines()[0][:75] if not code and out.strip() else 'version_failed'
try:
    with tempfile.TemporaryDirectory(dir='.') as td:
        src=Path(td)/'source'
        src.write_bytes(b'ok')
        report['writable']=True
        os.link(src,Path(td)/'dest')
        report['hardlink']=True
except OSError:
    report.setdefault('writable',False)
    report['hardlink']=False
report['module_tests_exit']=run([sys.executable,str(root/'test_material_download.py')])[0]
report['bridge']='not_checked'
if shutil.which('opencli'):
    report['detail_help_exit']=run(['opencli','douyin','detail','--help','-f','json'])[0]
    if args.bridge:
        code,out=run(['opencli','doctor','--strict','-f','json'])
        report['doctor_exit']=code
        try:
            obj=json.loads(out)
            d=obj.get('error',{}).get('details') or obj.get('data') or obj
            report['bridge']={k:d.get(k) for k in ('daemonRunning','extensionConnected','extensionOutdated')}
            report['bridge']['connectivity']=(d.get('connectivity') or {}).get('ok')
        except (ValueError,AttributeError):
            report['bridge']='no_parseable_report'
print(json.dumps(report,ensure_ascii=False,indent=2))
