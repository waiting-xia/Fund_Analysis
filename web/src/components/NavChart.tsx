import { useMemo, useRef, useState } from "react";
import { intervalPerformance, percent, periods, type Performance, type Period, type Window } from "../performance";
import type { FundData, FundPortfolioResponse } from "../types";
import { Icon } from "./Icon";
import { ReturnPlot } from "./ReturnPlot";

function Metrics({ data }: { data: Performance | null }) {
  const peer = data?.series.find(s => s.role === "peer");
  const comparison = peer ?? data?.series.find(s => s.role === "benchmark");
  const gap = data && comparison ? data.fund.gain - comparison.gain : null;
  return <article className="sheet metricsCard">
    <header className="sheetTitle"><h2><Icon name="bars"/>区间表现</h2>{data && <time>截至 {data.last}</time>}</header>
    {data ? <>
      <table className="metricsTable">
        <thead><tr><th>{data.label}</th><th>收益率</th><th>最大回撤</th><th title="按 252 日年化，少于 20 个涨跌幅不计算">年化波动</th></tr></thead>
        <tbody>{data.series.map(s => <tr key={s.role + s.name}>
          <th title={s.name}>{s.name}</th><td className={s.gain > 0 ? "up" : s.gain < 0 ? "down" : ""}>{percent(s.gain)}</td>
          <td>{percent(s.maxDrawdown)}</td><td>{percent(s.volatility, false)}</td>
        </tr>)}</tbody>
      </table>
      <div className="relativeRow">{comparison && gap !== null ? <><span>相对{peer ? "同类" : comparison.name}</span>
        <b>{percent(gap).replace("%", "")} 个百分点</b></> : <small>{data.fund.maxDrawdown === null ? "万份收益复利折算，不计算净值型风险指标" : "暂无起止日一致的参考序列"}</small>}</div>
    </> : <div className="emptyState">所选区间内净值记录不足</div>}
  </article>;
}

function Industries({ portfolio, loading }: { portfolio: FundPortfolioResponse | null; loading: boolean }) {
  const rows = portfolio?.industries || [];
  return <article className="sheet sectorsCard">
    <header className="sheetTitle"><h2><Icon name="pie"/>行业配置</h2>
      {portfolio?.industryPeriod && <a href={portfolio.sources.industries} target="_blank" rel="noreferrer" title="查看行业配置来源">{portfolio.industryPeriod} ↗</a>}
    </header>
    {rows.length ? <div className="sectorBars">{rows.slice(0, 4).map(row => <div key={row.name}>
      <span title={row.name}>{row.name}</span>
      <div><i style={{ width: Math.max(0, Math.min(row.weight, 100)) + "%" }}/></div>
      <b>{percent(row.weight, false)}</b>
    </div>)}</div> : <div className="emptyState">{loading ? "读取行业配置…" : "暂无公开行业配置"}</div>}
  </article>;
}

export function NavChart({ fund, portfolio, loading }: {
  fund: FundData; portfolio: FundPortfolioResponse | null; loading: boolean;
}) {
  const { history, comparisons } = fund;
  const money = fund.valueKind === "money";
  const [range, setRange] = useState<Window>("90");
  const dates = useRef<HTMLDialogElement>(null);
  const zoom = useRef<HTMLDialogElement>(null);
  const [expanded, setExpanded] = useState(false);
  const data = useMemo(() => intervalPerformance(history, comparisons, money, range), [history, comparisons, money, range]);
  const first = history[0]?.date;
  const last = history.at(-1)?.date;
  const available = (Date.parse(last || "") - Date.parse(first || "")) / 86400000;
  const selected = data?.label === "可用区间" && typeof range === "string" ? "all" : range;
  const rangeSelector = <div className="periodControl" aria-label="收益曲线区间">
    {(Object.keys(periods) as Period[]).map(key =>
      <button key={key} disabled={key !== "all" && Number(key) > available}
        aria-pressed={selected === key} onClick={() => setRange(key)}>{periods[key]}</button>)}
  </div>;
  const plot = data ? <>
    <div className="returnKey">{data.series.map(s => <span key={s.role + s.name}>
      <i className={s.role}/>{s.name} <b>{percent(s.gain)}</b>
    </span>)}</div>
    <ReturnPlot data={data} money={money}/>
  </> : <div className="emptyState">所选区间不足两个净值日，请调整日期</div>;
  return <>
    <article className="sheet returnCard" id="performance">
      <header className="sheetTitle chartToolbar">
        <h2><Icon name="trendUp"/>业绩走势</h2>
        {rangeSelector}
        <div className="chartTools">
          <button className="circleButton" aria-label="自选区间" title="自选区间" aria-pressed={typeof range === "object"}
            onClick={() => dates.current?.showModal()}><Icon name="calendar"/></button>
          <button className="circleButton" aria-label="展开走势图" title="展开走势图"
            onClick={() => { setExpanded(true); zoom.current?.showModal(); }}><Icon name="expand"/></button>
        </div>
      </header>
      {plot}
      <footer className="plotMethod"><span>区间起点归一为 0% · 仅比较起止日一致的序列</span>
        {data && <time>{data.first} 至 {data.last}</time>}</footer>
      <dialog className="paperDialog" ref={dates} aria-label="自选区间">
        <form className="dateForm" key={JSON.stringify(range)} onSubmit={event => {
          event.preventDefault();
          const values = new FormData(event.currentTarget);
          const start = String(values.get("start")), end = String(values.get("end"));
          setRange({ start, end });
          dates.current?.close();
        }}>
          <header className="sheetTitle"><h2>自选区间</h2>
            <button type="button" className="circleButton" aria-label="关闭" onClick={() => dates.current?.close()}><Icon name="close"/></button>
          </header>
          <label>开始日期<input type="date" name="start" required min={first} max={last} defaultValue={data?.first ?? first}/></label>
          <label>结束日期<input type="date" name="end" required min={first} max={last} defaultValue={data?.last ?? last}/></label>
          <button className="paperButton">应用日期</button>
        </form>
      </dialog>
      <dialog ref={zoom} className="paperDialog zoomDialog" aria-label="展开走势图" onClose={() => setExpanded(false)}>
        <header className="sheetTitle chartToolbar"><h2>{fund.name}</h2>{rangeSelector}
          <button className="circleButton" aria-label="关闭" onClick={() => zoom.current?.close()}><Icon name="close"/></button></header>
        {expanded && plot}
      </dialog>
    </article>
    <div className="sideMetrics">
      <Metrics data={data}/>
      {!money && <Industries portfolio={portfolio} loading={loading}/>}
    </div>
  </>;
}
