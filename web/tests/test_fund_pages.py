import sys
import unittest
from datetime import date, datetime
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "mcp"))
import fund_pages as pages

TODAY = date(2026, 1, 7)
TITLE = "<title>测试基金(QDII)(510300)基金净值</title>"


def table(*rows):
    return "<table>" + "".join(
        "<tr>" + "".join(f"<td>{cell}</td>" for cell in row) + "</tr>"
        for row in rows
    ) + "</table>"


def parse(html, site="eastmoney"):
    return pages.parse_page(TITLE + html, "510300", site, TODAY)


class PageTests(unittest.TestCase):
    def test_anchor_dates_and_skip_script_text(self):
        html = "<dt><a>单位净值</a> (2026-01-05)</dt>" + table(
            ["日期", "单位净值", "累计净值", "日增长率"],
            ["01-05", "1.02", "2.14", "<span>2%</span>"],
            ["12-31", "1.00", "2.12", "--"],
        )
        result = parse("<script>ignore this</script>" + html)
        self.assertEqual(result["name"], "测试基金(QDII)")
        self.assertEqual(result["history"], [
            {"date": "2025-12-31", "nav": 1.0, "dayGrowth": None},
            {"date": "2026-01-05", "nav": 1.02, "dayGrowth": 2.0},
        ])
        with self.assertRaises(ValueError):
            parse(html.replace("2026-01-05", "2026-01-06"))
        self.assertEqual(len(parse(html.replace("12-31", "01-06"))["history"]), 1)

    def test_industry_value_uses_ten_thousand_yuan(self):
        html = "截止日期：2025-09-30" + table(
            ["行业名称", "持仓市值(元)", "占基金净值比(%)", "占股票市值比(%)"],
            ["制造业", "1,250,000", "5.6%", "6.8%"],
            ["运输业", "--", "3.2%", "4.5%"],
        )
        rows = parse(html, "stockstar")["industries"]
        self.assertEqual([item["marketValue"] for item in rows], [125, None])

    def test_money_is_not_unit_nav(self):
        result = parse(table(["日期", "每万份收益", "7日年化"], ["2026-01-02", "0.2421", "1.000%"]))
        self.assertEqual(result["valueKind"], "money")
        self.assertEqual(result["history"][0]["dayGrowth"], 1)

    def test_notices_match_code_host_and_displayed_day(self):
        link = '<a href="//fund.eastmoney.com/gonggao/510300,AN20251231123456.html"><span>标题是一段节选</span><span>01-01</span></a>'
        result = parse(link + link.replace("510300", "000001") + link.replace("fund.eastmoney.com", "other.example"))
        self.assertEqual(len(result["announcements"]), 1)
        self.assertEqual(result["announcements"][0]["publishedAt"], "2026-01-01")
        self.assertTrue(result["announcements"][0]["partialTitle"])

    def test_only_named_fields_are_extracted(self):
        html = "<label>截止日期：2025-09-30</label>" + table(
            ["股票代码", "股票简称", "持股数量(股)", "持股市值(元)", "占基金净值比(%)"],
            ["TSM", "示例", "9", "80", "3.21"],
        ) + table(
            ["报告期", "股票占净比(%)", "债券占净比(%)", "现金占净比(%)", "净资产(元)"],
            ["2025-06-30", "53.50", "-", "6.2", "1,234.00"],
            ["2025-09-30", "56.35", "-", "0.0", "2,012.00"],
            ["2026-06-30", "99.9", "1", "0.0", "98.00"],
        )
        page = parse(html, "stockstar")
        self.assertEqual(page["holdingPeriod"], "2025-09-30")
        self.assertEqual(page["holdings"][0]["weight"], 3.21)
        self.assertEqual(page["allocations"][0], {
            "date": "2025-09-30", "stock": 56.35, "bond": None, "cash": 0, "netAssets": 2012,
        })
        self.assertEqual(len(page["allocations"]), 2)

    def test_reference_is_not_a_dated_quote(self):
        html = table(["股票名称", "持仓占比", "涨跌幅"], ["示例", "8.25%", "2.01%"])
        page = parse(html.replace("<td>2.01", '<td stockcode="stock_000001">2.01'))
        self.assertEqual(page["quoteHints"], [{"code": "000001", "changePercent": 2.01}])
        self.assertEqual(page["history"], [])

    def test_fixed_targets_and_identity(self):
        with patch.object(pages, "_download") as download:
            for code, site in [("510300", "https://other.example"), ("../510300", "eastmoney")]:
                with self.assertRaises(ValueError):
                    pages.read_fund_page(code, site)
            download.assert_not_called()
        with self.assertRaisesRegex(ValueError, "代码"):
            pages.parse_page(TITLE, "000001", "eastmoney", TODAY)

    def test_blocked_robots_policy_stops_download(self):
        with patch.dict(pages._policies, {}, clear=True), patch.object(
            pages, "_read", return_value="User-agent: *\nDisallow: /funds/"
        ) as read:
            with self.assertRaisesRegex(ValueError, "不允许"):
                pages.read_fund_page("510300", "stockstar")
            read.assert_called_once_with("https://fund.stockstar.com/robots.txt", 256_000)

    def test_index_closes_exclude_intraday_and_other_dates(self):
        def record(day):
            return [day, "100", "102", "2", "2%", "99", "103", "100", "555", "-"]
        payload = [None, {"code": "zs_000001", "status": 0, "hq": [record("2026-01-07"), record("2026-01-06")]},
                   {"code": "zs_399001", "status": 0, "hq": [record("2026-01-05")]}]
        with patch.object(pages, "_download", return_value=pages.json.dumps(payload)):
            result = pages.read_closes(datetime(2026, 1, 7, 14, 59, tzinfo=pages.CST))
        self.assertEqual(result["closeDate"], "2026-01-06")
        self.assertEqual(len(result["quotes"]), 1)
        self.assertEqual(result["quotes"][0]["amount"], 5550000)
        self.assertEqual(result["quotes"][0]["percent"], .02)
