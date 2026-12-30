import unittest
from fractions import Fraction
from media_qc import average_frame_rate, happywan_reference_checks

class HappyWanReferenceTests(unittest.TestCase):
    def setUp(self):
        self.fmt={"format_name":"mov,mp4,m4a,3gp,3g2,mj2"}
        self.v={"codec_name":"h264","width":720,"height":1280,"avg_frame_rate":"24/1","r_frame_rate":"24/1"}
    def check(self, **changes):
        return happywan_reference_checks("reference.mp4",self.fmt,{**self.v,**changes},None,12,1_000_000)
    def test_24fps_and_silent_reference(self):
        self.assertTrue(self.check()["ok"])
    def test_12fps_fails(self):
        self.assertFalse(self.check(avg_frame_rate="12/1")["checks"]["average_fps"])
    def test_vfr_uses_average_not_nominal(self):
        self.assertTrue(self.check(avg_frame_rate="30000/1001",r_frame_rate="120/1")["ok"])
        self.assertEqual(average_frame_rate({"avg_frame_rate":"30000/1001"}),Fraction(30000,1001))
    def test_missing_or_invalid_rate_fails_closed(self):
        for bad in (None,"0/0","invalid","0/1","61/1"):
            self.assertFalse(self.check(avg_frame_rate=bad)["ok"],bad)
    def test_nominal_24_cannot_override_average_12(self):
        self.assertFalse(self.check(avg_frame_rate="12/1",r_frame_rate="24/1")["ok"])
    def test_codec_dimensions_duration_and_byte_limits(self):
        self.assertFalse(self.check(codec_name="vp9")["ok"])
        self.assertFalse(self.check(width=100)["ok"])
        self.assertFalse(happywan_reference_checks("reference.mp4",self.fmt,self.v,None,1.9,1_000_000)["ok"])
        self.assertFalse(happywan_reference_checks("reference.mp4",self.fmt,self.v,None,46,1_000_000)["ok"])
        self.assertFalse(happywan_reference_checks("reference.mp4",self.fmt,self.v,None,12,200_000_001)["ok"])
    def test_audio_formats(self):
        self.assertFalse(happywan_reference_checks("reference.mp4",self.fmt,self.v,{"codec_name":"pcm_s16le"},12,1_000_000)["ok"])
        self.assertTrue(happywan_reference_checks("reference.mov",self.fmt,self.v,{"codec_name":"pcm_s16le"},12,1_000_000)["ok"])
    def test_container_and_boundary_rates(self):
        self.assertFalse(happywan_reference_checks("reference.webm",self.fmt,self.v,None,12,1_000_000)["ok"])
        self.assertTrue(self.check(avg_frame_rate="60/1")["ok"])
        self.assertFalse(self.check(avg_frame_rate="23999/1000")["ok"])

if __name__=="__main__":
    unittest.main()
