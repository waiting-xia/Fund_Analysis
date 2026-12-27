import { useState } from "react";
import type { NewsWorkspaceResponse } from "../types";
import { Icon } from "./Icon";

function date(value: string) {
  if (!value) return "日期未知";
  return value.slice(0, 10);
}

export function NewsRadar({ code, data, loading, portfolio, review, error, onScope, onReview }: {
  code: string; portfolio: boolean; review: boolean; error: string; onScope: (value: boolean) => void; onReview: () => void;
  data: NewsWorkspaceResponse | null; loading: boolean }) {
  const [expanded, setExpanded] = useState(false);
  const items = expanded ? data?.items || [] : data?.items.slice(0, 6) || [];
  return <section className="newsPanel" id="news">
    <header className="sectionHeading">
      <div className="sectionTitle"><span className="sectionIcon violet"><Icon name="newspaper"/></span><div><span className="eyebrow">INTELLIGENCE FEED</span><h2>{portfolio ? "自选资讯" : code + " · 基金资讯"}</h2></div></div>
      <div className="newsMode"><button aria-pressed={!portfolio} onClick={() => onScope(false)}>当前基金</button>
        <button aria-pressed={portfolio} onClick={() => onScope(true)}>全部自选</button>
        <button onClick={onReview}>{review ? "恢复自动更新" : "模型复核"}</button>{data && data.items.length > 6 ? <button type="button" onClick={() => setExpanded((value) => !value)}>{expanded ? "收起" : `查看全部 ${data.items.length} 条`}</button> : null}</div>
    </header>
    {review && <p className="moduleNote">{loading ? "正在复核…" : data?.mode || "复核不可用"} · 本次快照已暂停自动更新</p>}
    {error && <p className="dataWarning">资讯更新失败，已有信息可能滞后。</p>}
    {loading && !data ? <div className="wideLoading"><i/>正在筛选相关公告与资讯…</div> : items.length ? <div className="newsGrid">{items.map((item) => <a href={item.url || undefined} target="_blank" rel="noreferrer" className="newsItem" key={`${item.title}-${item.publishedAt}`}>
      <div className="newsMeta"><span className={`severity ${item.severity}`}>{item.severity === "high" ? "高影响" : item.severity === "medium" ? "需关注" : "一般"}</span><span>{item.fundName}</span><time>{date(item.publishedAt)}</time></div>
      <h3>{item.title}{item.partialTitle && "…"}</h3>
      <p>{item.partialTitle ? "标题节选，点击核对完整公告" : item.summary || item.reason}</p>
      <footer><span>{item.source}</span><span>相关度 {item.relevance}<Icon name="arrowUpRight"/></span></footer>
    </a>)}</div> : <div className="emptyModule"><Icon name="newspaper"/><b>暂无通过筛选的近期资讯</b><span>{data?.notice || "新闻源正在更新"}</span></div>}
    {data && <p className="moduleNote"><Icon name="info"/>{data.notice}</p>}
  </section>;
}
