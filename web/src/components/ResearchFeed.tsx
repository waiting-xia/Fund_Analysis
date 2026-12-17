import { useState } from "react";
import type { FundPortfolioResponse, HoldingChange, NewsItem, SecurityQuotesResponse } from "../types";
import { percent } from "../performance";
import { Icon } from "./Icon";

const tabs = { news: "持仓相关新闻", positions: "持仓明细", announcement: "基金公告" };
type Tab = keyof typeof tabs;
const levels = { high: "高影响", medium: "需关注", low: "一般" };

function matchHolding(item: NewsItem, holdings: HoldingChange[]) {
  const text = (item.title + " " + (item.summary ?? "")).toLowerCase();
  return holdings.find(({ name, code }) =>
    (name.trim().length >= 2 && text.includes(name.trim().toLowerCase())) ||
    (/^\d{6}$/.test(code) && new RegExp(`(?:^|[^0-9])${code}(?![0-9])`).test(text)));
}

interface Props {
  portfolio: FundPortfolioResponse | null;
  items: NewsItem[];
  loading: boolean;
  error: boolean;
  quotes: SecurityQuotesResponse | null;
  showNews: () => void;
}

export function ResearchFeed({ portfolio, items, loading, error, quotes, showNews }: Props) {
  const [tab, setTab] = useState<Tab>("news");
  const [selected, setSelected] = useState("");
  const holdings = (portfolio?.holdingChanges ?? []).filter(h => h.weight != null && h.weight > 0);
  const rows = items.filter(item => item.type === tab).map(item => ({
    item, stock: tab === "news" ? matchHolding(item, holdings) : undefined,
  }));
  const matched = rows.filter(r => r.stock);
  // Prefer breadth before repeating the same company in the three-row preview.
  const distinct = matched.filter((r, i) => matched.findIndex(a => a.stock === r.stock) === i);
  const news = (matched.length ? [...distinct, ...matched.filter(r => !distinct.includes(r))] : rows).slice(0, 3);
  const positions = tab === "positions";
  const showStock = matched.length > 0;
  const quote = (code: string) => quotes?.quotes.find(q => q.code === code);
  const candidates = positions ? holdings.slice(0, 3) : news.flatMap(r => r.stock ? [r.stock] : []);
  const rowKey = (h: HoldingChange, i: number) => positions ? h.code : news[i].item.title + news[i].item.publishedAt;
  const selection = candidates.findIndex((h, i) => rowKey(h, i) === selected);
  const focusedIndex = selection >= 0 ? selection : Math.max(0, candidates.findIndex(h => quote(h.code)?.changePercent != null));
  const focus = candidates[focusedIndex];
  const move = focus && quote(focus.code)?.changePercent;
  const empty = loading ? "正在读取持仓与资讯…" : error ? "更新失败，请稍后重试"
    : positions ? "暂无披露的股票持仓" : tab === "news" ? "暂无相关报道" : "暂无近期公告";
  function symbol(h: HoldingChange, i: number) {
    return <button className="stockPick" title={h.name + " · 查看情景测算"} aria-pressed={i === focusedIndex}
      onClick={() => setSelected(rowKey(h, i))}>{h.name}</button>;
  }
  return <article className="sheet researchFeed">
    <header className="feedNav">
      <div>{(Object.keys(tabs) as Tab[]).map(key => <button key={key} aria-pressed={tab === key}
        onClick={() => { setTab(key); setSelected(""); }}>
        {key === "news" && <Icon name="newspaper"/>}{key === "news" && !loading && !holdings.length ? "基金相关新闻" : tabs[key]}
      </button>)}</div>
      <a href={positions ? "#holdings" : "#news"} onClick={positions ? undefined : showNews}>
        {positions ? "完整持仓" : "全部资讯"} <Icon name="arrowRight"/></a>
    </header>
    {error && (positions ? holdings.length : news.length) > 0 && <div className="dataWarning">更新失败，当前信息可能滞后</div>}
    {positions && candidates.length ? <div className="feedRows stockList">
      <div className="feedRow feedColumns"><span>重仓股</span><span>代码</span><span>披露权重</span><span>日涨跌</span><span>持仓变化</span></div>
      {candidates.map((h, i) => <div className="feedRow" data-active={h === focus} key={h.code}>
        {symbol(h, i)}<span>{h.code}</span><span>{percent(h.weight, false)}</span>
        <span>{percent(quote(h.code)?.changePercent)}</span><span>{h.changeType}</span>
      </div>)}
    </div> : news.length ? <div className={showStock ? "feedRows" : "feedRows plainFeed"}>
      <div className="feedRow feedColumns"><span>日期</span>{showStock && <><span>重仓股</span><span>披露权重</span></>}
        <span>{tab === "announcement" ? "公告标题" : showStock ? "新闻与来源" : "基金相关资讯"}</span><span>关注度</span></div>
      {news.map(({ item, stock }, i) => <div className="feedRow newsRow" data-active={Boolean(stock && focusedIndex === i)}
        key={item.title + item.publishedAt}>
        <time title={item.publishedAt}>{item.publishedAt?.slice(5, 10) || "—"}</time>
        {stock && <>{symbol(stock, i)}<span>{percent(stock.weight, false)}</span></>}
        <a href={item.url || undefined} target="_blank" rel="noreferrer" title={item.title}>
          <span>[{i + 1}] {item.title}{item.partialTitle && "…"}</span>
          <small>{item.source} <Icon name="arrowUpRight"/></small>
        </a>
        <span className={`impact ${item.severity}`} title={item.reason}>{levels[item.severity]}</span>
      </div>)}
    </div> : <div className="emptyState">{empty}</div>}
    {focus?.weight != null && move != null ? <footer className="scenario">
      <b><Icon name="calculator"/>{focus.name}情景测算</b>
      <span>{percent(focus.weight, false)} × ({percent(move)}) ≈ {percent(focus.weight * move / 100).replace("%", "")} 个百分点</span>
      <small title={quotes?.retrievedAt}>按{portfolio?.holdingPeriod ?? "披露"}权重与最新报价，非实际归因</small>
    </footer> : <footer className="scenario">
      <Icon name="info"/>
      {tab === "announcement" ? "公告标题可能为节选，点击查看原文。" : <>
        {portfolio?.holdingPeriod && <span>持仓披露期 {portfolio.holdingPeriod}</span>}
        <small>{focus ? "缺少可核对的个股报价，暂不测算" : rows.length ? "未匹配到重仓股，仅列出基金相关报道" : "以基金定期报告披露为准"}</small>
      </>}
    </footer>}
  </article>;
}
