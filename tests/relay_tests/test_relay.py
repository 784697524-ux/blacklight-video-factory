import asyncio,json,tempfile,threading,time,unittest,urllib.request,urllib.error
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor
from relay.server import Store,create_server,handle_mcp,normalize
OP="operator-fixture-"+"a"*40
WK="worker-fixture-"+"b"*40
D="test-chrome"
def mcp(store,name,args):
    return handle_mcp(store,{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":name,"arguments":args}})["result"]
def rank(req="rank1"):
    return {"device_id":D,"request_id":req,"limit":3,"details":True}
def post(origin,path,token,data,extra=None):
    h={"Content-Type":"application/json","Authorization":"Bearer "+token}
    h.update(extra or {})
    req=urllib.request.Request(origin+path,data=json.dumps(data).encode(),headers=h)
    try:
        with urllib.request.urlopen(req,timeout=10) as r:return r.status,json.loads(r.read() or b"null")
    except urllib.error.HTTPError as e:return e.code,json.loads(e.read() or b"null")
class StoreTests(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory();self.path=Path(self.tmp.name)/"jobs.db";self.s=Store(self.path)
    def tearDown(self):self.tmp.cleanup()
    def test_rank_and_idempotency(self):
        one=self.s.enqueue("get_top_products",rank())
        self.assertEqual(one["job_id"],self.s.enqueue("get_top_products",rank())["job_id"])
        with self.assertRaises(ValueError):self.s.enqueue("get_top_products",{**rank(),"limit":4})
        job=self.s.claim({"device_id":D})["job"];self.assertEqual(job["id"],one["job_id"])
        self.assertIsNone(self.s.claim({"device_id":D})["job"])
        receipt={"device_id":D,"claim_token":job["claim_token"],"status":"succeeded","result":{"products":[{"product_id":"000000000000001"}]}}
        self.assertEqual(self.s.finish(job["id"],receipt)["state"],"succeeded")
        self.assertEqual(self.s.finish(job["id"],receipt)["state"],"succeeded")
        self.assertEqual(Store(self.path).status(job["id"])["result"],receipt["result"])
        with self.assertRaises(ValueError):self.s.finish(job["id"],{**receipt,"status":"failed"})
    def test_concurrent_claim(self):
        self.s.enqueue("get_top_products",rank())
        with ThreadPoolExecutor(max_workers=8) as pool: jobs=list(pool.map(lambda _:self.s.claim({"device_id":D})["job"],range(8)))
        self.assertEqual(sum(bool(j) for j in jobs),1)
    def test_only_target_device_and_token(self):
        j=self.s.enqueue("get_top_products",rank())
        self.assertIsNone(self.s.claim({"device_id":"other"})["job"])
        job=self.s.claim({"device_id":D})["job"]
        with self.assertRaises(ValueError):self.s.finish(job["id"],{"device_id":D,"claim_token":"incorrect","status":"succeeded"})
        self.assertEqual(self.s.status(j["job_id"])["state"],"running")
    def test_expire_no_retry(self):
        j=self.s.enqueue("get_top_products",rank())
        self.s.claim({"device_id":D})
        with self.s.conn() as c:c.execute("UPDATE jobs SET claimed=? WHERE id=?",(time.time()-7300,j["job_id"]))
        self.assertEqual(self.s.status(j["job_id"])["state"],"unknown")
        self.assertIsNone(self.s.claim({"device_id":D})["job"])
    def test_publish_validation(self):
        base={"device_id":D,"request_id":"pub1","asset_id":"a"*64,"platforms":["douyin"],"accounts":{"douyin":"Fixture"}}
        args=normalize("publish_video",base)[2];self.assertEqual(args["mode"],"prepare")
        for bad in [{"accounts":{}},{"promotion":{"mode":"product","id":1234567890123456}},{"platforms":["unknown"]},{"asset_id":"C:/video.mp4"},{"extra":"eval"}]:
            with self.assertRaises(ValueError):normalize("publish_video",{**base,**bad})
        out=normalize("publish_video",{**base,"promotion":{"mode":"product","id":"1234567890123456"}})[2]
        self.assertEqual(out["promotion"]["id"],"1234567890123456")
    def test_rank_validation(self):
        for bad in [{"limit":0},{"limit":True},{"range":"month"},{"screenshots":"false"},{"details":1}]:
            with self.assertRaises(ValueError):normalize("get_top_products",{**rank(),**bad})
    def test_devices_online(self):
        self.s.claim({"device_id":D,"asset_id":"b"*64,"accounts":{"douyin":"Fixture"}})
        row=self.s.devices()["devices"][0];self.assertTrue(row["online"]);self.assertEqual(row["asset_id"],"b"*64)
        self.assertNotIn("claim_token",row)
class HTTPTests(unittest.TestCase):
    def test_http_and_sdk(self):
        with tempfile.TemporaryDirectory() as tmp:
            server=create_server("127.0.0.1",0,Path(tmp)/"db",OP,WK)
            thread=threading.Thread(target=server.serve_forever,daemon=True);thread.start()
            origin="http://127.0.0.1:"+str(server.server_address[1])
            rpc={"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"get_top_products","arguments":rank()}}
            try:
                self.assertEqual(post(origin,"/mcp",WK,rpc)[0],401)
                self.assertEqual(post(origin,"/mcp",OP,rpc,{"Origin":"https://evil.invalid"})[0],401)
                self.assertEqual(post(origin,"/api/worker/claim",OP,{"device_id":D})[0],401)
                code,res=post(origin,"/mcp",OP,rpc);self.assertEqual(code,200);jobid=res["result"]["structuredContent"]["job_id"]
                code,body=post(origin,"/api/worker/claim",WK,{"device_id":D});self.assertEqual(body["job"]["id"],jobid)
                claim=body["job"]["claim_token"]
                code,res=post(origin,f"/api/worker/jobs/{jobid}/finish",WK,{"device_id":D,"claim_token":claim,"status":"succeeded","result":{"count":3}});self.assertEqual(code,200)
                self.assertEqual(res["state"],"succeeded")
                try:
                    import httpx
                    from mcp import ClientSession
                    from mcp.client.streamable_http import streamablehttp_client
                except ImportError:self.skipTest("optional MCP SDK unavailable; raw JSON-RPC HTTP verified")
                async def sdk():
                    async with streamablehttp_client(origin+"/mcp",headers={"Authorization":"Bearer "+OP},terminate_on_close=False,httpx_client_factory=lambda **kw:httpx.AsyncClient(trust_env=False,**{k:v for k,v in kw.items() if k in ("headers","timeout","auth")})) as (r,w,_):
                        async with ClientSession(r,w) as session:
                            await session.initialize()
                            tools=await session.list_tools();self.assertEqual(len(tools.tools),4)
                            out=await session.call_tool("get_task_status",{"job_id":jobid})
                            self.assertFalse(out.isError);self.assertEqual(out.structuredContent["result"]["count"],3)
                asyncio.run(sdk())
            finally:server.shutdown();server.server_close();thread.join()
if __name__=="__main__":unittest.main()
