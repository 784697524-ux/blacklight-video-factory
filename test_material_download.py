import importlib.util, unittest
from pathlib import Path
spec = importlib.util.spec_from_file_location("material_download", Path(__file__).resolve().parent / "material_download.py")
m = importlib.util.module_from_spec(spec)
spec.loader.exec_module(m)
VID = "1234567890123456789"
def base():
    return {
        "video_id": VID, "page_url": "https://www.douyin.com/video/"+VID,
        "source_method": "browser_visible_player", "purpose": "private_visual_study",
        "audio_review": "nonmusical_original", "audio_evidence": "synthetic fixture; no music",
        "duration_s": 15, "media_url": "https://v3-dy-o.zjcdn.com/example/video/tos/example/?mime_type=video_mp4&__vid="+VID,
    }
class Validation(unittest.TestCase):
    def test_valid(self):
        self.assertEqual(m.validate(base()), 15)
    def invalid(self, **kwargs):
        with self.assertRaises((ValueError, KeyError, TypeError)):
            m.validate(dict(base(), **kwargs))
    def test_unknown_audio(self):
        self.invalid(audio_review="unknown")
    def test_missing_evidence(self):
        self.invalid(audio_evidence="")
    def test_production_gate(self):
        self.invalid(purpose="authorized_production")
        self.assertEqual(m.validate(dict(base(), purpose="authorized_production", rights_evidence="synthetic fixture owner")),15)
    def test_bad_host(self):
        self.invalid(media_url="https://evil.example/file")
    def test_wrong_id(self):
        self.invalid(media_url=base()["media_url"].replace(VID,"9988776655443322110"))
    def test_http(self):
        self.invalid(media_url=base()["media_url"].replace("https:","http:"))
    def test_source_method(self):
        self.invalid(source_method="guess")
    def test_length(self):
        self.invalid(duration_s=999)
    def test_cookie_url(self):
        self.invalid(media_url=base()["media_url"].replace("https://","https://user:pass@"))
if __name__=="__main__":
    unittest.main()
