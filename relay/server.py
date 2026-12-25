#!/usr/bin/env python3
"""Self-hosted, single-owner MCP / browser RPA task relay. Python standard library only."""
import argparse
import hashlib
import hmac
import json
import os
import re
import secrets
import sqlite3
import time
import uuid
from contextlib import closing, contextmanager
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

MAX_REQUEST=128*1024
MAX_RESULT=16*1024*1024
DEV=re.compile(r"^[A-Za-z0-9_-]{1,64}$")
ID=re.compile(r"^[0-9]{6,25}$")
ASSET=re.compile(r"^[a-f0-9]{64}$")
PLATFORMS=("douyin","kuaishou","wechat","bilibili")
VERSIONS=("2025-03-26","2025-06-18","2025-11-25")
FINAL=("succeeded","failed","needs_attention","unknown")
def obj(x):
    if not isinstance(x,dict): raise ValueError("expected object")
    return x
def bounded(x,n=2000,required=False):
    if not isinstance(x,str) or len(x)>n or (required and not x.strip()): raise ValueError("invalid text")
    return x
def boolean(x):
    if type(x) is not bool: raise ValueError("expected boolean")
    return x
def match(p,x):
    if not isinstance(x,str) or not p.fullmatch(x): raise ValueError("invalid identifier")
    return x
def keys(x,allowed):
    if set(x)-set(allowed): raise ValueError("unknown field")
def enum(x,values):
    if x not in values: raise ValueError("invalid option")
    return x

TOOLS=[
 {"name":"get_top_products","description":"按需读取指定已配对 Chrome 的昨日/最近7天生意经排行榜和来客详情。异步返回任务编号；不修改平台。","annotations":{"readOnlyHint":True,"openWorldHint":True},"inputSchema":{"type":"object","properties":{"device_id":{"type":"string"},"range":{"type":"string","enum":["yesterday","week"]},"limit":{"type":"integer","minimum":1,"maximum":20},"metric":{"type":"string","enum":["商品成交金额","商品成交券数"]},"details":{"type":"boolean"},"screenshots":{"type":"boolean"},"request_id":{"type":"string"}},"required":["device_id"],"additionalProperties":False}},
 {"name":"publish_video","description":"使用扩展中手动暂存的视频 SHA256 标识、明确账号与所选平台创建任务。默认仅填表，不发布。mode=publish 仅在用户明确授权实际公开发布时，且浏览器端确认该任务才可点击。成功提交不代表已公开。断线禁止新建重投。","annotations":{"readOnlyHint":False,"destructiveHint":True,"idempotentHint":True,"openWorldHint":True},"inputSchema":{"type":"object","properties":{"device_id":{"type":"string"},"request_id":{"type":"string","description":"同一任务重试须使用相同标识"},"asset_id":{"type":"string","description":"浏览器暂存视频 SHA256（64位小写十六进制）"},"platforms":{"type":"array","items":{"enum":list(PLATFORMS)},"minItems":1,"maxItems":4,"uniqueItems":True},"accounts":{"type":"object","description":"每个平台的准确可见账号名，必须全部匹配","additionalProperties":{"type":"string"}},"mode":{"enum":["prepare","publish"]},"title":{"type":"string"},"description":{"type":"string"},"tags":{"type":"array","items":{"type":"string"}},"aiGenerated":{"type":"boolean"},"category":{"type":"string"},"promotion":{"type":"object","properties":{"mode":{"enum":["none","product","location"]},"id":{"type":"string"}},"required":["mode"],"additionalProperties":False}},"required":["device_id","request_id","asset_id","platforms","accounts"],"additionalProperties":False}},
 {"name":"get_task_status","description":"查询原任务状态、执行证据和耗时。unknown 或 needs_attention 时先查原作品，不能自动再次提交。","annotations":{"readOnlyHint":True,"openWorldHint":False},"inputSchema":{"type":"object","properties":{"job_id":{"type":"string"}},"required":["job_id"],"additionalProperties":False}},
 {"name":"get_devices","description":"查询自有浏览器连接状态、明确暂存的视频标识、账号选择；仅反映最后一次心跳。","annotations":{"readOnlyHint":True,"openWorldHint":False},"inputSchema":{"type":"object","properties":{},"additionalProperties":False}}
]
def normalize(kind,p):
    p=obj(p)
    common=["device_id","request_id"]
    dev=match(DEV,p.get("device_id"))
    req=match(DEV,p.get("request_id",uuid.uuid4().hex))
    if kind=="get_top_products":
        keys(p,common+["range","limit","metric","details","screenshots"])
        lim=p.get("limit",10)
        if type(lim) is not int or not 1<=lim<=20:raise ValueError("limit must be 1..20")
        return dev,req,{"range":enum(p.get("range","yesterday"),["yesterday","week"]),"limit":lim,"metric":enum(p.get("metric","商品成交金额"),["商品成交金额","商品成交券数"]),"details":boolean(p.get("details",True)),"screenshots":boolean(p.get("screenshots",False))}
    keys(p,common+["asset_id","platforms","accounts","mode","title","description","tags","aiGenerated","category","promotion"])
    if "request_id" not in p:raise ValueError("publish requires request_id")
    platforms=p.get("platforms")
    if not isinstance(platforms,list) or not 1<=len(platforms)<=4 or any(x not in PLATFORMS for x in platforms) or len(set(platforms))!=len(platforms):raise ValueError("invalid platforms")
    accounts=obj(p.get("accounts"))
    if set(accounts)!=set(platforms):raise ValueError("every selected platform needs exactly one account")
    accounts={k:bounded(v,64,True) for k,v in accounts.items()}
    promo=obj(p.get("promotion",{"mode":"none"}));keys(promo,["mode","id"])
    pm=enum(promo.get("mode"),["none","product","location"])
    pid=promo.get("id","")
    if pm!="none":
        if "douyin" not in platforms:raise ValueError("promotion requires douyin")
        match(ID,pid)
    elif pid:raise ValueError("unexpected promotion id")
    tags=p.get("tags",[])
    if not isinstance(tags,list) or len(tags)>30:raise ValueError("invalid tags")
    a={"asset_id":match(ASSET,p.get("asset_id")),"platforms":platforms,"accounts":accounts,"mode":enum(p.get("mode","prepare"),["prepare","publish"]),"title":bounded(p.get("title",""),300),"description":bounded(p.get("description",""),5000),"tags":[bounded(x,100,True) for x in tags],"category":bounded(p.get("category",""),100),"promotion":{"mode":pm,"id":pid}}
    if "aiGenerated" in p:a["aiGenerated"]=boolean(p["aiGenerated"])
    return dev,req,a

class Store:
    def __init__(self,path):
        self.path=str(path)
        Path(path).parent.mkdir(parents=True,exist_ok=True)
        with self.conn() as c:
            c.execute("PRAGMA journal_mode=WAL")
            c.executescript("""CREATE TABLE IF NOT EXISTS jobs(id TEXT PRIMARY KEY,request_id TEXT UNIQUE NOT NULL,kind TEXT NOT NULL,device TEXT NOT NULL,args TEXT NOT NULL,state TEXT NOT NULL,created REAL NOT NULL,claimed REAL,finished REAL,claim TEXT,result TEXT,error TEXT);
            CREATE TABLE IF NOT EXISTS devices(id TEXT PRIMARY KEY,last_seen REAL NOT NULL,info TEXT NOT NULL);
            CREATE INDEX IF NOT EXISTS jobs_device ON jobs(device,state,created);""")
    @contextmanager
    def conn(self):
        with closing(sqlite3.connect(self.path,timeout=15,isolation_level=None)) as c:
            c.row_factory=sqlite3.Row
            yield c
    def expire(self,c,now):
        c.execute("UPDATE jobs SET state='failed',finished=?,error='queued task expired before claim' WHERE state='queued' AND created<?",(now,now-3600))
        c.execute("UPDATE jobs SET state='unknown',finished=?,error='worker timeout; reconcile original task, never automatically retry' WHERE state='running' AND claimed<?",(now,now-7200))
    def output(self,r):
        if not r:return None
        out={"job_id":r["id"],"request_id":r["request_id"],"kind":r["kind"],"device_id":r["device"],"state":r["state"],"created_at":r["created"],"claimed_at":r["claimed"],"finished_at":r["finished"],"result":json.loads(r["result"]) if r["result"] else None,"error":r["error"]}
        if r["claimed"] is not None:out["dispatch_ms"]=round((r["claimed"]-r["created"])*1000)
        if r["finished"] is not None and r["claimed"] is not None:out["run_ms"]=round((r["finished"]-r["claimed"])*1000)
        return out
    def enqueue(self,kind,p):
        dev,req,args=normalize(kind,p); payload=json.dumps(args,ensure_ascii=False,sort_keys=True,separators=(",",":")); now=time.time()
        with self.conn() as c:
            c.execute("BEGIN IMMEDIATE");self.expire(c,now)
            old=c.execute("SELECT * FROM jobs WHERE request_id=?",(req,)).fetchone()
            if old:
                if (old["kind"],old["device"],old["args"])!=(kind,dev,payload):raise ValueError("request_id conflict; query original")
                c.commit();return self.output(old)
            if c.execute("SELECT count(*) FROM jobs WHERE device=? AND state IN ('queued','running')",(dev,)).fetchone()[0]>=30:raise ValueError("device queue full")
            job=uuid.uuid4().hex
            c.execute("INSERT INTO jobs(id,request_id,kind,device,args,state,created) VALUES(?,?,?,?,?,'queued',?)",(job,req,kind,dev,payload,now))
            row=c.execute("SELECT * FROM jobs WHERE id=?",(job,)).fetchone();c.commit();return self.output(row)
    def status(self,job):
        match(DEV,job)
        with self.conn() as c:
            self.expire(c,time.time());r=c.execute("SELECT * FROM jobs WHERE id=?",(job,)).fetchone()
            if not r:raise ValueError("job not found")
            return self.output(r)
    def devices(self):
        now=time.time()
        with self.conn() as c:
            return {"devices":[{"device_id":r["id"],"last_seen":r["last_seen"],"online":now-r["last_seen"]<20,**json.loads(r["info"])} for r in c.execute("SELECT * FROM devices ORDER BY last_seen DESC LIMIT 50")]}
    def claim(self,p):
        p=obj(p);keys(p,["device_id","asset_id","accounts"]); dev=match(DEV,p.get("device_id"));asset=p.get("asset_id")
        if asset is not None:match(ASSET,asset)
        accounts=obj(p.get("accounts",{}));keys(accounts,PLATFORMS)
        accounts={k:bounded(v,64,True) for k,v in accounts.items()}
        info=json.dumps({"asset_id":asset,"accounts":accounts},ensure_ascii=False); now=time.time()
        with self.conn() as c:
            c.execute("BEGIN IMMEDIATE");self.expire(c,now)
            c.execute("INSERT INTO devices VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET last_seen=excluded.last_seen,info=excluded.info",(dev,now,info))
            active=c.execute("SELECT 1 FROM jobs WHERE device=? AND state='running'",(dev,)).fetchone()
            r=None if active else c.execute("SELECT * FROM jobs WHERE device=? AND state='queued' ORDER BY created,id LIMIT 1",(dev,)).fetchone()
            if not r:c.commit();return {"job":None}
            claim=secrets.token_urlsafe(32); c.execute("UPDATE jobs SET state='running',claimed=?,claim=? WHERE id=?",(now,hashlib.sha256(claim.encode()).hexdigest(),r["id"]));c.commit()
            return {"job":{"id":r["id"],"kind":r["kind"],"args":json.loads(r["args"]),"claim_token":claim,"created_at":r["created"],"claimed_at":now}}
    def finish(self,job,p):
        p=obj(p);keys(p,["device_id","claim_token","status","result","error"]);dev=match(DEV,p.get("device_id"));claim=bounded(p.get("claim_token"),128,True); state=enum(p.get("status"),FINAL)
        result=json.dumps(p.get("result"),ensure_ascii=False,separators=(",",":"));err=bounded(p.get("error",""),2000)
        with self.conn() as c:
            c.execute("BEGIN IMMEDIATE");r=c.execute("SELECT * FROM jobs WHERE id=?",(job,)).fetchone()
            if not r or r["device"]!=dev or not r["claim"] or not hmac.compare_digest(r["claim"],hashlib.sha256(claim.encode()).hexdigest()):raise ValueError("invalid claim")
            if r["state"]!="running":
                if (r["state"],r["result"],r["error"] or "")==(state,result,err):c.commit();return self.output(r)
                raise ValueError("task already resolved; original receipt retained")
            c.execute("UPDATE jobs SET state=?,result=?,error=?,finished=? WHERE id=?",(state,result,err,time.time(),job));r=c.execute("SELECT * FROM jobs WHERE id=?",(job,)).fetchone();c.commit();return self.output(r)

def handle_mcp(store,msg):
    msg=obj(msg)
    if msg.get("jsonrpc")!="2.0":return {"jsonrpc":"2.0","id":msg.get("id"),"error":{"code":-32600,"message":"Invalid Request"}}
    method=msg.get("method"); mid=msg.get("id"); params=obj(msg.get("params",{}))
    if "id" not in msg:return None
    def ok(result):return {"jsonrpc":"2.0","id":mid,"result":result}
    if method=="initialize":
        version=params.get("protocolVersion")
        return ok({"protocolVersion":version if version in VERSIONS else VERSIONS[-1],"capabilities":{"tools":{}},"serverInfo":{"name":"blacklight-rpa-relay","version":"0.6.0"}})
    if method=="ping":return ok({})
    if method=="tools/list":return ok({"tools":TOOLS})
    if method=="tools/call":
        try:
            name=params.get("name"); args=obj(params.get("arguments",{}))
            if name in ("get_top_products","publish_video"):data=store.enqueue(name,args)
            elif name=="get_task_status":keys(args,["job_id"]);data=store.status(args.get("job_id"))
            elif name=="get_devices":keys(args,[]);data=store.devices()
            else:raise ValueError("unknown tool")
            return ok({"content":[{"type":"text","text":json.dumps(data,ensure_ascii=False)}],"structuredContent":data})
        except ValueError as e:return ok({"isError":True,"content":[{"type":"text","text":str(e)}]})
    return {"jsonrpc":"2.0","id":mid,"error":{"code":-32601,"message":"Method not found"}}

class API(BaseHTTPRequestHandler):
    server_version="BlacklightRelay/0.6"
    def setup(self):
        super().setup();self.connection.settimeout(30)
    def log_message(self,*a):pass  # no query strings, tokens or task data in access logs
    def out(self,data=None,status=200):
        raw=json.dumps(data,ensure_ascii=False,separators=(",",":")).encode() if data is not None else b""
        self.send_response(status);self.send_header("Cache-Control","no-store");self.send_header("X-Content-Type-Options","nosniff")
        if raw:self.send_header("Content-Type","application/json; charset=utf-8")
        origin=self.headers.get("Origin","")
        if self.path.startswith("/api/worker/") and re.fullmatch(r"chrome-extension://[a-p]{32}",origin):
            self.send_header("Access-Control-Allow-Origin",origin);self.send_header("Vary","Origin")
        self.send_header("Content-Length",str(len(raw)));self.end_headers()
        if raw:self.wfile.write(raw)
    def allowed_origin(self,worker=False):
        origin=self.headers.get("Origin")
        return not origin or (worker and re.fullmatch(r"chrome-extension://[a-p]{32}",origin)) or origin in self.server.origins
    def authorized(self,worker=False):
        expected=self.server.worker if worker else self.server.operator
        given=self.headers.get("Authorization","")
        return self.allowed_origin(worker) and hmac.compare_digest(given.encode(),("Bearer "+expected).encode())
    def body(self,limit):
        if self.headers.get_content_type()!="application/json":raise ValueError("application/json required")
        try:n=int(self.headers.get("Content-Length","0"))
        except ValueError:raise ValueError("invalid content length")
        if not 0<n<=limit:raise ValueError("request exceeds size limit or empty")
        return obj(json.loads(self.rfile.read(n)))
    def do_GET(self):
        if self.path=="/healthz":self.out({"ok":True,"version":"0.6.0"})
        elif self.path=="/mcp":self.out({"error":"SSE stream not implemented; use POST JSON"},405)
        else:self.out({"error":"not found"},404)
    def do_DELETE(self):self.out({"error":"stateless endpoint"},405)
    def do_OPTIONS(self):
        if self.path.startswith("/api/worker/") and self.allowed_origin(True):
            self.send_response(204);origin=self.headers.get("Origin","")
            if origin:self.send_header("Access-Control-Allow-Origin",origin)
            self.send_header("Access-Control-Allow-Methods","POST, OPTIONS");self.send_header("Access-Control-Allow-Headers","authorization,content-type");self.send_header("Vary","Origin");self.send_header("Content-Length","0");self.end_headers()
        else:self.out({"error":"not allowed"},403)
    def do_POST(self):
        worker=self.path.startswith("/api/worker/")
        if not self.authorized(worker):self.out({"error":"unauthorized"},401);return
        try:
            if self.path=="/mcp":
                result=handle_mcp(self.server.store,self.body(MAX_REQUEST));self.out(result,200 if result is not None else 202)
            elif self.path=="/api/worker/claim":self.out(self.server.store.claim(self.body(MAX_REQUEST)))
            elif (m:=re.fullmatch(r"/api/worker/jobs/([a-f0-9]{32})/finish",self.path)):self.out(self.server.store.finish(m[1],self.body(MAX_RESULT)))
            else:self.out({"error":"not found"},404)
        except (ValueError,TypeError,json.JSONDecodeError) as e:self.out({"error":str(e)},400)
        except (BrokenPipeError,ConnectionResetError):pass
        except Exception:self.out({"error":"server error; inspect original task"},500)

def create_server(bind,port,db,operator,worker,origins=()):
    if len(operator)<32 or len(worker)<32 or operator==worker or "REPLACE_" in operator or "REPLACE_" in worker:raise ValueError("distinct operator and worker tokens (>=32 characters) required")
    s=ThreadingHTTPServer((bind,port),API);s.store=Store(db);s.operator=operator;s.worker=worker;s.origins=set(origins);return s
def main():
    ap=argparse.ArgumentParser();ap.add_argument("--bind",default=os.getenv("BLACKLIGHT_BIND","127.0.0.1"));ap.add_argument("--port",type=int,default=int(os.getenv("BLACKLIGHT_PORT","8765")));ap.add_argument("--db",default=os.getenv("BLACKLIGHT_DB","data/blacklight.sqlite3"));a=ap.parse_args()
    os.umask(0o077)
    server=create_server(a.bind,a.port,a.db,os.getenv("BLACKLIGHT_OPERATOR_TOKEN",""),os.getenv("BLACKLIGHT_WORKER_TOKEN",""),[x.strip() for x in os.getenv("BLACKLIGHT_MCP_ORIGINS","").split(",") if x.strip()])
    print(f"Blacklight Relay listening on {a.bind}:{a.port}",flush=True);server.serve_forever()
if __name__=="__main__":main()
