import copy,tempfile,unittest,sqlite3,pathlib,threading
from factory import *
from demo import fixture,PID,ACCOUNT,run
from host_bridge import plan
class Tests(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory();self.dir=pathlib.Path(self.tmp.name);self.c=open_db(self.dir/"t.sqlite")
        self.tid,_=create_task(self.c,PID,ACCOUNT,"v1","2030-01-01")
        self.rows=fixture()
    def tearDown(self):self.c.close();self.tmp.cleanup()
    def upto(self,n):
        for s,d in self.rows[:n]:record(self.c,self.tid,s,copy.deepcopy(d))
    def fail(self,index,mutate):
        self.upto(index);s,d=self.rows[index];d=copy.deepcopy(d);mutate(d)
        with self.assertRaises(Guard):record(self.c,self.tid,s,d)
    def test_full(self):
        self.upto(16);t,r,_=load_task(self.c,self.tid);self.assertEqual(next_step(t,r)["phase"],"complete")
    def test_out_of_order(self):
        with self.assertRaises(Guard):record(self.c,self.tid,*self.rows[1])
    def test_immutable(self):
        self.upto(1);s,d=self.rows[0];self.assertFalse(record(self.c,self.tid,s,d)["recorded"])
        with self.assertRaises(Guard):record(self.c,self.tid,s,{**d,"stock":999})
    def test_same_task(self):self.assertEqual(create_task(self.c,PID,ACCOUNT,"v1","2030-01-01"),(self.tid,"existing"))
    def test_no_secrets(self):self.fail(0,lambda d:d.update(api_key="do not log"))
    def test_no_real_asset(self):self.fail(0,lambda d:d.update(assets=[]))
    def test_wrong_sku(self):self.fail(0,lambda d:d.update(product_id="1880000000000002"))
    def test_exact_id_string(self):self.fail(0,lambda d:d.update(product_id=int(PID)))
    def test_rule_tz(self):self.fail(0,lambda d:d.update(sale_end="2030-01-01"))
    def test_negative_stock(self):self.fail(0,lambda d:d.update(stock=-1))
    def test_no_extra_fee(self):self.fail(0,lambda d:d.pop("extra_fee"))
    def test_unauthorized_source(self):self.fail(3,lambda d:d["reference_assets"].append({"kind":"reference_audio","sha256":sha("audio"),"origin":"mock","rights":"analysis_only"}))
    def test_sold_out(self):
        s,d=self.rows[0];record(self.c,self.tid,s,{**d,"stock":0})
        record(self.c,self.tid,*self.rows[1])
        with self.assertRaises(Guard):record(self.c,self.tid,*self.rows[2])
    def test_timeline_gap(self):self.fail(2,lambda d:d["shots"][1].update(start=4))
    def test_missing_first_fee(self):self.fail(2,lambda d:d["disclosure"].update(fee_in_first_price_reveal=False))
    def test_wrong_price(self):self.fail(2,lambda d:d["actual_facts"].update(price="12.00"))
    def test_missing_audio_quote(self):self.fail(5,lambda d:d.update(media=[]))
    def test_wrong_media_role(self):self.fail(5,lambda d:d["media"][0].update(kind="reference_audio"))
    def test_history_made(self):
        self.upto(10);self.assertTrue(history(self.c,ACCOUNT)[0]["made"]);self.assertFalse(history(self.c,ACCOUNT)[0]["published"]);self.assertFalse(history(self.c,"wrong"))
    def test_estimate_not_quote(self):self.fail(5,lambda d:d.update(estimate_only=True))
    def test_wrong_model(self):self.fail(5,lambda d:d.update(model="other"))
    def test_quote_inconsistent_amount(self):self.fail(5,lambda d:d.update(points=181))
    def test_terms(self):self.fail(6,lambda d:d.update(terms_accepted=False))
    def test_expired_approval(self):self.fail(6,lambda d:d.update(approved_at="2030-01-01T10:31:00+08:00"))
    def test_approval_exact(self):self.fail(6,lambda d:d.update(points=999))
    def test_intent_no_double(self):
        self.upto(8);s,d=self.rows[7];self.assertFalse(record(self.c,self.tid,s,d)["recorded"])
        t,r,_=load_task(self.c,self.tid);self.assertEqual(plan(t,r)["calls"][0]["tool"],"yingxu_director_status")
        with self.assertRaises(Guard):create_task(self.c,PID,ACCOUNT,"v2","2030-01-01")
    def test_job_wrong(self):self.fail(9,lambda d:d.update(job_id="wrong"))
    def test_cost_excess(self):self.fail(9,lambda d:d.update(charged_points=181))
    def test_failed_terminal(self):
        self.upto(9);s,d=self.rows[9];record(self.c,self.tid,s,{**d,"status":"failed","charged_points":0})
        t,r,_=load_task(self.c,self.tid);self.assertEqual(next_step(t,r)["phase"],"terminal")
        with self.assertRaises(Guard):record(self.c,self.tid,*self.rows[10])
    def test_bad_qa(self):self.fail(10,lambda d:d["checks"].update(price="fail"))
    def test_unknown_audio_needs_consent(self):self.fail(10,lambda d:d["checks"].update(audio="unknown"))
    def test_changed_price(self):self.fail(11,lambda d:d.update(price="99"))
    def test_expired_midnight(self):self.fail(11,lambda d:d.update(checked_at=d["sale_end"]))
    def test_wrong_target(self):self.fail(12,lambda d:d.update(target="1880000000000002"))
    def test_wrong_account(self):self.fail(12,lambda d:d.update(account="wrong"))
    def test_no_paid_traffic(self):self.fail(12,lambda d:d.update(paid_traffic=True))
    def test_stale_stock(self):self.fail(13,lambda d:d.update(intent_at="2030-01-01T11:00:00+08:00"))
    def test_reopened_draft_loses_coupon_despite_restored_assets(self):
        self.upto(13)
        s,d=copy.deepcopy(self.rows[13])
        d["coupon_readback"].update(anchor_type="none",product_id="",product_name="",evidence="MOCK_ONLY: video, copy, both covers, AI statement restored; select product placeholder")
        with self.assertRaises(Guard):record(self.c,self.tid,s,d)
        _,r,_=load_task(self.c,self.tid)
        self.assertNotIn("publication_intent",r)
        # Reattach in the same draft, read actual full SKU again; no media upload or new task.
        s,corrected=copy.deepcopy(self.rows[13])
        self.assertTrue(record(self.c,self.tid,s,corrected)["recorded"])
        self.assertFalse(record(self.c,self.tid,s,corrected)["recorded"])
    def test_coupon_missing_live_readback(self):self.fail(13,lambda d:d.pop("coupon_readback"))
    def test_coupon_wrong_account(self):self.fail(13,lambda d:d["coupon_readback"].update(account="wrong"))
    def test_coupon_wrong_id(self):self.fail(13,lambda d:d["coupon_readback"].update(product_id="1880000000000002"))
    def test_coupon_wrong_name(self):self.fail(13,lambda d:d["coupon_readback"].update(product_name="wrong"))
    def test_coupon_wrong_price(self):self.fail(13,lambda d:d["coupon_readback"].update(price="0.01"))
    def test_coupon_search_candidate_not_selected(self):self.fail(13,lambda d:d["coupon_readback"].update(source="search_result"))
    def test_coupon_readback_before_reopen(self):self.fail(13,lambda d:d["coupon_readback"].update(last_context_change_at="2030-01-01T10:11:59+08:00"))
    def test_coupon_readback_before_approval(self):self.fail(13,lambda d:d["coupon_readback"].update(last_context_change_at="2030-01-01T10:10:00+08:00",observed_at="2030-01-01T10:10:59+08:00"))
    def test_coupon_readback_future(self):self.fail(13,lambda d:d["coupon_readback"].update(observed_at="2030-01-01T10:12:01+08:00"))
    def test_coupon_stale_readback(self):self.fail(13,lambda d:d.update(intent_at="2030-01-01T10:14:00+08:00"))
    def test_publication_no_double(self):
        self.upto(14);s,d=self.rows[13];self.assertFalse(record(self.c,self.tid,s,d)["recorded"])
        t,r,_=load_task(self.c,self.tid);self.assertEqual(plan(t,r)["phase"],"submission");self.assertEqual(plan(t,r)["calls"],[])
        with self.assertRaises(Guard):create_task(self.c,PID,ACCOUNT,"v2","2030-01-01")
    def test_reviewing_not_public(self):self.fail(15,lambda d:d.update(status="reviewing"))
    def test_public_link_wrong(self):self.fail(15,lambda d:d.update(url="https://example.invalid"))
    def test_public_coupon_wrong(self):self.fail(15,lambda d:d.update(target="1880000000000002"))
    def test_tamper(self):
        self.upto(1);self.c.execute("UPDATE events SET payload='{}'")
        with self.assertRaises(Guard):load_task(self.c,self.tid)
    def test_rank_fixture(self):
        p=pathlib.Path(__file__).resolve().parents[1]/"examples/ranking.mock.json"
        r=rank(read_json(p),"2030-01-01","演示范围",20,"2030-01-01T10:00:00+08:00",10,["1880000000000004"])
        self.assertEqual([x["rank"] for x in r["eligible"]],[2]);self.assertEqual(len(r["skipped"]),3)
    def test_rank_strict_ten_days_and_distinct_redemption(self):
        p=pathlib.Path(__file__).resolve().parents[1]/"examples/ranking.mock.json"
        row=read_json(p)[0];row.update(stock=10,status="on_sale",sale_end="2030-01-11T10:00:00+08:00",use_window="2030-03-31")
        out=rank([row],"2030-01-01","演示范围",1,"2030-01-01T10:00:00+08:00",10)
        self.assertFalse(out["eligible"]);self.assertEqual(out["skipped"][0]["reason"],"not enough remaining sale time")
        row["sale_end"]="2030-01-11T10:00:01+08:00"
        self.assertEqual(len(rank([row],"2030-01-01","演示范围",1,"2030-01-01T10:00:00+08:00",10)["eligible"]),1)
    def test_face_value_and_historical_promotion_not_current_price(self):
        s,d=self.rows[0];d=copy.deepcopy(d);d["face_value"]="100.00";d["historical_merchant_promotion"]="63.00"
        record(self.c,self.tid,s,d);record(self.c,self.tid,*self.rows[1]);s,script=self.rows[2]
        for wrong in ("100.00","63.00"):
            bad=copy.deepcopy(script);bad["actual_facts"]["price"]=wrong
            with self.assertRaises(Guard):record(self.c,self.tid,s,bad)
    def test_poi_cannot_substitute_direct_coupon(self):
        self.fail(12,lambda d:d.update(mode="mall_poi",target=d["target"]))
    def test_rank_mixed_scope(self):
        p=pathlib.Path(__file__).resolve().parents[1]/"examples/ranking.mock.json";r=read_json(p);r[1]["scope"]="wrong"
        with self.assertRaises(Guard):rank(r,"2030-01-01","演示范围",20,"2030-01-01T10:00:00+08:00")
    def test_parallel_intent(self):
        self.upto(7);results=[];errors=[]
        def worker():
            c=open_db(self.dir/"t.sqlite")
            try:results.append(record(c,self.tid,*self.rows[7])["recorded"])
            except Exception as e:errors.append(e)
            finally:c.close()
        threads=[threading.Thread(target=worker) for _ in range(2)]
        for t in threads:t.start()
        for t in threads:t.join()
        self.assertFalse(errors);self.assertEqual(sorted(results),[False,True])
    def test_demo(self):self.assertEqual(run(self.dir/"demo")["stage_count"],16)
if __name__=="__main__":unittest.main()
