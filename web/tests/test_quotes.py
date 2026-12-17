import sys
import unittest
from datetime import datetime
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "mcp"))
import eastmoney_server as em


class QuoteTest(unittest.TestCase):
    def test_estimate_windows(self):
        def valid(clock, stamp, official="2026-12-10", price=1.1):
            now = datetime.fromisoformat("2026-12-11 " + clock).replace(tzinfo=em.CST)
            estimate = {"estimatedNav": price, "estimateTime": "2026-12-11 " + stamp}
            return em._fresh_estimate(estimate, official, now)

        self.assertTrue(valid("10:10", "10:00"))
        self.assertFalse(valid("10:11", "10:00"))
        self.assertFalse(valid("10:11", "10:12"))
        self.assertFalse(valid("12:00", "11:59"))
        self.assertFalse(valid("13:01", "12:58"))
        self.assertFalse(valid("15:00", "14:59"))
        self.assertFalse(valid("10:11", "10:11", official="2026-12-11"))
        self.assertFalse(valid("10:11", "10:11", price=0))

    def test_single_fallback_validates_code_and_preserves_missing_values(self):
        def request(url, params, **options):
            if url == em.HOLDINGS_QUOTE_URL:
                raise RuntimeError("offline")
            if params["secid"] == "0.000002":
                return {"data": {"f57": "000009", "f43": 4}}
            return {"data": {"f57": "000001", "f43": 10, "f170": -0.7, "f167": 1.8}}

        with patch.object(em, "_request_json", request):
            result = em.get_a_share_quotes(["000001", "000002"])["response"]["quotes"]
            self.assertEqual(len(result), 1)
            self.assertEqual(result[0]["changePercent"], -0.7)
            self.assertIsNone(result[0]["change"])
            report = em.get_holdings_valuation([{"code": "000001", "weight": "5%"}])["response"]
            self.assertEqual(report["pb"], 1.8)
            self.assertEqual(report["coverage"], 5)
            self.assertIsNone(report["pe"])


if __name__ == "__main__":
    unittest.main()
