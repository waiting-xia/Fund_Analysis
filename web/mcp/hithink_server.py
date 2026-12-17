"""Read-only, allowlisted Financial API tools for Guanlan (Python 3.10)."""
from __future__ import annotations

import asyncio
import math
import os
import re
from concurrent.futures import Future
from datetime import date, datetime, timedelta, timezone
from functools import wraps
from threading import BoundedSemaphore, Lock
from time import monotonic

import requests
from mcp.server.fastmcp import FastMCP
from env_loader import load_project_env

load_project_env(financial=True)
SERVER = FastMCP("guanlan-hithink", log_level="ERROR")
ROOT = "https://fuyao.aicubes.cn/api/"
SHANGHAI = timezone(timedelta(hours=8))
FUND_TYPES = {"fund-otc": "场外基金", "fund-etf": "ETF", "fund-lof": "LOF", "fund-reits": "REITs"}
INDICES = {"000001.SH": "上证指数", "399001.SZ": "深证成指", "399006.SZ": "创业板指",
           "000300.SH": "沪深300", "000688.SH": "科创50"}
_cache: dict[tuple, tuple[float, Future]] = {}
_lock = Lock()
_slots = BoundedSemaphore(6)


def tool(fn):
    """Run synchronous HTTP off FastMCP's event loop, retaining the tool schema."""
    @wraps(fn)
    async def run(*args, **kwargs):
        return await asyncio.to_thread(fn, *args, **kwargs)

    SERVER.tool()(run)
    return fn


class ApiError(RuntimeError):
    def __init__(self, code):
        self.code = code
        super().__init__(f"Financial API 业务码 {code}")


def _fetch(path, params):
    key = os.getenv("HITHINK_FINANCE_API_KEY", "").strip()
    if not key:
        raise RuntimeError("未配置 HITHINK_FINANCE_API_KEY")
    try:
        with _slots:
            response = requests.get(ROOT + path, params=params, headers={"X-api-key": key},
                                    timeout=(2, 5), allow_redirects=False)
        if response.status_code != 200:
            raise ApiError(response.status_code)
        payload = response.json()
    except (requests.RequestException, ValueError):
        raise RuntimeError("Financial API 请求未完成") from None
    if not isinstance(payload, dict) or type(payload.get("code")) is not int:
        raise ApiError(-1)
    if payload["code"] != 0 or not isinstance(payload.get("data"), dict):
        raise ApiError(payload["code"])
    return payload["data"]


def _get(path: str, ttl: int, **params) -> dict:
    """Share in-flight lookups across tools; never cache a credential or failed result."""
    key = (path, tuple(sorted(params.items())))
    with _lock:
        expires, pending = _cache.get(key, (0, None))
        owner = expires <= monotonic()
        if owner:
            pending = Future()
            _cache[key] = (math.inf, pending)
    if not owner:
        return pending.result(timeout=12)
    try:
        result = _fetch(path, params)
    except Exception as error:
        with _lock:
            _cache.pop(key, None)
        pending.set_exception(error)
        raise
    pending.set_result(result)
    with _lock:
        _cache[key] = (monotonic() + ttl, pending)
        if len(_cache) > 320:
            for k, (_, v) in list(_cache.items()):
                if v.done():
                    del _cache[k]
                if len(_cache) <= 280:
                    break
    return result


def _num(n):
    return n if type(n) in (float, int) and math.isfinite(n) else None


def _day(ms):
    if not _num(ms) or ms < 0:
        return None
    return datetime.fromtimestamp(ms / 1000, SHANGHAI).date().isoformat()


def _items(data):
    return [v for v in data.get("item") or [] if isinstance(v, dict)]


def _code(code):
    if not re.fullmatch(r"\d{6}", code):
        raise ValueError("代码应为六位数字")
    return code


@tool
def search_funds(query: str) -> dict:
    """按名称或代码搜索公募基金，保留交易所或场外后缀。"""
    if not 1 <= len(query.strip()) <= 40:
        raise ValueError("无效查询")
    rows = _items(_get("meta/tickers/search", 3600, q=query.strip(), asset_type=",".join(FUND_TYPES), limit=20))
    return {"funds": [{"code": r["ticker"], "thscode": r["thscode"], "name": r["name"],
                       "type": FUND_TYPES[r["asset_type"]]} for r in rows
                      if r.get("asset_type") in FUND_TYPES and r.get("name") and
                      re.fullmatch(r"\d{6}\.(SH|SZ|OF)", r.get("thscode") or "") and
                      r.get("ticker") == r["thscode"][:6]]}


def _fund(code):
    targets = [r for r in search_funds(_code(code))["funds"] if r["code"] == code]
    if len(targets) != 1:
        raise ValueError("基金代码不存在或需消歧")
    return targets[0]


@tool
def fund_nav(code: str) -> dict:
    """带净值日的单位净值和由复权净值计算的日收益，不返回盘中估算。"""
    target = _fund(code)
    symbol = target["thscode"]
    data = _get("fund/performance/nav", 180, thscode=symbol, range="fyear", nav_type="unit,adj")
    points = {}
    for r in _items(data):
        day, nav, adjusted = _day(r.get("nav_date")), _num(r.get("unit_nav")), _num(r.get("adj_nav"))
        if day and nav and nav > 0:
            points[day] = (nav, adjusted)
    previous = None
    history = []
    for day, (nav, adj) in sorted(points.items())[-1120:]:
        growth = (adj / previous - 1) * 100 if adj and adj > 0 and previous and previous > 0 else None
        history.append({"date": day, "nav": nav, "dayGrowth": growth})
        previous = adj
    return {**target, "history": history}


@tool
def fund_profile(code: str) -> dict:
    """基金管理公司及基金经理。"""
    symbol = _fund(code)["thscode"]
    for row in _items(_get("fund/profile/detail", 21600, thscode=symbol)):
        if row.get("thscode") == symbol:
            return {"code": code, "name": row.get("fund_name"), "manager": row.get("manager_name"),
                    "company": row.get("mgmt_name")}
    return {}


@tool
def fund_holdings(code: str) -> dict:
    """按最新披露报告期提取股票，债券、基金不混入股票排行。"""
    data = _get("fund/portfolio/holdings", 1800, thscode=_fund(code)["thscode"])
    valid = []
    for row in _items(data):
        weight = _num(row.get("hold_ratio"))
        period = _day(row.get("end_date_ms"))
        if (row.get("asset_type") != "stock" or not period or weight is None or not 0 <= weight <= 100
                or not row.get("stock_name") or not row.get("ticker")):
            continue
        delta = _num(row.get("period_increase_rate_pct"))
        label = "未披露变动" if delta is None else "持平" if delta == 0 else "增加" if delta > 0 else "减少"
        valid.append((period, {"code": row["ticker"], "name": row["stock_name"], "thscode": row.get("thscode"),
                              "weight": weight, "changeType": label, "changeRatio": delta}))
    period = max((p for p, _ in valid), default=None)
    stocks = sorted((r for p, r in valid if p == period), key=lambda r: -r["weight"])
    return {"code": code, "period": period, "stocks": stocks[:10], "notice": "增减比例为报告期披露值，非当日买卖。"}


@tool
def fund_industries(code: str) -> dict:
    """行业比例只使用同一报告期。"""
    data = _get("fund/portfolio/industry-allocation", 1800, thscode=_fund(code)["thscode"])
    rows = []
    for row in _items(data):
        match = re.fullmatch(r"(\d{4})Q([1-4])", row.get("report_period") or "")
        weight = _num(row.get("ratio_pct"))
        if not match or not row.get("industry_name") or weight is None or not 0 < weight <= 100:
            continue
        period = match[1] + "-" + ["03-31", "06-30", "09-30", "12-31"][int(match[2]) - 1]
        rows.append({"name": row["industry_name"], "weight": weight, "date": period, "marketValue": None})
    period = max((row["date"] for row in rows), default=None)
    industries = sorted((r for r in rows if r["date"] == period), key=lambda r: -r["weight"])
    return {"code": code, "period": period, "industries": industries}


@tool
def fund_news(code: str) -> dict:
    """基金资讯标题和摘要，空列表不视作故障。"""
    data = _get("fund/news/article-list", 300, thscode=_fund(code)["thscode"], limit=10)
    return {"items": [{"title": r.get("title"), "summary": r.get("summary"), "source": r.get("source"),
                       "url": r.get("url"), "time": _num(r.get("publish_time_ms"))} for r in _items(data)]}


def _stocks(codes: list[str]):
    if not 1 <= len(codes) <= 20 or not all(re.fullmatch(r"\d{6}\.(SH|SZ|BJ)", c) for c in codes):
        raise ValueError("需要 1 至 20 个带市场标识的 A 股代码")
    return ",".join(dict.fromkeys(codes))


@tool
def market_snapshot(symbols: list[str], kind: str = "stock") -> dict:
    """获取已解析的基金、A 股或指数行情快照，涨幅单位为百分数。"""
    codes = _stocks(symbols)
    if kind == "index":
        data = _get("a-share-index/prices/snapshot", 15, thscodes=codes)
    elif kind == "stock":
        data = _get("a-share/prices/snapshot", 15, thscodes=codes)
    elif kind == "fund":
        data = _get("fund/market/snapshot", 15, thscode=codes)
    else:
        raise ValueError("不支持的资产类型")
    quotes = []
    for r in _items(data):
        symbol = r.get("thscode")
        price = _num(r.get("last_price"))
        if symbol not in symbols or not price or price <= 0:
            continue
        quotes.append({"code": symbol[:6], "thscode": symbol, "name": INDICES.get(symbol) if kind == "index" else None,
                       "price": price, "changePercent": _num(r.get("price_change_ratio_pct")),
                       "change": _num(r.get("price_change")), "open": _num(r.get("open_price")),
                       "low": _num(r.get("low_price")), "high": _num(r.get("high_price")),
                       "amount": _num(r.get("turnover")), "volume": _num(r.get("volume")),
                       "previousClose": _num(r.get("prev_price"))})
    return {"quotes": quotes, "timestamp": _num(data.get("timestamp"))}


@tool
def stock_valuations(symbols: list[str]) -> dict:
    """返回原始 PE TTM、PB MRQ；非正值保留给上层判断。"""
    data = _get("a-share/valuations/snapshot", 900, thscodes=_stocks(symbols))
    return {"items": [{"symbol": r["thscode"], "pe": _num(r.get("pe_ttm")), "pb": _num(r.get("pb_mrq"))}
                      for r in _items(data) if r.get("thscode") in symbols]}


def _board_rows(data, org):
    rows = []
    groups = [{"name": None, "rows": data.get("stock_items")}] if org else data.get("hot_money_items")
    for group in groups or []:
        label = group.get("name")
        if not org and not label:
            continue
        for row in group.get("rows") or []:
            symbol = row.get("thscode") or ""
            days = row.get("range_days")
            if not re.fullmatch(r"\d{6}\.(SH|SZ|BJ)", symbol) or days not in (1, 3):
                continue
            change = _num(row.get("change"))
            rows.append({"code": symbol[:6], "thscode": symbol, "name": row.get("name") or symbol[:6],
                         "days": days, "changePercent": change * 100 if change is not None else None,
                         "net": _num(row.get("org_net_value" if org else "hot_money_item_net_value")),
                         "label": label, "buyCount": _num(row.get("org_buy_num")) if org else None,
                         "sellCount": _num(row.get("org_sell_num")) if org else None,
                         "themes": [c["name"] for c in row.get("concept_list") or [] if c.get("name")][:3]})
    return rows


def _board(day: str):
    args = {"date": day} if day else {}
    result = {"tradeDate": None, "org": [], "hot": [], "missing": []}
    for kind, key in (("org", "org"), ("hot_money", "hot")):
        try:
            data = _get("a-share/special-data/dragon-tiger-list", 300, board_type=kind, **args)
        except ApiError as error:
            if error.code in (2001, 2003, 4001):
                raise
            if error.code in (1002, 1003) and day:
                return {**result, "error": "date"}
            result["missing"].append(key)
            continue
        except RuntimeError:
            result["missing"].append(key)
            continue
        actual = data.get("trade_date")
        if (data.get("board_type") != kind or not actual or (day and day != actual)
                or (result["tradeDate"] and actual != result["tradeDate"])):
            raise RuntimeError("上游榜单日期或类型不一致")
        result["tradeDate"] = actual
        result[key] = _board_rows(data, key == "org")
    return result


@tool
def dragon_tiger(day: str = "") -> dict:
    """机构及游资龙虎榜。指定交易日不自动回退，单日和三日记录分开。"""
    now = datetime.now(SHANGHAI)
    if day:
        asked = date.fromisoformat(day)
        if not 0 <= (now.date() - asked).days <= 366 or asked.isoformat() != day:
            raise ValueError("请选择一年以内的日期")
        return _board(day)
    # The API without a date defaults to the previous trading day even after close.
    if now.weekday() < 5 and now.hour >= 15:
        today = _board(now.date().isoformat())
        if today["org"] or today["hot"]:
            return today
    prior = _board("")
    if not prior["tradeDate"]:
        raise RuntimeError("龙虎榜数据暂时不可用")
    return prior


if __name__ == "__main__":
    SERVER.run(transport="stdio")
