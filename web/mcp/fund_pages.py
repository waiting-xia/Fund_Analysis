"""Read-only fund pages. Only return typed fields, never HTML or scripts."""

from __future__ import annotations

import json
import re
import time
from datetime import date, datetime, timedelta, timezone
from html.parser import HTMLParser
from threading import Lock
from urllib.robotparser import RobotFileParser

import requests


CST = timezone(timedelta(hours=8))
BOT = "GuanlanFundBot"
SITES = {
    "eastmoney": ("https://fund.eastmoney.com", "/{code}.html", "天天基金"),
    "stockstar": ("https://fund.stockstar.com", "/funds/{code}.shtml", "证券之星"),
}
_HEADERS = {"User-Agent": f"{BOT}/1.0", "Accept": "text/html,text/plain"}
_origins = {site: row[0] for site, row in SITES.items()}
_origins["sohu"] = "https://q.stock.sohu.com"
_locks = {site: Lock() for site in _origins}
_policies = {}
_next_request = {site: 0.0 for site in _origins}


def _read(url, limit):
    with requests.get(url, headers=_HEADERS, stream=True, timeout=(2, 3), allow_redirects=False) as response:
        if response.status_code == 404 and url.endswith("/robots.txt"):
            return ""
        if response.status_code != 200:
            raise ValueError(f"公开页面不可用 ({response.status_code})")
        body = bytearray()
        for chunk in response.iter_content(chunk_size=16384):
            if len(body) + len(chunk) > limit:
                raise ValueError("公开页面超出大小限制")
            body.extend(chunk)
        hint = response.headers.get("Content-Type", "") + body[:1024].decode("ascii", "ignore")
        encoding = "gb18030" if re.search(r"charset\s*=\s*['\"]?gb", hint, re.I) else "utf-8-sig"
        return body.decode(encoding, "replace")


def _download(site, url):
    # Serialise per domain, not across all MCP tools. On an unavailable policy
    # or a redirect, skip the optional source rather than requesting other URLs.
    lock = _locks[site]
    if not lock.acquire(timeout=2):
        raise ValueError("公开页面采集繁忙")
    try:
        expires, policy = _policies.get(site, (0, None))
        if time.monotonic() >= expires:
            policy = RobotFileParser()
            policy.parse(_read(_origins[site] + "/robots.txt", 256_000).splitlines())
            _policies[site] = (time.monotonic() + 21600, policy)
        if not policy.can_fetch(BOT, url):
            raise ValueError("站点不允许采集此页面")
        delay = _next_request[site] - time.monotonic()
        if delay > 1:
            raise ValueError("请稍后再读取此站点")
        if delay > 0:
            time.sleep(delay)
        _next_request[site] = time.monotonic() + max(1, policy.crawl_delay(BOT) or 0)
        return _read(url, 1_000_000)
    finally:
        lock.release()


def _text(parts):
    return " ".join("".join(parts).split())


class _Tables(HTMLParser):
    """Collect visible table rows, adjacent date labels and announcement links."""

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.title, self.tables, self.links = [], [], []
        self.stock_codes = {}
        self.nav_date = None
        self._title = self._skip = False
        self._context = ""
        self._rows = self._row = self._cell = self._link = None

    def handle_starttag(self, tag, attrs):
        if tag in ("script", "style", "template", "noscript"):
            self._skip = True
        if self._skip:
            return
        if tag == "title":
            self._title = True
        elif tag == "table":
            self._rows, self._row, self._cell = [], None, None
            self.tables.append((self._context, self._rows))
            self._context = ""
        elif tag == "tr" and self._rows is not None:
            self._row = []
            self._rows.append(self._row)
        elif tag in ("td", "th") and self._row is not None:
            self._cell = []
            attr = dict(attrs).get("stockcode") or ""
            if re.fullmatch(r"stock_[03468]\d{5}", attr):
                self.stock_codes[id(self._row)] = attr[6:]
        elif tag == "a":
            href = dict(attrs).get("href") or ""
            if "/gonggao/" in href:
                self._link = (href, [])

    def handle_endtag(self, tag):
        if tag in ("script", "style", "template", "noscript"):
            self._skip = False
        if self._skip:
            return
        if tag == "dt" and not self.nav_date:
            anchor = re.search(r"单位净值[（(](\d{4}-\d{2}-\d{2})[）)]$", self._context)
            if anchor:
                self.nav_date = anchor[1]
        if tag == "title":
            self._title = False
        elif tag in ("td", "th") and self._cell is not None:
            self._row.append(_text(self._cell))
            self._cell = None
        elif tag == "tr":
            self._row = self._cell = None
        elif tag == "table":
            self._rows = self._row = self._cell = None
            self._context = ""
        elif tag == "a" and self._link:
            self.links.append((self._link[0], _text(self._link[1])))
            self._link = None

    def handle_data(self, data):
        if self._skip:
            return
        if self._title:
            self.title.append(data)
        if self._cell is not None:
            self._cell.append(data)
        if self._link:
            self._link[1].append(data)
        if self._rows is None and data.strip():
            self._context = (self._context + data.strip())[-240:]


def _number(text):
    value = text.strip().removesuffix("%").replace(",", "")
    return float(value) if re.fullmatch(r"[+-]?\d{1,18}(?:\.\d{1,12})?", value) else None


def _date(text, today):
    try:
        parsed = date.fromisoformat(text)
        if date(1990, 1, 1) <= parsed <= today:
            return parsed
    except ValueError:
        pass
    return None


def _history(rows, columns, anchor, money, today):
    # Some pages use MM-DD. Anchor to the dated NAV field, not the current
    # year: a suspended fund or a New Year holiday may show last year's NAV.
    result = []
    previous = None
    for row in rows:
        if len(row) != columns:
            break
        stamp = row[0]
        short_date = re.fullmatch(r"\d\d-\d\d", stamp)
        if short_date:
            if not anchor:
                return []
            last = previous or anchor
            year = last.year - int(stamp > last.strftime("%m-%d"))
            stamp = f"{year}-{stamp}"
        day = _date(stamp, today)
        nav = _number(row[1])
        if not day or nav is None or (not money and nav <= 0):
            break
        if short_date and previous and (previous - day).days > 31:
            break  # Do not guess a year for an out-of-order or suspended series.
        if (previous and day >= previous) or (not previous and anchor and day != anchor):
            return []
        result.append({"date": day.isoformat(), "nav": nav, "dayGrowth": _number(row[-1])})
        previous = day
    return result[::-1]


def _announcements(links, code, today):
    items = {}
    for href, label in links:
        path = re.fullmatch(
            rf"(?:(?:https?:)?//fund\.eastmoney\.com)?/gonggao/{code},(AN(\d{{8}})\d{{4,16}})\.html", href
        )
        match = re.fullmatch(r"(.{4,160}?)\s*(\d\d-\d\d)", label)
        if not path or not match:
            continue
        # AN IDs may be issued the day before publication. Use the actual
        # displayed month/day; the ID only disambiguates the year.
        stamp = path[2]
        issued = _date(f"{stamp[:4]}-{stamp[4:6]}-{stamp[6:]}", today)
        if not issued:
            continue
        for year in (issued.year, issued.year + 1, issued.year - 1):
            published = _date(f"{year}-{match[2]}", today)
            if published and abs((published - issued).days) <= 7:
                items[path[1]] = {
                    "type": "announcement", "title": match[1].strip(), "summary": "",
                    "publishedAt": published.isoformat(), "category": "公告标题节选",
                    "source": "天天基金网页", "partialTitle": True,
                    "url": f"https://fund.eastmoney.com/gonggao/{code},{path[1]}.html",
                }
                break
    return list(items.values())[:12]


def _allocation(rows, today):
    reports = {}
    for row in rows:
        if len(row) != 5:
            continue
        day = _date(row[0], today)
        if day and day.month in (3, 6, 9, 12) and (day + timedelta(days=1)).day == 1:
            amounts = [_number(cell) for cell in row[1:]]
            if any(n is not None and n >= 0 for n in amounts):
                reports[row[0]] = dict(zip(("stock", "bond", "cash", "netAssets"), amounts))
    return [{"date": d, **reports[d]} for d in sorted(reports, reverse=True)[:2]]


def parse_page(html, code, site, today):
    parser = _Tables()
    parser.feed(html)
    parser.close()
    title = _text(parser.title)
    identity = re.match(r"^(.{1,100}?)[(（]([0-9]{6})[)）]", title)
    if not identity or identity[2] != code:
        raise ValueError("基金代码与网页标题不一致")
    data = {"code": code, "name": identity[1].strip(), "valueKind": None, "history": [],
            "holdings": [], "holdingPeriod": None, "industries": [], "industryPeriod": None,
            "allocations": [], "announcements": [], "quoteHints": []}
    if site == "eastmoney":
        data["announcements"] = _announcements(parser.links, code, today)
    for context, table in parser.tables:
        if len(table) < 2:
            continue
        header, *rows = table
        if not header:
            continue
        money = header in (["日期", "万份收益", "7日年化收益率"], ["日期", "每万份收益", "7日年化"])
        if money or header in (["日期", "单位净值", "日增长率"], ["日期", "单位净值", "累计净值", "日增长率"]):
            anchor = _date(parser.nav_date, today) if not money and parser.nav_date else None
            history = _history(rows, len(header), anchor, money, today)
            if history:
                data.update(history=history, valueKind="money" if money else "nav")
        if site == "eastmoney" and header[:3] == ["股票名称", "持仓占比", "涨跌幅"]:
            for row in rows[:10]:
                stock = parser.stock_codes.get(id(row))
                if stock and len(row) >= 3 and row[2].endswith("%"):
                    change = _number(row[2])
                    if change is not None:
                        data["quoteHints"].append({"code": stock, "changePercent": change})
        if site != "stockstar":
            continue
        if header == ["报告期", "股票占净比(%)", "债券占净比(%)", "现金占净比(%)", "净资产(元)"]:
            data["allocations"] = _allocation(rows, today)
        label = re.search(r"截止日期[：:]\s*(\d{4}-\d\d-\d\d)$", context)
        if not label or not _date(label[1], today):
            continue
        if header == ["股票代码", "股票简称", "持股数量(股)", "持股市值(元)", "占基金净值比(%)"]:
            positions = {}
            for row in rows:
                if len(row) != 5 or not re.fullmatch(r"[A-Z0-9.-]{1,16}", row[0]) or not row[1]:
                    continue
                weight = _number(row[4])
                if weight is not None and 0 < weight <= 100:
                    positions[row[0]] = {"code": row[0], "name": row[1][:60], "weight": weight}
            if positions:
                data.update(holdingPeriod=label[1], holdings=list(positions.values())[:10])
        if header == ["行业名称", "持仓市值(元)", "占基金净值比(%)", "占股票市值比(%)"]:
            industries = []
            for row in rows:
                if len(row) != 4 or not row[0]:
                    continue
                weight = _number(row[2])
                if weight is not None and 0 < weight <= 100:
                    yuan = _number(row[1])
                    industries.append({"name": row[0][:60], "date": label[1], "weight": weight,
                                       "marketValue": yuan / 10000 if yuan is not None else None})
            if industries:
                data.update(industryPeriod=label[1], industries=industries[:8])
    if not any(data[key] for key in ("history", "holdings", "industries", "allocations", "announcements", "quoteHints")):
        raise ValueError("页面没有有效的公开基金数据")
    return data


def read_fund_page(code, site):
    if site not in SITES or not re.fullmatch(r"[0-9]{6}", code):
        raise ValueError("仅支持固定站点和六位基金代码")
    origin, path, name = SITES[site]
    url = origin + path.format(code=code)
    html = _download(site, url)
    retrieved = datetime.now(timezone.utc)
    result = parse_page(html, code, site, retrieved.astimezone(CST).date())
    return {**result, "source": name, "url": url, "retrievedAt": retrieved.isoformat()}


INDICES = {
    "zs_000001": ("SH000001", "上证指数"), "zs_399001": ("SZ399001", "深证成指"),
    "zs_399006": ("SZ399006", "创业板指"), "zs_000300": ("SH000300", "沪深300"),
    "zs_000688": ("SH000688", "科创50"),
}


def parse_closes(payload, cutoff):
    # The history table uses lots and ten-thousand yuan. Do not mix sessions.
    rows = {}
    for item in payload if isinstance(payload, list) else []:
        if not isinstance(item, dict) or not isinstance(item.get("hq"), list):
            continue
        key = item.get("code")
        if not isinstance(key, str) or key not in INDICES or item.get("status") != 0:
            continue
        for row in item.get("hq") or []:
            if not isinstance(row, list) or len(row) < 9:
                continue
            stamp = _date(str(row[0]), cutoff)
            if not stamp or stamp.weekday() >= 5 or (cutoff - stamp).days > 14:
                continue
            values = [_number(str(n)) for n in row[1:9]]
            if None in values or not str(row[4]).endswith("%"):
                continue
            opening, close, change, percent, low, high, volume, amount = values
            if not (0 < low <= close <= high and low <= opening <= high and close > change
                    and volume >= 0 and amount >= 0):
                continue
            code, name = INDICES[key]
            rows.setdefault(stamp, {})[key] = {
                "code": code, "name": name, "open": opening, "now": close, "change": change,
                "yesterday": round(close - change, 4), "percent": percent / 100,
                "low": low, "high": high, "volume": volume, "amount": amount * 10000,
            }
    if not rows:
        raise ValueError("没有可验证交易日期的指数收盘记录")
    day = max(rows)
    return {"closeDate": day.isoformat(), "quotes": [rows[day][key] for key in INDICES if key in rows[day]]}


def read_closes(now):
    now = now.astimezone(CST)
    cutoff = now.date() if (now.hour, now.minute) >= (15, 15) else now.date() - timedelta(days=1)
    start = cutoff - timedelta(days=14)
    origin = _origins["sohu"]
    url = (f"{origin}/hisHq?code={','.join(INDICES)}&start={start:%Y%m%d}&end={cutoff:%Y%m%d}"
           "&order=D&period=d&stat=0")
    result = parse_closes(json.loads(_download("sohu", url)), cutoff)
    return {**result, "url": url, "retrievedAt": datetime.now(timezone.utc).isoformat()}


if __name__ == "__main__":
    from mcp.server.fastmcp import FastMCP
    from typing import Literal

    server = FastMCP("guanlan-fund-pages", log_level="ERROR")

    @server.tool()
    def get_public_fund_page(code: str, site: Literal["eastmoney", "stockstar"]) -> dict:
        """按基金代码采集公开网页的披露数据，不接受任意网址。"""
        return read_fund_page(code, site)

    @server.tool()
    def get_index_closes() -> dict:
        """读取搜狐证券已收盘的 A 股指数，绝不作为当前行情。"""
        return read_closes(datetime.now(CST))

    server.run(transport="stdio")
