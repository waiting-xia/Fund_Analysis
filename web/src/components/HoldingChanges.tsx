import type { AssetAllocation, FundPortfolioResponse, HoldingChange, SecurityQuotesResponse } from "../types";
import { Icon } from "./Icon";

function changeLabel(item: HoldingChange) {
  const type = item.changeType || "未知";
  const value = item.changeRatio;
  return value == null ? type : `${type} ${value > 0 ? "+" : ""}${value.toFixed(2)}%`;
}

function quotePercent(value: number | null | undefined) {
  if (value == null || !Number.isFinite(value)) return "行情暂无";
  return `${value > 0 ? "+" : ""}${value.toFixed(2)}%`;
}

const fields = [
  ["stock", "股票"], ["bond", "债券"], ["cash", "现金"], ["netAssets", "净资产"],
] as const;

export function AllocationComparison({ rows, source }: { rows: AssetAllocation[]; source: string }) {
  const [latest, previous] = rows;
  if (!latest) return null;
  return <section className="moduleCard allocations" aria-label="资产配置对比">
    <header>
      <h2><Icon name="pie"/>资产配置</h2>
      <a href={source} target="_blank" rel="noreferrer">证券之星 · {latest.date} <Icon name="arrowUpRight"/></a>
    </header>
    <dl>{fields.map(([key, label]) => {
      const current = latest[key];
      const before = previous?.[key];
      const size = key === "netAssets";
      const delta = before == null || current == null ? null : current - before;
      const format = (n: number) => size ? `${(n / 1e8).toFixed(2)} 亿` : `${n.toFixed(2)}%`;
      return <div key={key}>
        <dt>{label}</dt>
        <dd>{current == null ? "—" : format(current)}</dd>
        {previous && <small title={before == null ? "无可比数据" : `上期 ${format(before)}`}>
          {delta == null ? "—" : (delta > 0 ? "+" : "") + (size ? format(delta) : delta.toFixed(2) + " pp")}
        </small>}
      </div>;
    })}</dl>
    <p>{previous ? `较 ${previous.date} 变化，pp 为百分点。` : ""}净资产规模变化不等于净申购。</p>
  </section>;
}

export function HoldingChanges({ portfolio, loading, quotes: data, error }: {
  portfolio: FundPortfolioResponse | null; loading: boolean; quotes: SecurityQuotesResponse | null; error: string;
}) {
  const items = portfolio?.holdingChanges ?? [];
  const quoteByCode = new Map(data?.quotes.map(q => [q.code, q]));
  const reference = data?.reference;
  const hints = new Map(reference?.items.map(row => [row.code, row.changePercent]));
  let coverage = 0, contribution = 0;
  for (const item of items) {
    const change = quoteByCode.get(item.code)?.changePercent;
    if (change == null || item.weight == null || item.weight <= 0) continue;
    coverage += item.weight;
    contribution += item.weight * change / 100;
  }
  return <article className="moduleCard holdingChanges" id="holdings">
    <header className="cardHeader"><div><span className="cardIcon mint"><Icon name="swap"/></span><span><small>DISCLOSED CHANGES</small><h2>资金与持仓变动</h2></span></div>{portfolio?.holdingSource && <em><a href={portfolio.sources.holdings} target="_blank" rel="noreferrer">{portfolio.holdingSource} · {portfolio.holdingPeriod || "报告期未知"} ↗</a></em>}</header>
    {portfolio?.holdingSource === "证券之星" && <p className="moduleNote">网页仅披露本期权重，未推断持仓增减。</p>}
    {error && <p className="dataWarning">股票行情更新失败，已有报价可能滞后。</p>}
    {reference && !error && <p className="moduleNote"><span><a href={reference.url} target="_blank" rel="noreferrer">天天基金网页参考 ↗</a> · 抓取于 {new Date(reference.fetchedAt).toLocaleString("zh-CN")}。无成交时间，不计入加权影响。</span></p>}
    {coverage > 0 && !error && <div className="contribution">
      <span>披露权重覆盖 <b>{coverage.toFixed(1)}%</b></span>
      <span>加权影响 <b className={contribution >= 0 ? "up" : "down"}>{contribution > 0 ? "+" : ""}{contribution.toFixed(2)} 个百分点</b></span>
      <small>仅加总已匹配 A 股的披露权重 × 个股涨跌幅，非基金实际涨跌。抓取 {data?.retrievedAt && new Date(data.retrievedAt).toLocaleTimeString("zh-CN")}</small>
    </div>}
    {loading ? <div className="cardLoading"><i/>读取公开持仓变化…</div> : items.length ? <div className="changeList">{items.map((item) => {
      const lower = item.changeType.toLowerCase();
      const positive = lower.includes("增") || lower.includes("新") || (item.changeRatio || 0) > 0;
      const negative = lower.includes("减") || lower.includes("退出") || (item.changeRatio || 0) < 0;
      const quote = quoteByCode.get(item.code);
      const hint = !error && quote?.changePercent == null ? hints.get(item.code) : null;
      const quoteTone = (quote?.changePercent || 0) > 0 ? "up" : (quote?.changePercent || 0) < 0 ? "down" : "";
      return <div key={`${item.code}-${item.name}`}><span className={`changeMark ${positive ? "positive" : negative ? "negative" : ""}`}><Icon name={positive ? "plus" : negative ? "minus" : "minus"}/></span><span><b>{item.name}</b><small>{item.code} · 权重 {item.weight == null ? "--" : `${item.weight.toFixed(2)}%`}</small></span><span className="holdingQuote" title="股票当前价格与当日涨跌"><b>{quote ? `¥${quote.price.toFixed(2)}` : "--"}</b><small className={quoteTone}>{hint != null && "参考 "}{quotePercent(quote?.changePercent ?? hint)}</small></span><strong className={positive ? "up" : negative ? "down" : ""}>{changeLabel(item)}</strong></div>;
    })}</div> : <div className="emptyModule"><Icon name="swap"/><b>暂无股票持仓变动</b><span>债券、货币或部分跨境基金可能不披露该项</span></div>}
    <p className="moduleNote"><Icon name="info"/>增减持按相邻公开报告期比较；股票价格与日涨跌来自实时行情，不代表基金经理正在实时调仓。</p>
  </article>;
}
