import unittest
from tools.short_drama_gate import validate

def fixture():
    # Fictional IDs; do not submit or interpret as public evidence.
    pid, wid = "1000000000000001", "1000000000000002"
    link = "https://www.douyin.com/video/" + wid
    return {"product": {"id": pid, "live_verified": True, "official_image_verified": True},
        "final": {"sha256": "a"*64, "width":1080, "height":1920, "decode":"pass",
            "visual_continuity":True, "lip_sync":True, "subtitle_audio":True, "commerce_facts":True,
            "tail_card_readable":True, "video_seconds":38.1667, "audio_seconds":38.1667,
            "tail_seconds":2.6, "fps":24},
        "cover":{"width":1086,"height":1448,"safe_area_verified":True,"text_verified":True},
        "publication":{"anchor_type":"groupbuy","product_id":pid,"work_id":wid,
            "public_link":link,"status":"public_verified","account_verified":True},
        "cover_edit":{"work_id":wid,"product_id":pid,"public_link":link,
            "portrait_only":True,"status":"reviewing"}}

class DramaGateTests(unittest.TestCase):
    def test_verified_public_cover_pending(self):
        result = validate(fixture())
        self.assertTrue(result["passed"])
        self.assertTrue(result["cover_pending"])

    def test_pending_publication(self):
        r=fixture(); r["publication"]["status"]="reviewing"
        self.assertFalse(validate(r)["passed"])

    def test_poi_not_product(self):
        r=fixture(); r["publication"]["anchor_type"]="poi"
        self.assertFalse(validate(r)["passed"])

    def test_wrong_product_id(self):
        r=fixture(); r["publication"]["product_id"]="1000000000000042"
        self.assertFalse(validate(r)["passed"])

    def test_wrong_link(self):
        r=fixture(); r["publication"]["public_link"]="https://www.douyin.com/video/1000000000000039"
        self.assertFalse(validate(r)["passed"])

    def test_cut_duration_mismatch(self):
        r=fixture(); r["final"]["video_seconds"]=36.75
        self.assertFalse(validate(r)["passed"])

    def test_short_tail(self):
        r=fixture(); r["final"]["tail_seconds"]=1.1
        self.assertFalse(validate(r)["passed"])

    def test_missing_visual_review(self):
        r=fixture(); r["final"]["lip_sync"]=False
        self.assertFalse(validate(r)["passed"])

    def test_cover_wrong_ratio(self):
        r=fixture(); r["cover"]["height"]=1920
        self.assertFalse(validate(r)["passed"])

    def test_cover_approval_requires_thumbnail(self):
        r=fixture(); r["cover_edit"]["status"]="approved"
        self.assertFalse(validate(r)["passed"])
        r["cover_edit"]["thumbnail_verified"]=True
        self.assertTrue(validate(r)["passed"])

    def test_cover_edit_different_work(self):
        r=fixture(); r["cover_edit"]["work_id"]="1000000000000039"
        self.assertFalse(validate(r)["passed"])

    def test_inf_fps_rejected(self):
        r=fixture(); r["final"]["fps"]=float("inf")
        self.assertFalse(validate(r)["passed"])

    def test_numeric_sku_rejected(self):
        r=fixture(); r["product"]["id"]=1000000000000001
        self.assertFalse(validate(r)["passed"])

if __name__ == "__main__":
    unittest.main()
