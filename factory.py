#!/usr/bin/env python3
"""Blacklight Video Factory v0.3 | reusable, offline-first orchestration.

No live side effects: host executes validated tool calls only after real approval.
SQLite transactions protect concurrent task and intent writes. SHA-chained events
are tamper-evident, not a cryptographic signature or substitute for platform receipts.
"""
import argparse, datetime as dt, hashlib, json, pathlib, re, sqlite3, sys, uuid
from decimal import Decimal, InvalidOperation
from zoneinfo import ZoneInfo

VERSION="0.3.0"
PHASES=("product","references","script","storyboard","lock","quote","generation_approval","generation_intent","job","generation_result","qa","stock_recheck","publication_approval","publication_intent","submission","publication_result")
class Guard(ValueError): pass
def require(cond,msg):
    if not cond: raise Guard(msg)
def fields(d,*keys):
    for k in keys: require(k in d and d[k] is not None and d[k]!="",f"missing {k}")
def canon(x):return json.dumps(x,ensure_ascii=False,sort_keys=True,separators=(",",":"),allow_nan=False)
def sha(x):return hashlib.sha256(canon(x).encode()).hexdigest()
def valid_sha(x):return isinstance(x,str) and re.fullmatch(r"[0-9a-f]{64}",x) is not None
def product_id(x):return isinstance(x,str) and re.fullmatch(r"\d{10,30}",x) is not None
def point(x):return type(x) is int and x>=0
def money(v):
    try:
        require(not isinstance(v,bool),"invalid amount")
        d=Decimal(str(v)); require(d.is_finite() and d>=0,"invalid amount")
        return d
    except (InvalidOperation,ValueError,TypeError) as e:raise Guard("invalid amount") from e
def ts(v):
    try:
        t=dt.datetime.fromisoformat(v);require(t.tzinfo is not None,"timestamp needs timezone");return t
    except (TypeError,ValueError) as e:raise Guard("invalid timestamp") from e
def now():return dt.datetime.now(dt.timezone.utc).isoformat()
def read_json(path):return json.loads(pathlib.Path(path).read_text(encoding="utf-8"))
def write_json(path,data):pathlib.Path(path).write_text(json.dumps(data,ensure_ascii=False,indent=2)+"\n",encoding="utf-8")
def file_sha(path):
    h=hashlib.sha256()
    with open(path,"rb") as f:
        for chunk in iter(lambda:f.read(1024*1024),b""):h.update(chunk)
    return h.hexdigest()
def no_secrets(obj):
    if isinstance(obj,dict):
        for k,v in obj.items():
            require(not re.search(r"(^|[_-])(token|cookie|password|secret|authorization|api[_-]?key)([_-]|$)",k,re.I),"do not put credentials in receipts")
            no_secrets(v)
    elif isinstance(obj,list):
        for v in obj:no_secrets(v)
    elif isinstance(obj,str):
        require(not re.search(r"(?i)\bBearer\s+[\w.-]{12,}|https?://[^\s/]+:[^\s/@]+@",obj),"do not persist credentials")
def open_db(path):
    p=pathlib.Path(path);p.parent.mkdir(parents=True,exist_ok=True)
    c=sqlite3.connect(p,timeout=15,isolation_level=None);c.row_factory=sqlite3.Row
    c.execute("PRAGMA foreign_keys=ON");c.execute("PRAGMA journal_mode=WAL")
    c.executescript("""
    CREATE TABLE IF NOT EXISTS tasks(id TEXT PRIMARY KEY, product_id TEXT NOT NULL, account TEXT NOT NULL, version TEXT NOT NULL, data TEXT NOT NULL, UNIQUE(product_id,account,version));
    CREATE TABLE IF NOT EXISTS events(task_id TEXT NOT NULL, seq INTEGER NOT NULL, phase TEXT NOT NULL, payload TEXT NOT NULL, prev TEXT NOT NULL, digest TEXT NOT NULL, PRIMARY KEY(task_id,seq), UNIQUE(task_id,phase), FOREIGN KEY(task_id) REFERENCES tasks(id));
    CREATE TABLE IF NOT EXISTS unique_refs(kind TEXT NOT NULL, ref TEXT NOT NULL, task_id TEXT NOT NULL, PRIMARY KEY(kind,ref), FOREIGN KEY(task_id) REFERENCES tasks(id));
    """)
    return c
def atomic(c,fn):
    c.execute("BEGIN IMMEDIATE")
    try:
        r=fn();c.execute("COMMIT");return r
    except BaseException:c.execute("ROLLBACK");raise
def load_task(c,tid):
    t=c.execute("SELECT data FROM tasks WHERE id=?",(tid,)).fetchone();require(t is not None,"task not found")
    d=json.loads(t["data"]);p=sha(d);e={}
    for idx,row in enumerate(c.execute("SELECT * FROM events WHERE task_id=? ORDER BY seq",(tid,)),1):
        v=json.loads(row["payload"]);s=row["phase"]
        require(row["seq"]==idx and s==PHASES[idx-1] and row["prev"]==p,"ledger order/hash mismatch")
        p=sha({"phase":s,"data":v,"prev":p});require(p==row["digest"],"ledger tampered")
        e[s]=v
    return d,e,p
def create_task(c,pid,account,version,business_date,model="happywan",resolution="720P",ratio="9:16",mode="sell"):
    require(product_id(pid),"exact digit string product ID required");require(account.strip() and version.strip(),"account/version required")
    dt.date.fromisoformat(business_date);require(mode in ("sell","recap"),"invalid mode")
    d={"id":uuid.uuid4().hex,"product_id":pid,"account":account,"version":version,"business_date":business_date,"model":model,"resolution":resolution,"ratio":ratio,"mode":mode,"created_at":now()}
    def op():
        row=c.execute("SELECT id FROM tasks WHERE product_id=? AND account=? AND version=?",(pid,account,version)).fetchone()
        if row:return row["id"],"existing"
        # A new creative version may never silently bypass an unresolved remote action.
        for row in c.execute("SELECT id FROM tasks WHERE product_id=? AND account=?",(pid,account)):
            _,ev,_=load_task(c,row["id"])
            require(not ("generation_intent" in ev and "generation_result" not in ev),"prior generation unresolved: reconcile original job before new version")
            require(not ("publication_intent" in ev and "publication_result" not in ev),"prior publication unresolved: reconcile original work before new version")
        c.execute("INSERT INTO tasks VALUES(?,?,?,?,?)",(d["id"],pid,account,version,canon(d)));return d["id"],"new"
    return atomic(c,op)
def check_product(p,t,at=None):
    fields(p,"product_id","name","price","stock","sale_end","use_window","terms","scope","checked_at","source","assets","locations")
    require(p["product_id"]==t["product_id"],"wrong product")
    require(point(p["stock"]),"invalid stock");money(p["price"]);check=ts(p["checked_at"]);end=ts(p["sale_end"])
    require(isinstance(p["assets"],list) and p["assets"],"missing real product asset")
    for asset in p["assets"]: fields(asset,"name","sha256","origin");require(valid_sha(asset["sha256"]),"bad real asset hash")
    require(isinstance(p["locations"],list),"locations must be list (unknown empty allowed)")
    for loc in p["locations"]:fields(loc,"name","address","type")
    fields(p,"extra_fee","extra_fee_terms");money(p["extra_fee"])
    if at is not None:require(check<=at,"future inventory check")
    return check,end
def live(p,at):
    require(p["stock"]>0,"sold out");require(at<ts(p["sale_end"]),"sale expired (exact time)");require(p.get("status")=="on_sale","not verified on sale")
def bind(d,q,keys):require(all(d.get(k)==q.get(k) for k in keys),"binding mismatch: "+",".join(keys))
def validate(t,r,s,d):
    require(isinstance(d,dict),"receipt must be object");no_secrets(d);fields(d,"product_id");require(d["product_id"]==t["product_id"],"wrong product")
    if s=="product":check_product(d,t);fields(d,"status");require(d["status"] in ("on_sale","off_sale","unknown"),"invalid sale status")
    elif s=="references":
        fields(d,"candidates","choice","rationale","adaptation");require(d["candidates"],"no candidate")
        for x in d["candidates"]:
            fields(x,"url","source","checked_at","heat","evidence","rights","viewed");ts(x["checked_at"]);require(x["url"].startswith("https://"),"need original link")
            require(x["rights"] in ("analysis_only","authorized","own"),"reference use unclear")
            require(isinstance(x["heat"],dict) and x["heat"].get("verified") in (True,False),"heat verification required")
        require(d["choice"] in [x["url"] for x in d["candidates"]],"selected unmatched reference")
    elif s=="script":
        fields(d,"hook","payoff","duration_seconds","shots","title","mode","actual_facts","approval_ref","disclosure")
        require(d["mode"]==t["mode"],"wrong mode")
        if t["mode"]=="sell":live(r["product"],ts(r["product"]["checked_at"]))
        else:fields(d,"recap_approval_ref")
        require(2<=d["duration_seconds"]<=120,"invalid duration");last=0;ids=[]
        for sh in d["shots"]:
            fields(sh,"id","start","end","visual","camera","sound","action");require(abs(sh["start"]-last)<1e-6 and sh["end"]>sh["start"],"shot gap/overlap");last=sh["end"];ids.append(sh["id"])
        require(abs(last-d["duration_seconds"])<1e-6 and len(set(ids))==len(ids),"timeline mismatch")
        f=d["actual_facts"];p=r["product"];require(money(f.get("price"))==money(p["price"]) and money(f.get("extra_fee"))==money(p["extra_fee"]) and f.get("sale_end")==p["sale_end"],"script facts conflict")
        if money(p["extra_fee"])>0:require(d["disclosure"].get("fee_in_first_price_reveal") is True,"fee must be visible from first price")
    elif s=="storyboard":
        fields(d,"frames","reference_assets","approval_ref")
        ids={sh["id"] for sh in r["script"]["shots"]};seen=set()
        for f in d["frames"]:
            fields(f,"shot_id","status","source");require(f["shot_id"] in ids and f["shot_id"] not in seen,"frame ID mismatch");seen.add(f["shot_id"])
            require(f["status"] in ("rendered","planned_only"),"invalid frame status")
            if f["status"]=="rendered":require(valid_sha(f.get("sha256")),"missing actual frame hash")
        require(seen==ids,"storyboard incomplete")
        for a in d["reference_assets"]:
            fields(a,"kind","sha256","origin","rights");require(valid_sha(a["sha256"]),"reference hash invalid")
            require(a["kind"] in ("reference_image","reference_video","reference_audio","first_frame","last_frame","exact_product_art"),"unsupported asset role")
            if a["kind"] in ("reference_audio","reference_video"):require(a["rights"] in ("own","authorized"),"source media not authorized")
    elif s=="lock":
        fields(d,"project_id","revision","draft_sha256","manifest_sha256","passed","evidence","mcp_build","batch_ids")
        require(d["passed"] is True and valid_sha(d["draft_sha256"]) and valid_sha(d["manifest_sha256"]),"preflight/lock blocked")
        require(d["batch_ids"] and len(d["batch_ids"])==len(set(d["batch_ids"])),"bad batches")
    elif s=="quote":
        fields(d,"quote_id","project_id","manifest_sha256","points","model","resolution","ratio","duration_seconds","terms","expires_at","media","evidence","fixed_price")
        bind(d,r["lock"],("project_id","manifest_sha256"));require(d["model"]==t["model"] and d["resolution"]==t["resolution"] and d["ratio"]==t["ratio"],"model spec changed")
        require(d["duration_seconds"]==r["script"]["duration_seconds"] and point(d["points"]) and d["points"]>0,"invalid quote")
        require(d.get("estimate_only") is False,"formal quote required");ts(d["expires_at"])
        require(d["fixed_price"].get("points")==d["points"] and d["fixed_price"].get("model")==d["model"],"fixed price mismatch")
        expected={(a["kind"],a["sha256"]) for a in r["storyboard"]["reference_assets"] if a["kind"]!="exact_product_art"}
        received={(a.get("kind"),a.get("sha256")) for a in d["media"]};require(expected<=received,"reference file missing from actual quote")
    elif s in ("generation_approval","generation_intent","job"):
        q=r["quote"];fields(d,"quote_id","manifest_sha256","points","project_id");bind(d,q,("quote_id","manifest_sha256","points","project_id"))
        if s=="generation_approval":
            fields(d,"approval_ref","approved_at","approved","terms_accepted");require(d["approved"] is True and d["terms_accepted"] is True and ts(d["approved_at"])<ts(q["expires_at"]),"approval missing or quote expired")
        elif s=="generation_intent":
            fields(d,"intent_at","idempotency_key");require(ts(d["intent_at"])<ts(q["expires_at"]),"quote expired before submission")
        else:fields(d,"job_id","evidence");require(d.get("state") in ("queued","waiting","running","succeeded","failed"),"unknown job state")
    elif s=="generation_result":
        fields(d,"job_id","status","charged_points","evidence")
        bind(d,r["job"],("job_id",));require(d["status"] in ("succeeded","failed"),"not terminal");require(point(d["charged_points"]) and d["charged_points"]<=r["quote"]["points"],"charge invalid")
        if d["status"]=="succeeded":fields(d,"video_sha256","bytes","duration_seconds");require(valid_sha(d["video_sha256"]) and point(d["bytes"]) and d["bytes"]>0,"invalid video receipt")
    elif s=="qa":
        require(r["generation_result"]["status"]=="succeeded","failed generation cannot proceed")
        fields(d,"raw_sha256","publish_sha256","cover_vertical_sha256","cover_horizontal_sha256","duration_seconds","title","description","hashtags","checks","ai_disclosed","evidence")
        require(d["raw_sha256"]==r["generation_result"]["video_sha256"] and all(valid_sha(d[k]) for k in ("publish_sha256","cover_vertical_sha256","cover_horizontal_sha256")),"asset binding invalid")
        require(abs(d["duration_seconds"]-r["script"]["duration_seconds"])<=1,"duration mismatch")
        c=d["checks"];require(all(c.get(k)=="pass" for k in ("price","extra_fee","product","rules","cover_safe_zone","decode","copyright")),"essential QA blocked")
        require(c.get("audio") in ("pass","unknown") and c.get("motion") in ("pass","unknown"),"known audio/visual defect")
        require(d["ai_disclosed"] is True,"AI disclosure missing")
        if c.get("audio")=="unknown" or c.get("motion")=="unknown":fields(d,"accepted_verification_limits_ref")
    elif s=="stock_recheck":
        check_product(d,t);p=r["product"];require(ts(d["checked_at"])>=ts(p["checked_at"]),"not a new check")
        require(all(d[k]==p[k] for k in ("sale_end","use_window","terms","locations","extra_fee_terms")) and money(d["price"])==money(p["price"]) and money(d["extra_fee"])==money(p["extra_fee"]),"offer changed; revise")
        if t["mode"]=="sell":live(d,ts(d["checked_at"]))
    elif s=="publication_approval":
        fields(d,"approved","approval_ref","account","publish_sha256","mode","paid_traffic","target","approved_at")
        require(d["approved"] is True and d["paid_traffic"] is False and d["account"]==t["account"] and d["publish_sha256"]==r["qa"]["publish_sha256"],"unapproved publication or wrong asset/account")
        ts(d["approved_at"]);require(d["mode"] in ("direct_coupon","mall_poi","recap"),"invalid promotion mode")
        if t["mode"]=="recap":require(d["mode"]=="recap" and d["target"]=="none","recap cannot attach a sellable link")
        elif d["mode"]=="direct_coupon":require(d["target"]==t["product_id"],"wrong exact coupon")
        elif d["mode"]=="mall_poi":
            require(d["target"] in r["stock_recheck"]["locations"] and d["target"]["type"]=="mall","wrong mall POI");fields(d,"poi_only_approval_ref")
        else:raise Guard("sell campaign needs direct SKU or approved mall POI")
    elif s=="publication_intent":
        fields(d,"account","publish_sha256","mode","target","intent_at","duplicate_check_evidence")
        p=r["publication_approval"];bind(d,p,("account","publish_sha256","mode","target"))
        delta=ts(d["intent_at"])-ts(r["stock_recheck"]["checked_at"]);require(dt.timedelta(0)<=delta<=dt.timedelta(minutes=30),"stock recheck stale")
        if t["mode"]=="sell":live(r["stock_recheck"],ts(d["intent_at"]))
        if d["mode"]=="direct_coupon":
            # The draft may retain media and copy but lose the native coupon on reopen.
            # Only a fresh readback of the selected anchor in the actual form counts.
            f=d.get("coupon_readback")
            require(isinstance(f,dict),"missing live coupon readback; reopen invalidates prior selection")
            fields(f,"source","account","anchor_type","product_id","product_name","price","observed_at","last_context_change_at","evidence")
            require(f["source"]=="live_form" and f["anchor_type"]=="groupbuy","native group-buy selection not verified in current form")
            require(f["account"]==p["account"] and f["product_id"]==p["target"],"current form account or exact coupon mismatch")
            stock=r["stock_recheck"]
            require(f["product_name"]==stock["name"] and money(f["price"])==money(stock["price"]),"current form coupon name or price mismatch")
            observed=ts(f["observed_at"]);changed=ts(f["last_context_change_at"]);intent=ts(d["intent_at"])
            require(changed<=observed and ts(p["approved_at"])<=observed<=intent,"coupon readback predates context change or final approval")
            require(intent-observed<=dt.timedelta(minutes=2),"coupon readback stale; inspect current form again")
    elif s=="submission":
        fields(d,"work_id","account","publish_sha256","evidence");bind(d,r["publication_intent"],("account","publish_sha256"))
        require(product_id(d["work_id"]),"work ID not exact digit string")
    elif s=="publication_result":
        fields(d,"work_id","account","title","url","status","mode","target","ai_disclosed","evidence")
        bind(d,r["submission"],("work_id","account"));bind(d,r["publication_approval"],("mode","target"));require(d["title"]==r["qa"]["title"] and d["status"]=="public" and d["url"]=="https://www.douyin.com/video/"+d["work_id"] and d["ai_disclosed"] is True,"not verified public work")
def record(c,tid,phase,data):
    def op():
        t,r,p=load_task(c,tid)
        if phase in r:
            require(r[phase]==data,"immutable receipt; reconcile original");return {"recorded":False,"next":next_step(t,r)}
        require(len(r)<len(PHASES) and PHASES[len(r)]==phase,"out of order")
        validate(t,r,phase,data)
        if phase in ("generation_intent","job","submission"):
            key={"generation_intent":"quote_id","job":"job_id","submission":"work_id"}[phase]
            try:c.execute("INSERT INTO unique_refs VALUES(?,?,?)",(key,data[key],tid))
            except sqlite3.IntegrityError as e:raise Guard("remote reference already used in another task") from e
        dig=sha({"phase":phase,"data":data,"prev":p});c.execute("INSERT INTO events VALUES(?,?,?,?,?,?)",(tid,len(r)+1,phase,canon(data),p,dig));r[phase]=data
        return {"recorded":True,"next":next_step(t,r)}
    return atomic(c,op)
def next_step(t,r):
    if "generation_result" in r and r["generation_result"]["status"]=="failed":return {"phase":"terminal","action":"report provider failure; do not auto-retry"}
    if len(r)==len(PHASES):return {"phase":"complete","url":r["publication_result"]["url"]}
    s=PHASES[len(r)]
    action={"generation_approval":"obtain explicit approval of exact quote and terms","generation_intent":"persist intent then submit exactly once if newly created","job":"reconcile original quote: record exact returned job; no blind resubmit","generation_result":"poll original job_id only; deliver result","publication_approval":"obtain actual publication consent; direct coupon preferred","publication_intent":"verify the current form after every reopen; record fresh exact coupon readback then persist intent and submit once only if newly created","submission":"reconcile original submission; no blind re-publish","publication_result":"verify public URL/account/coupon; wait if reviewing"}.get(s,"perform this phase and record actual evidence")
    return {"phase":s,"action":action}
def rank(rows,date,scope,top,at,min_days=0,exclude=()):
    require(type(top) is int and top>0 and type(min_days) is int and min_days>=0,"invalid filter");require(isinstance(rows,list),"ranking must be list")
    dt.date.fromisoformat(date);at=ts(at);seen=set();accepted=[];skipped=[]
    for r in rows:
        fields(r,"product_id","date","scope","sales_amount","sales_count")
        pid=r["product_id"];require(product_id(pid) and pid not in seen,"bad/duplicate SKU");seen.add(pid)
        require(r["date"]==date and r["scope"]==scope,"mixed date or scope")
        amt=money(r["sales_amount"]);require(point(r["sales_count"]),"bad sales count")
        accepted.append((amt,r))
    ranked=sorted(accepted,key=lambda r:(-r[0],r[1]["product_id"]))[:top]
    eligible=[]
    for i,(_,x) in enumerate(ranked,1):
        x={**x,"rank":i};reason=None
        if x["product_id"] in exclude:reason="already produced"
        elif not point(x.get("stock")) or not x.get("sale_end") or x.get("status")!="on_sale":reason="live product facts missing"
        elif x["stock"]==0:reason="sold out"
        elif ts(x["sale_end"])<=at+dt.timedelta(days=min_days):reason="not enough remaining sale time"
        if reason:skipped.append({**x,"reason":reason})
        else:eligible.append(x)
    return {"date":date,"scope":scope,"top":top,"eligible":eligible,"skipped":skipped}
def history(c,account=None):
    rows=c.execute("SELECT id FROM tasks"+(" WHERE account=?" if account is not None else ""), (account,) if account is not None else ())
    output=[]
    for row in rows:
        t,r,_=load_task(c,row["id"])
        output.append({"task_id":t["id"],"product_id":t["product_id"],"account":t["account"],"creative_version":t["version"],"next":next_step(t,r),"made":r.get("generation_result",{}).get("status")=="succeeded","published":r.get("publication_result",{}).get("status")=="public"})
    return output
def cli():
    p=argparse.ArgumentParser(description=__doc__);p.add_argument("--db",default="work/factory.sqlite");a=p.add_subparsers(dest="cmd",required=True)
    n=a.add_parser("init");n.add_argument("--product-id",required=True);n.add_argument("--account",required=True);n.add_argument("--creative-version",default="v1");n.add_argument("--date",required=True);n.add_argument("--model",default="happywan");n.add_argument("--resolution",default="720P");n.add_argument("--ratio",default="9:16");n.add_argument("--mode",default="sell")
    for name in ("status","next","record","dispatch"):
        n=a.add_parser(name);n.add_argument("task_id")
        if name=="record":n.add_argument("phase",choices=PHASES);n.add_argument("receipt")
    n=a.add_parser("history");n.add_argument("--account");n=a.add_parser("rank");n.add_argument("receipt");n.add_argument("--date",required=True);n.add_argument("--scope",required=True);n.add_argument("--top",type=int,default=20);n.add_argument("--at",required=True);n.add_argument("--min-days",type=int,default=0);n.add_argument("--exclude",nargs="*",default=[]);n.add_argument("--exclude-made-account")
    n=a.add_parser("hash");n.add_argument("file")
    n=a.add_parser("demo");n.add_argument("--directory",default="work/demo")
    args=p.parse_args()
    try:
        if args.cmd=="rank":
            excluded=set(args.exclude)
            if args.exclude_made_account:
                c=open_db(args.db)
                excluded.update(x["product_id"] for x in history(c,args.exclude_made_account) if x["made"])
                c.close()
            out=rank(read_json(args.receipt),args.date,args.scope,args.top,args.at,args.min_days,excluded)
        elif args.cmd=="hash":out={"sha256":file_sha(args.file)}
        elif args.cmd=="demo":
            from demo import run;out=run(pathlib.Path(args.directory))
        else:
            c=open_db(args.db)
            if args.cmd=="history":out=history(c,args.account)
            elif args.cmd=="init":
                tid,state=create_task(c,args.product_id,args.account,args.creative_version,args.date,args.model,args.resolution,args.ratio,args.mode);out={"task_id":tid,"state":state}
            elif args.cmd=="record":out=record(c,args.task_id,args.phase,read_json(args.receipt))
            else:
                t,r,_=load_task(c,args.task_id)
                if args.cmd=="status":out={"task":t,"completed":list(r),"next":next_step(t,r)}
                elif args.cmd=="next":out=next_step(t,r)
                else:
                    from host_bridge import plan;out=plan(t,r)
            c.close()
        print(json.dumps(out,ensure_ascii=False,indent=2))
    except (Guard,ValueError,KeyError,TypeError,OSError,sqlite3.Error) as e:print("BLOCKED:",e,file=sys.stderr);return 2
    return 0
if __name__=="__main__":sys.exit(cli())
