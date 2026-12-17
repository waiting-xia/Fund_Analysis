import type { FundData, FundRealtime as Live } from "../types";
import { percent } from "../performance";

function change(value: number | null) {
  return <span className={value ? (value > 0 ? "gainDot" : "lossDot") : undefined}>{percent(value)}</span>;
}

export function FundRealtime({ fund, live, error }: { fund: FundData; live: Live | null; error: string }) {
  const money = fund.valueKind === "money";
  const newer = !money && live && live.officialNavDate > fund.latest.date;
  const date = newer ? live.officialNavDate : fund.latest.date;
  const nav = newer ? live.officialNav : fund.latest.nav;
  const growth = newer ? live.officialGrowthPercent : fund.latest.dayGrowth;
  const show = !error && !money && live?.isIntradayEstimate && live.estimateTime && live.estimateTime.slice(0, 10) > date;
  return <>
    <dl className="summaryMetrics">
      <div><dt>{money ? "每万份收益" : "单位净值"}</dt><dd>{nav.toFixed(4)}</dd></div>
      <div><dt>{money ? "七日年化" : "日涨跌"}</dt><dd>{change(growth)}</dd></div>
      <div><dt>近 1 月</dt><dd>{change(fund.metrics.return1m)}</dd></div>
      <div><dt>近 3 月</dt><dd>{change(fund.metrics.return3m)}</dd></div>
      <div><dt>近 1 年</dt><dd>{change(fund.metrics.return1y)}</dd></div>
      <div><dt>{money ? "收益日" : "年化波动率"}</dt><dd>{money ? date : percent(fund.metrics.volatility, false)}</dd></div>
    </dl>
    {!money && live?.exchangeQuote && <div className="liveEstimate" title={live.exchangeQuote.source}>
      场内成交价 <b>{live.exchangeQuote.price.toFixed(3)}</b> {change(live.exchangeQuote.changePercent)}
      {live.exchangeQuote.timestamp && <time>快照 {new Date(live.exchangeQuote.timestamp).toLocaleString("zh-CN", { timeZone: "Asia/Shanghai", hour12: false })}</time>}
      <span>非基金净值</span>
    </div>}
    {show && live.estimatedNav != null && <div className="liveEstimate">盘中估算 · {live.estimateTime} <b>{live.estimatedNav.toFixed(4)}</b> {change(live.estimatedGrowthPercent ?? null)} 非正式净值</div>}
    {error && !money && <p className="dataWarning">最新行情更新失败，当前展示上次取得的净值。</p>}
    {newer && <p className="dataWarning">最新净值已披露，历史数据仍更新至 {fund.latest.date}，区间指标暂未包含最新一天。</p>}
  </>;
}
