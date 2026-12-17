import { useState } from "react";
import { fetchDragonBoard } from "../api";
import type { DragonRow, FundPortfolioResponse } from "../types";
import { usePolling } from "../usePolling";
import { Icon } from "./Icon";
import "../dragon.css";

const tone = (n: number | null) => !n ? "" : n > 0 ? "up" : "down";
const sign = (n: number) => n > 0 ? "+" : "";
function amount(n: number | null) {
  if (n == null) return "—";
  if (Math.abs(n) >= 1e8) return sign(n) + (n / 1e8).toFixed(2) + "亿";
  if (Math.abs(n) >= 1e4) return sign(n) + (n / 1e4).toFixed(2) + "万";
  return sign(n) + n.toLocaleString("zh-CN") + "元";
}

interface TableProps {
  org: boolean;
  rows: DragonRow[];
  missing: boolean;
  held: Set<string>;
  onlyHeld: boolean;
  ascending: boolean;
  expanded: boolean;
}

function Ranking({ org, rows, missing, held, onlyHeld, ascending, expanded }: TableProps) {
  const title = org ? "机构席位" : "活跃游资";
  const peak = Math.max(1, ...rows.map(r => Math.abs(r.net ?? 0)));
  const visible = expanded ? rows : rows.slice(0, 5);
  return <article className="dtRank">
    <h3>{title}<small>{missing ? "暂不可用" : org ? rows.length + " 只股票" : rows.length + " 条记录"}</small></h3>
    {!visible.length ? <div className="dtBlank">{missing ? "该榜单暂未获取，请稍后刷新" :
      onlyHeld ? "披露重仓股未出现在该榜单" : "该交易日暂无此周期的上榜记录"}</div> :
      <div className="dtScroll">
        <table aria-label={title}>
          <thead><tr><th scope="col">股票</th><th scope="col">涨跌幅</th>
            <th scope="col">{org ? "买 / 卖家数" : "游资标签"}</th>
            <th scope="col" aria-sort={ascending ? "ascending" : "descending"}>净买额 {ascending ? "↑" : "↓"}</th>
          </tr></thead>
          <tbody>{visible.map((r, i) => <tr key={[r.thscode, r.label, i].join(":")}>
            <td title={[r.name, r.thscode, ...r.themes].join(" · ")}>
              <b>{r.name}</b><small>{r.code}{held.has(r.thscode) && <em>重仓</em>}</small>
            </td>
            <td className={tone(r.changePercent)}>{r.changePercent == null ? "—" : sign(r.changePercent) + r.changePercent.toFixed(2) + "%"}</td>
            <td title={r.label ?? undefined}>{org ? (r.buyCount ?? "—") + " / " + (r.sellCount ?? "—") : r.label}</td>
            <td className={tone(r.net)} title={r.net == null ? undefined : r.net.toLocaleString("zh-CN") + " 元"}>
              {amount(r.net)}
              <span aria-hidden="true" style={{ width: Math.abs(r.net ?? 0) / peak * 100 + "%" }}/>
            </td>
          </tr>)}</tbody>
        </table>
      </div>}
  </article>;
}

interface BoardProps {
  portfolio: FundPortfolioResponse | null;
  revision: number;
  code: string;
  loading: boolean;
}

export function DragonTiger({ portfolio, revision, code, loading }: BoardProps) {
  const [day, setDay] = useState("");
  const [days, setDays] = useState(1);
  const [onlyHeld, setOnlyHeld] = useState(false);
  const [ascending, setAscending] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [retry, setRetry] = useState(0);
  const { data, error, refreshing } = usePolling("dragon:" + day, signal => fetchDragonBoard(day, signal),
    day ? 0 : 300_000, revision + retry);
  const positions = portfolio?.holdingChanges ?? [];
  const held = new Set<string>();
  const ranked = (rows: DragonRow[]) => rows.filter(r => {
    if (r.days !== days) return false;
    if (positions.some(h => h.thscode ? h.thscode === r.thscode : h.code === r.code)) {
      held.add(r.thscode);
      return true;
    }
    return !onlyHeld;
  }).sort((a, b) => a.net == null ? Number(b.net != null) : b.net == null ? -1 :
    (ascending ? 1 : -1) * (a.net - b.net));
  const org = ranked(data?.org ?? []);
  const hot = ranked(data?.hot ?? []);
  const today = new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Shanghai" });
  const unavailable = !positions.length && (loading ? "正在读取持仓" : "暂无披露重仓股");
  const common = { held, onlyHeld, ascending, expanded };

  return <section id="dragon" className="sheet dragon" aria-labelledby="dtTitle" aria-busy={refreshing}>
    <header className="sheetTitle">
      <h2 id="dtTitle"><Icon name="activity"/>龙虎榜 · 机构与游资观察</h2>
      <div className="dtDate">
        交易日
        <input aria-label="龙虎榜交易日" type="date" max={today} value={day || data?.tradeDate || ""}
          onChange={event => setDay(event.target.value)}/>
        <button className="textButton" disabled={!day} onClick={() => setDay("")}>最新</button>
      </div>
    </header>
    {error && <div className="dtBlank" role="status">{data && "刷新失败，保留上次数据。"}{error}
      <button className="paperButton" disabled={refreshing} onClick={() => setRetry(n => n + 1)}>重试</button></div>}
    {!data && !error && <div className="dtBlank" role="status">正在获取龙虎榜…</div>}
    {data && <>
      <div className="dtControls">
        <div className="dtChoice">{[1, 3].map(d => <button key={d} aria-pressed={days === d}
          onClick={() => setDays(d)}>{d === 1 ? "单日榜" : "三日榜"}</button>)}</div>
        <label><input type="checkbox" disabled={Boolean(unavailable && !onlyHeld)} checked={onlyHeld}
          onChange={event => setOnlyHeld(event.target.checked)}/>仅看本基金重仓{!unavailable && " · " + held.size + " 只"}</label>
        <button className="textButton" onClick={() => setAscending(value => !value)}>
          {ascending ? "净额从低到高 ↑" : "净额从高到低 ↓"}
        </button>
      </div>
      {onlyHeld && unavailable ? <div className="dtBlank">{unavailable}</div> :
        <div className="dtColumns" key={[code, day, days, ascending, onlyHeld].join(":")}>
          <Ranking {...common} org rows={org} missing={data.missing.includes("org")}/>
          <Ranking {...common} org={false} rows={hot} missing={data.missing.includes("hot")}/>
        </div>}
      {(org.length > 5 || hot.length > 5) && <button className="textButton dtMore" aria-expanded={expanded}
        onClick={() => setExpanded(value => !value)}>{expanded ? "收起榜单 ↑" : "查看全部 ↓"}</button>}
      <footer><span>{code} · {unavailable || "重仓披露期 " + (portfolio?.holdingPeriod || "未知")}</span>
        <span>上榜席位成交不代表基金买卖。游资名称为数据源标签。</span>
        <a href="https://github.com/Hithink-Tech-Org/Financial-API/blob/main/docs/api/a-share/special-data-dragon-tiger-list.md"
          target="_blank" rel="noreferrer">{data.source} ↗</a>
      </footer>
    </>}
  </section>;
}
