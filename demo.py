"""Offline fictitious end-to-end dry run, no actual remote calls."""
import pathlib
from factory import open_db, create_task, record, load_task, next_step, sha, write_json
PID="1880000000000001"
ACCOUNT="演示商家账号（虚构）"
CHECK="2030-01-01T10:00:00+08:00"
END="2030-02-01T00:00:00+08:00"
A=sha("demo asset");V=sha("demo video");P=sha("demo publish file");M=sha("demo manifest");L=sha("demo locked draft")
def fixture():
    p={"product_id":PID,"name":"虚构洗护体验券","price":"88.90","extra_fee":"1.00","extra_fee_terms":"到店核销另付","stock":500,"sale_end":END,"use_window":"2030-01-01—2030-02-01","terms":"指定五件，适用范围以详情为准","scope":"演示范围","checked_at":CHECK,"source":"MOCK_ONLY","assets":[{"name":"mock.jpg","sha256":A,"origin":"mock"}],"locations":[{"name":"虚构商场","address":"虚构地址","type":"mall"}],"status":"on_sale"}
    def d(**kw):return {"product_id":PID,**kw}
    def b(**kw):return d(quote_id="mock-quote",project_id="mock-project",manifest_sha256=M,points=180,**kw)
    q=d(quote_id="mock-quote",project_id="mock-project",manifest_sha256=M,points=180,model="happywan",resolution="720P",ratio="9:16",duration_seconds=24,terms="演示条款",expires_at="2030-01-01T10:30:00+08:00",media=[{"kind":"reference_image","sha256":A}],evidence="MOCK_ONLY",fixed_price={"model":"happywan","points":180},estimate_only=False)
    return [
        ("product",p),
        ("references",d(candidates=[{"url":"https://example.invalid/reference","source":"mock","checked_at":CHECK,"heat":{"verified":False},"evidence":"mock","rights":"analysis_only","viewed":"unknown"}],choice="https://example.invalid/reference",rationale="商品权益驱动冲突",adaptation="原创广告文本")),
        ("script",d(hook="五件怎么洗？",payoff="明确价格与限制",duration_seconds=24,shots=[{"id":"S01","start":0,"end":3,"visual":"金字","camera":"正面","sound":"原创男声","action":"价格出现"},{"id":"S02","start":3,"end":24,"visual":"店铺/规则","camera":"正面","sound":"旁白","action":"展示权益"}],title="演示标题",mode="sell",actual_facts={"price":"88.90","extra_fee":"1.00","sale_end":END},approval_ref="MOCK_ONLY",disclosure={"fee_in_first_price_reveal":True})),
        ("storyboard",d(frames=[{"shot_id":"S01","status":"planned_only","source":"mock"},{"shot_id":"S02","status":"planned_only","source":"mock"}],reference_assets=[{"kind":"reference_image","asset_id":"mock-image","sha256":A,"origin":"mock","rights":"own"}],approval_ref="MOCK_ONLY")),
        ("lock",d(project_id="mock-project",revision=1,draft_sha256=L,manifest_sha256=M,passed=True,evidence="MOCK_ONLY",mcp_build="mock",batch_ids=["B01"])),
        ("quote",q),
        ("generation_approval",b(approved=True,terms_accepted=True,approved_at="2030-01-01T10:02:00+08:00",approval_ref="MOCK_ONLY")),
        ("generation_intent",b(intent_at="2030-01-01T10:03:00+08:00",idempotency_key="mock-key")),
        ("job",b(job_id="mock-job",state="queued",evidence="MOCK_ONLY")),
        ("generation_result",d(job_id="mock-job",status="succeeded",charged_points=180,video_sha256=V,bytes=1024,duration_seconds=24,evidence="MOCK_ONLY")),
        ("qa",d(raw_sha256=V,publish_sha256=P,cover_vertical_sha256=sha("mock vertical"),cover_horizontal_sha256=sha("mock horizontal"),duration_seconds=24,title="演示标题",description="虚构案例 非真实商品",hashtags=["演示"],checks={k:"pass" for k in ("price","extra_fee","product","rules","cover_safe_zone","decode","copyright","audio","motion")},ai_disclosed=True,evidence="MOCK_ONLY")),
        ("stock_recheck",{**p,"checked_at":"2030-01-01T10:10:00+08:00"}),
        ("publication_approval",d(approved=True,approval_ref="MOCK_ONLY",account=ACCOUNT,publish_sha256=P,mode="direct_coupon",target=PID,paid_traffic=False,approved_at="2030-01-01T10:11:00+08:00")),
        ("publication_intent",d(account=ACCOUNT,publish_sha256=P,mode="direct_coupon",target=PID,intent_at="2030-01-01T10:12:00+08:00",duplicate_check_evidence="MOCK_ONLY",coupon_readback={"source":"live_form","account":ACCOUNT,"anchor_type":"groupbuy","product_id":PID,"product_name":p["name"],"price":p["price"],"observed_at":"2030-01-01T10:11:40+08:00","last_context_change_at":"2030-01-01T10:11:30+08:00","evidence":"MOCK_ONLY"})),
        ("submission",d(work_id="7999999999999999999",account=ACCOUNT,publish_sha256=P,evidence="MOCK_ONLY")),
        ("publication_result",d(work_id="7999999999999999999",account=ACCOUNT,title="演示标题",url="https://www.douyin.com/video/7999999999999999999",status="public",mode="direct_coupon",target=PID,ai_disclosed=True,evidence="MOCK_ONLY"))
    ]
def run(path):
    path.mkdir(parents=True,exist_ok=True)
    c=open_db(path/"demo.sqlite");tid,state=create_task(c,PID,ACCOUNT,"mock-only","2030-01-01")
    receipts=path/"receipts";receipts.mkdir(exist_ok=True)
    for i,(phase,data) in enumerate(fixture(),1):
        write_json(receipts/f"{i:02d}_{phase}.json",data);record(c,tid,phase,data)
    t,r,_=load_task(c,tid);c.close()
    return {"mode":"OFFLINE MOCK — not actual payment or publication","task_id":tid,"stage_count":len(r),"result":next_step(t,r),"note":"All IDs and URLs fictitious. No network, payment, or public posting."}
