"""Map one locally reviewed OpenCLI result to a new private JSON. No network."""
import argparse,json,os,sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from material_download import validate
p=argparse.ArgumentParser()
p.add_argument('detail',type=Path)
p.add_argument('output',type=Path)
p.add_argument('--id',required=True)
p.add_argument('--audio',default='unknown',help='optional audio label for metadata only')
p.add_argument('--evidence',default='',help='optional audio observation for metadata only')
a=p.parse_args()
def rows(o):
    if isinstance(o,list):
        for x in o: yield from rows(x)
    elif isinstance(o,dict):
        if 'aweme_id' in o: yield o
        else:
            for k in ('data','rows','items','result'):
                yield from rows(o.get(k))
try:
    data=json.loads(a.detail.read_text(encoding='utf-8-sig'))
    hits=[x for x in rows(data) if str(x['aweme_id'])==a.id]
    if len(hits)!=1: raise ValueError('Expected one matching aweme_id')
    x=hits[0]
    if not isinstance(x.get('play_url'),str) or not x['play_url']: raise ValueError('No play_url string')
    meta=dict(video_id=a.id,page_url='https://www.douyin.com/video/'+a.id,
        duration_s=float(x['duration_s']),media_url=x['play_url'],source_method='opencli_authorized_detail',
        purpose='private_visual_study',audio_review=a.audio,audio_evidence=a.evidence)
    validate(meta)
    a.output.parent.mkdir(mode=0o700,parents=True,exist_ok=True)
    with os.fdopen(os.open(a.output,os.O_WRONLY|os.O_CREAT|os.O_EXCL,0o600),'w',encoding='utf-8') as f:
        json.dump(meta,f,ensure_ascii=False,indent=2)
    print('Input validated. No download performed.')
except (OSError,ValueError,TypeError,KeyError) as e:
    print('Check ID, duration_s, approved HTTPS play_url, evidence and new output path.',type(e).__name__)
    raise SystemExit(1)
