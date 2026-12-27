#!/usr/bin/python3
"""Thin local MCP adapter, using only the Python standard library and Unix IPC."""
from common import *
import sys, shutil

TEXT={'type':'string'}
UUID={'type':'string','format':'uuid','description':'每次用户指令固定一个 UUID；断线或重复调用沿用原编号。'}
TARGETS={'type':'array','items':{'type':'string','enum':list(PLATFORMS)},'minItems':1,'uniqueItems':True}
COPY={'title':TEXT,'description':TEXT,'tags':{'type':'array','items':TEXT},'category':TEXT}
def schema(props,required=()):
    return {'type':'object','properties':props,'additionalProperties':False,'required':list(required)}
FIELDS=dict(COPY,id=UUID,video=TEXT,video_sha256=TEXT,coverV=TEXT,coverH=TEXT,aiGenerated={'type':'boolean'},
            duration={'type':'number','minimum':0},platforms=TARGETS,
            promotion=schema(dict({k:TEXT for k in ('id','name','search','price','stores','promotion_title')},
                                  mode={'type':'string','enum':['location','product']}),['mode']),
            overrides=schema({p:schema(COPY) for p in PLATFORMS}))
TOOLS={
 'upload_video':('本机仅上传并填表，不发表。video 是原始 MP4 绝对路径，coverV 是本机竖封面，coverH 是横封面。',schema(FIELDS,['id','video','platforms'])),
 'publish_video':('仅在用户明确要求正式发布时调用一次。自动上传、填表、回读、提交并查询。video 为本机 MP4 绝对路径，coverV 竖封面、coverH 横封面；promotion 仅抖音，category 仅 B 站。返回接收状态，请按原 id 查询进度。',schema(dict(FIELDS,confirm_publish={'type':'boolean','const':True}),['id','video','platforms','confirm_publish'])),
 'publication_status':('只读查询本机连接、任务进度和核验结果；不传 id 返回最近任务。',schema({'id':UUID})),
 'query_publications':('只查指定本机任务已尝试提交的作品，更新审核、可见范围和链接。不填表，不投稿。',schema({'id':UUID,'platforms':TARGETS},['id']))
}

def validate(v,s):
    t=s['type']
    if t=='object':
        ensure(isinstance(v,dict) and set(s['required'])<=v.keys()<=s['properties'].keys(),'缺失必填项或有未识别参数')
        for k,value in v.items(): validate(value,s['properties'][k])
    elif t=='array':
        ensure(isinstance(v,list) and len(v)>=s.get('minItems',0),'数组参数错误')
        for value in v: validate(value,s['items'])
        if s.get('uniqueItems'): ensure(len(set(v))==len(v),'平台重复')
    elif t=='string':
        ensure(isinstance(v,str) and len(v)<=12000 and ('enum' not in s or v in s['enum']),'文本或选项无效')
    elif t=='number': ensure(type(v) in (float,int) and 0<=v<86400,'时长无效')
    elif t=='boolean': ensure(type(v)==bool and v==s.get('const',v),'发布必须明确授权')

def tool(name,args):
    validate(args,TOOLS[name][1])
    k=verify_id(args['id']) if 'id' in args else None
    if name=='publication_status':
        try: status=request({'op':'status','id':k})
        except (OSError,ValueError) as e:
            row=read(k) if k else None
            status={'connected':False,'note':str(e),'job':public(row) if row else None}
        bridge=status.get('bridge') or {}
        match=bridge.get('version')==VERSION
        status.update(client_version=VERSION,version_match=match,
                      can_start=bool(status.get('connected') and match and not status.get('busy') and not bridge.get('paused')))
        return status
    if name=='query_publications': return request(dict(args,op='query'))
    existing=read(k)
    if existing:
        ensure(existing['job'].get('input_key')==input_key(name,args),'该任务编号已绑定其他参数，请只查原任务')
        return public(existing)
    live=request({'op':'status'})
    ensure(live.get('connected') and not live.get('busy') and not live['bridge']['paused'],'本机未就绪、已暂停或正在执行其他任务')
    ensure(live['bridge']['version']==VERSION,
           f"本机版本不一致（MCP {VERSION}，扩展 {live['bridge'].get('version','未知')}），未创建任务")
    stage=str(uuid.uuid4());directory=private(private(ROOT/'stage')/stage)
    sent=False
    try:
        job={'id':k,'action':'publish' if name=='publish_video' else 'upload','confirm_publish':args.get('confirm_publish',False),
             'platforms':args['platforms'],'title':args.get('title',''),'description':args.get('description',''),
             'tags':args.get('tags',[]),'category':args.get('category',''),'aiGenerated':args.get('aiGenerated',False),
             'overrides':args.get('overrides',{}),'promotion':args.get('promotion'),'duration':args.get('duration',0),
             'media':{},'input_key':input_key(name,args)}
        ensure(set(job['overrides'])<=set(job['platforms']),'平台参数与发布范围不符')
        for slot in ('video','coverV','coverH'):
            if slot not in args: continue
            path=pathlib.Path(args[slot]);meta=file_info(path,slot)
            dest=directory/(slot+path.suffix.lower())
            with path.open('rb') as f,dest.open('xb') as out: meta['sha256']=checksum(f,out)
            if slot=='video' and 'video_sha256' in args: ensure(meta['sha256']==args['video_sha256'],'原片指纹不匹配')
            job['media'][slot]=meta
        ensure(len(dumps(job))<64000,'发布文字过长')
        response=request({'op':'start','id':k,'job':job,'stage':stage})
        sent=True
        return response
    finally:
        if not sent and not read(k): shutil.rmtree(directory,ignore_errors=True)

def input_key(name,args):
    return hashlib.sha256(json.dumps([name,args],sort_keys=True).encode()).hexdigest()

def handle(m):
    method=m['method'];p=m.get('params',{})
    if method=='initialize':
        proto=p.get('protocolVersion')
        return {'protocolVersion':proto if proto in ('2024-11-05','2025-03-26','2025-06-18','2025-11-25') else '2025-06-18',
                'capabilities':{'tools':{}},'serverInfo':{'name':'yingxu-local-publisher','version':VERSION},
                'instructions':'抖音、快手、视频号和 B 站视频只走此本机 MCP 与映序 Chrome 扩展。禁止远程派单和其他自动化。明确授权才可发布，已点击或不确定时只查原任务。'}
    if method=='ping':return {}
    if method=='tools/list':
        return {'tools':[{'name':n,'description':v[0],'inputSchema':v[1],'annotations':{'readOnlyHint':n=='publication_status','idempotentHint':True}} for n,v in TOOLS.items()]}
    if method=='tools/call':
        try:
            result=tool(p['name'],p.get('arguments',{}))
            return {'content':[{'type':'text','text':dumps(result).decode()}],'isError':False}
        except Exception as e: return {'isError':True,'content':[{'type':'text','text':str(e)[:360]+'。本机发布入口已停止本次操作。勿改用其他发布工具，按原编号核对。'}]}
    raise KeyError('不支持的本机 MCP 方法')

if __name__=='__main__':
    os.umask(0o077)
    # Codex can keep an stdio process for the life of a conversation. Swap
    # handlers only at a request boundary after a verified local install.
    # No background worker, queued commands, network, or replays.
    import importlib, common, agent_mcp as handler
    installed=pathlib.Path(__file__).resolve().parent==(ROOT/'native').resolve()
    pending_version=None
    for line in sys.stdin.buffer:
        reply={'jsonrpc':'2.0','id':None}
        try:
            obj=json.loads(line)
            if 'id' not in obj:continue
            reply['id']=obj['id']
            if installed:
                target=installed_upgrade(handler.VERSION)
                if target:
                    pending_version=target
                    importlib.invalidate_caches()
                    importlib.reload(common)
                    importlib.reload(handler)
                    ensure(handler.VERSION==common.VERSION==target,'本机更新未完成')
                    pending_version=None
                ensure(not pending_version,'映序本机更新异常，请刷新 MCP 连接')
            reply['result']=handler.handle(obj)
        except Exception as e: reply['error']={'code':-32601,'message':str(e)[:240]}
        sys.stdout.buffer.write(dumps(reply)+b'\n');sys.stdout.buffer.flush()
