#!/usr/bin/python3
"""Chrome-owned Native Messaging host; no remote or background network service."""
import sys, threading, base64, time, struct, shutil
from common import *
from winipc import Server,host_lock,binary_stdio

guard=threading.RLock()
ready=None
active=None
last=None
reload_until=0

def send(msg):
    raw=dumps(msg)
    ensure(len(raw)<1024*1024,'本机消息过大')
    sys.stdout.buffer.write(struct.pack('<I',len(raw))+raw)
    sys.stdout.buffer.flush()

def persist(row):
    row['updated']=int(time.time())
    save(ROOT/'jobs'/(row['job']['id']+'.json'),row)

def retire(row,phase,note=''):
    global active
    row.update(phase=phase,note=note[:400]);persist(row)
    active=None

def clean_stage(stage):
    if stage: shutil.rmtree(ROOT/'stage'/verify_id(stage),ignore_errors=True)

def inspect_stage(job,stage):
    d=private(ROOT/'stage'/verify_id(stage))
    ensure('video' in job['media'] and set(job['media'])<={'video','coverV','coverH'},'未指定原片')
    for slot,meta in job['media'].items():
        path=d/(slot+pathlib.Path(meta['name']).suffix.lower())
        actual=file_info(path,slot)
        with path.open('rb') as f: sha=checksum(f)
        ensure(sha==meta['sha256'] and actual['size']==meta['size'] and actual['type']==meta['type'],'本机原片或封面已变化')

def agent(msg):
    global active,last
    op=msg['op']
    if op=='status':
        row=read(msg['id']) if msg.get('id') else last
        return {'connected':bool(ready) and time.monotonic()>=reload_until,'bridge':ready,'busy':bool(active),'job':public(row) if row else None}
    ensure(op in ('start','query'),'不支持的操作')
    ensure(time.monotonic()>=reload_until,'映序正在重载，请等候本机连接恢复')
    job=msg.get('job',{})
    k=verify_id(msg['id']); row=read(k)
    if op=='start' and row:
        ensure(row['job']==job,'任务号已绑定其他内容')
        return public(row)
    ensure(ready and not ready['paused'] and ready['version']==VERSION,'请打开新版映序侧栏，连接本机并恢复接单')
    ensure(not active,'本机有任务执行中，请查当前进度')
    if op=='query':
        ensure(row and row['job']['action']=='publish','找不到已提交的发布任务')
        subset=msg.get('platforms') or row['job']['platforms']
        valid=[p for p,r in row['receipts'].items() if p in subset and
               (r['state'] in ATTEMPT or (p in ('bilibili','wechat') and r['state']=='blocked'))]
        ensure(valid,'没有已尝试提交的作品可查')
        outbound=dict(row['job'],action='query',confirm_publish=False,platforms=valid,
                      receipts=row['receipts'],results=row['results'])
        stage=None
    else:
        ensure(job['id']==k and (job['action']=='upload' or (job['action']=='publish' and job['confirm_publish'] is True)),'缺少正式发布授权')
        targets=job['platforms']
        ensure(targets and set(targets)<=set(PLATFORMS) and len(targets)==len(set(targets)),'平台不合法或重复')
        stage=verify_id(msg['stage']);inspect_stage(job,stage)
        row={'job':job,'receipts':{},'results':{},'history':[]}
        outbound=job
    run=str(uuid.uuid4())
    row.update(phase='querying' if op=='query' else 'running',note='')
    persist(row)
    last=row
    active={'run':run,'row':row,'type':op,'stage':stage,'targets':outbound['platforms']}
    send({'type':'job','run':run,'job':outbound})
    return public(row)

def handshake(stage):
    # A single local status marker. No pages, task contents, paths or user IDs.
    try: save(ROOT/'bridge-health.json',dict(host=VERSION,at=int(time.time()),stage=stage))
    except OSError: pass

def installer_check(record):
    # One ephemeral challenge in our private directory. No caller-chosen
    # paths, commands or inputs. A previous installation cannot answer it.
    token=uuid.uuid4().hex
    challenge=ROOT/'install-check.json'
    reply=ROOT/'install-reply.json'
    handshake('waiting_for_installer')
    save(challenge,dict(nonce=token,**record))
    try:
        end=time.monotonic()+2
        while time.monotonic()<end:
            if reply.is_file() and not reply.is_symlink():
                obj=json.loads(reply.read_bytes())
                if obj==dict(nonce=token,verified=True,**record):
                    return True
            time.sleep(.08)
        return False
    finally:
        challenge.unlink(missing_ok=True)
        reply.unlink(missing_ok=True)

def rpc(msg):
    global ready,reload_until
    if msg['op']=='installed_update':
        # Runs under the same lock as start/query. Do not interrupt a task
        # or allow a new one between the idle check and chrome.runtime.reload.
        if active or time.monotonic()<reload_until:return None
        current=msg.get('version')
        if ready and ready['version']!=current:return None
        target=installed_upgrade(current,installer_check)
        if target:
            reload_until=time.monotonic()+10
            handshake('reload_sent')
        return target
    if msg['op']=='ready':
        ensure(isinstance(msg['windowId'],int) and msg['windowId']>=0,'本机窗口未绑定')
        if not ready:handshake('connected' if msg.get('version')==VERSION else 'version_mismatch')
        ready={k:msg[k] for k in ('windowId','version','paused')}
        return public(last) if last else None
    ensure(active and active['run']==msg['run'] and active['row']['job']['id']==msg['id'],'任务不在本机执行')
    row=active['row'];job=row['job']; op=msg['op']
    if op=='done':
        clean_stage(active['stage'])
        retire(row,'interrupted' if msg.get('error') else 'finished',msg.get('error',''))
        return True
    ensure(ready,'本机未连接')
    if op=='check': return True
    if op=='chunk':
        slot=msg['slot'];offset=msg['offset']
        ensure(active['type']=='start' and slot in job['media'],'未授权素材')
        meta=job['media'][slot]
        ensure(isinstance(offset,int) and 0<=offset<meta['size'] and offset%CHUNK==0,'分块位置错误')
        path=ROOT/'stage'/active['stage']/(slot+pathlib.Path(meta['name']).suffix.lower())
        with path.open('rb') as f: f.seek(offset);return base64.b64encode(f.read(CHUNK)).decode()
    p=msg['platform']
    ensure(p in active['targets'] and len(dumps(msg))<32768,'回执无效')
    receipt=row['receipts'].get(p,{}); state=receipt.get('state')
    now=int(time.time())
    if op=='receipt':
        r=msg['data']; new=r['state']
        ensure(active['type']=='start' and r['platform']==p,'查询任务不能执行发布')
        allowed={None:('loading','blocked'),'loading':('prepared','blocked'),'prepared':('intent','blocked'),
                 'intent':('submitted','unknown')}
        ensure(new in allowed.get(state,()),'禁止重复提交或倒退状态')
        ensure(new not in ATTEMPT or job['action']=='publish','仅上传任务不允许提交')
        row['receipts'][p]={**receipt,**r,'time':now}
        row['history'].append({'platform':p,'state':new,'time':now})
    elif op=='result':
        ensure(state in ATTEMPT or (state=='blocked' and active['type']=='query' and msg['data'].get('state')=='blocked'),
               '没有提交记录，未接受作品核验结果')
        if p in row['results']:
            logs=row.setdefault('past_results',{}).setdefault(p,[])
            logs.append(row['results'][p]); del logs[:-20]
        row['results'][p]=dict(msg['data'],checkedAt=now)
    else: raise ValueError('未知本机消息')
    persist(row)
    return True

def main():
    global last
    os.umask(0o077)
    private(ROOT)
    ensure(len(sys.argv)>1 and sys.argv[1]==(ROOT/'origin').read_text().strip(),'未授权的扩展')
    lock_context=host_lock(ROOT/'bridge.lock')
    lock_context.__enter__()
    binary_stdio()
    private(ROOT/'stage')
    jobs=private(ROOT/'jobs')
    for path in sorted(jobs.glob('*.json'),key=lambda p:p.stat().st_mtime,reverse=True):
        row=json.loads(path.read_bytes())
        if row['phase'] in ('running','querying'): retire(row,'interrupted','本机连接已中断，已登记的提交只允许查证')
        if not last: last=row
    for d in (ROOT/'stage').iterdir():
        if time.time()-d.stat().st_mtime>86400 and d.is_dir(): clean_stage(d.name)
    server=Server(ROOT,agent,guard)
    server.start()
    try:
        send({'type':'hello','version':VERSION})
        while True:
            b=sys.stdin.buffer.read(4)
            if not b: break
            n=struct.unpack('<I',b)[0]
            ensure(0<n<=128*1024,'消息长度不合法')
            msg=json.loads(sys.stdin.buffer.read(n))
            with guard:
                try: reply={'ok':True,'data':rpc(msg)}
                except Exception as e: reply={'ok':False,'error':str(e)[:400]}
                send(dict(reply,type='reply',seq=msg['seq']))
    finally:
        with guard:
            if active:
                clean_stage(active['stage']);retire(active['row'],'interrupted','连接中断，禁止自动重发')
            server.close()
            lock_context.__exit__(None,None,None)

if __name__=='__main__': main()
