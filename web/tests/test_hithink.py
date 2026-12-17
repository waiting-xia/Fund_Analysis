import os
import sys
import unittest
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from threading import Event
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "mcp"))
import hithink_server as api


class FinancialTest(unittest.TestCase):
    def setUp(self):
        api._cache.clear()

    def test_business_error_is_not_a_success_or_cached(self):
        with patch.dict(os.environ, HITHINK_FINANCE_API_KEY="test-only"), patch.object(api.requests, "get") as get:
            get.return_value.status_code = 200
            get.return_value.json.side_effect = [{"code": 4001, "data": {}}, {"code": 0, "data": {"item": []}}]
            with self.assertRaises(api.ApiError) as failure:
                api._get("meta/tickers/search", 60, q="A")
            self.assertEqual(failure.exception.code, 4001)
            self.assertEqual(api._get("meta/tickers/search", 60, q="A"), {"item": []})
            self.assertEqual(get.call_count, 2)
            self.assertFalse(get.call_args.kwargs["allow_redirects"])

    def test_duplicate_calls_share_a_single_request(self):
        started, release = Event(), Event()

        def fetch(*args):
            started.set()
            release.wait(timeout=2)
            return {"value": 1}

        with patch.object(api, "_fetch", side_effect=fetch) as remote, ThreadPoolExecutor(2) as pool:
            a = pool.submit(api._get, "test", 30, q="x")
            self.assertTrue(started.wait(timeout=2))
            b = pool.submit(api._get, "test", 30, q="x")
            release.set()
            self.assertEqual(a.result(), b.result())
            self.assertEqual(remote.call_count, 1)

    def test_amounts_use_per_stock_and_per_label_fields(self):
        item = {"thscode": "600000.SH", "range_days": 1, "change": -0.025, "net_value": 999,
                "org_net_value": 22, "org_buy_num": 0, "org_sell_num": 2,
                "hot_money_item_net_value": -13, "hot_money_net_value": 333}
        org = api._board_rows({"stock_items": [item, {**item, "range_days": 5}]}, True)
        self.assertEqual(len(org), 1)
        self.assertEqual((org[0]["net"], org[0]["buyCount"], org[0]["changePercent"]), (22, 0, -2.5))
        hot = api._board_rows({"hot_money_items": [
            {"name": "A", "buying": 10000, "rows": [item]},
            {"name": "B", "rows": [{**item, "hot_money_item_net_value": None, "range_days": 3}]}
        ]}, False)
        self.assertEqual([(r["label"], r["days"], r["net"]) for r in hot], [("A", 1, -13), ("B", 3, None)])

    @patch.object(api, "_get")
    def test_no_mixed_dates_or_substituted_dates(self, get):
        get.side_effect = [{"trade_date": "2026-01-06", "board_type": "org"},
                           {"trade_date": "2026-01-05", "board_type": "hot_money"}]
        with self.assertRaises(RuntimeError):
            api._board("")
        get.side_effect = [api.ApiError(1002)]
        self.assertEqual(api._board("2026-01-04")["error"], "date")

    @patch.object(api, "_get")
    def test_missing_hot_list_is_not_a_true_empty_list(self, get):
        get.side_effect = [{"trade_date": "2026-01-06", "board_type": "org"}, RuntimeError()]
        result = api._board("2026-01-06")
        self.assertEqual(result["missing"], ["hot"])
        self.assertEqual(result["tradeDate"], "2026-01-06")

    @patch.object(api, "_fund", return_value={"thscode": "510300.SH"})
    @patch.object(api, "_get")
    def test_nav_uses_adj_growth_not_unit_price_drop(self, get, _):
        get.return_value = {"item": [{"unit_nav": 0.9, "adj_nav": 1.02, "nav_date": 172800000},
                                     {"unit_nav": 1.0, "adj_nav": 1, "nav_date": 86400000}]}
        history = api.fund_nav("510300")["history"]
        self.assertIsNone(history[0]["dayGrowth"])
        self.assertAlmostEqual(history[1]["dayGrowth"], 2)
        self.assertEqual(history[1]["nav"], 0.9)
