"""Local-only protocol. IPC is never bound to an IP address."""
import os, json, uuid, socket, pathlib, tempfile, stat, hashlib, re

ROOT=pathlib.Path(os.environ['LOCALAPPDATA'])/'YingxuPublisher'
SOCK='windows-named-pipe'
PLATFORMS=('douyin','kuaishou','wechat','bilibili')
LIMIT=256*1024**2
CHUNK=512*1024
TYPES={'.mp4':'video/mp4','.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.webp':'image/webp'}
ATTEMPT=('intent','submitted','unknown')
VERSION='0.3.14'
DEPLOYED=ROOT/'extension'
STAMP=ROOT/'installed-build.json'

def build_digest(ext,native):
    """Only the publisher's fixed paths enter the installation receipt."""
    files=sorted(p for p in ext.iterdir() if p.suffix in ('.js','.html','.css','.png','.json'))
    files += [native/f for f in ('host.py','common.py','agent_mcp.py','call.py','winipc.py','bootstrap.py')]
    ensure(not ext.is_symlink() and not native.is_symlink(),'安装目录不可为符号链接')
    ensure({p.name for p in files}>={'manifest.json','background.js','local-run.js','panel.js'},'缺少扩展文件')
    h=hashlib.sha256()
    for p in files:
        ensure(p.is_file() and not p.is_symlink(),'安装包文件无效')
        h.update(p.name.encode()+b'\0'+hashlib.sha256(p.read_bytes()).digest())
    return h.hexdigest()

def installed_upgrade(current,verify_installer=None):
    """A partial install and a rollback must never trigger a reload."""
    try:
        if not STAMP.is_file() or STAMP.is_symlink():return None
        record=json.loads(STAMP.read_bytes())
        target=record['version']
        def release(v):
            ensure(re.fullmatch(r'(0|[1-9]\d{0,4})(\.(0|[1-9]\d{0,4})){2}',v),'版本号不合法')
            return tuple(map(int,v.split('.')))
        if release(target)<=release(current) or release(target)<release(VERSION):return None
        if not re.fullmatch('[0-9a-f]{64}',record['sha256']):return None
        try:
            cfg=json.loads((DEPLOYED/'manifest.json').read_bytes())
            if cfg['version']!=target or cfg['background']['service_worker']!='background.js':return None
            if record['sha256']!=build_digest(DEPLOYED,ROOT/'native'):return None
        except PermissionError:
            # The Chrome child may not have macOS Downloads access. Only the
            # active local installer can recheck the files for this request.
            if not verify_installer or not verify_installer(record):return None
            if json.loads(STAMP.read_bytes())!=record:return None
        if ("VERSION='"+target+"'") not in (ROOT/'native/common.py').read_text().splitlines():return None
        return target
    except (OSError,ValueError,KeyError,TypeError):return None

def ensure(condition,reason):
    if not condition: raise ValueError(reason)

def private(d):
    ensure(d==ROOT or ROOT in d.parents,'本机目录超出安装范围')
    d.mkdir(parents=True,exist_ok=True)
    ensure(d.is_dir() and not d.is_symlink() and not d.is_junction(),'本机目录不能是链接或重定向')
    return d

def dumps(data):
    return json.dumps(data,ensure_ascii=False,separators=(',',':'),allow_nan=False).encode()

def save(p,obj):
    fd,path=tempfile.mkstemp(dir=p.parent)
    try:
        with os.fdopen(fd,'wb') as f:
            f.write(dumps(obj)); f.flush(); os.fsync(f.fileno())
        os.replace(path,p)
    finally:
        if os.path.exists(path): os.unlink(path)

def verify_id(k):
    ensure(isinstance(k,str) and str(uuid.UUID(k))==k,'请使用任务 UUID')
    return k

def read(k):
    p=ROOT/'jobs'/(verify_id(k)+'.json')
    return json.loads(p.read_bytes()) if p.exists() else None

def request(data):
    from winipc import exchange
    return exchange(ROOT,data)

def file_info(path,slot):
    ensure(path.is_absolute() and not path.is_symlink() and path.is_file(),'请选择本机普通文件的绝对路径')
    ext=path.suffix.lower()
    video=slot=='video'
    ensure(ext in TYPES and video==(ext=='.mp4'),'仅接受 MP4 原片和 PNG、JPEG、WebP 封面')
    size=path.stat().st_size
    ensure(0<size<=(LIMIT if video else 10*1024**2),'原片上限 256 MiB，单张封面上限 10 MiB')
    with path.open('rb') as f: head=f.read(32)
    ok={'video/mp4':head[4:8]==b'ftyp','image/png':head.startswith(b'\x89PNG\r\n\x1a\n'),
        'image/jpeg':head.startswith(b'\xff\xd8\xff'),'image/webp':head[:4]==b'RIFF' and head[8:12]==b'WEBP'}
    ensure(ok[TYPES[ext]],'文件扩展名和内容不一致')
    return {'size':size,'type':TYPES[ext],'name':path.name}

def checksum(f,out=None):
    h=hashlib.sha256()
    for b in iter(lambda:f.read(CHUNK),b''):
        h.update(b)
        if out is not None: out.write(b)
    return h.hexdigest()

def public(row):
    j=row['job']
    return dict(id=j['id'],title=j['title'],action=j['action'],platforms=j['platforms'],
                video_sha256=j['media']['video']['sha256'],phase=row['phase'],
                receipts=row['receipts'],results=row['results'],note=row.get('note',''),
                updated=row.get('updated'),history=row.get('history',[]))
