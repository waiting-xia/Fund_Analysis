import { useEffect, useRef, useState } from "react";
import { fetchRiskWorkspace } from "../api";
import { percent } from "../performance";
import type { FundData, WatchFund } from "../types";
import { usePolling } from "../usePolling";
import { Icon } from "./Icon";
import { SearchBar } from "./SearchBar";

interface HeaderProps {
  code: string;
  section: string;
  loading: boolean;
  refreshing: boolean;
  onSearch: (code: string) => void;
  recent: () => FundData[];
  refresh: () => void;
  watchlist: WatchFund[];
  compare: string[];
  setCompare: (codes: string[]) => void;
  openCompare: () => void;
  closeCompare: () => void;
  comparing: boolean;
}

export function ResearchHeader({ code, section, loading, refreshing, onSearch, recent, refresh,
  watchlist, compare, setCompare, openCompare, closeCompare, comparing }: HeaderProps) {
  const [history, setHistory] = useState<FundData[]>([]);
  const recents = useRef<HTMLDialogElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (comparing) dialog.current?.showModal();
  }, [comparing]);
  const results = usePolling(comparing && compare.length ? compare.join() : "", signal => fetchRiskWorkspace(compare, signal), 0);
  const links = [
    ["fund-detail", "layers", "基金研究"], ["portfolio", "star", "自选"], ["compare", "scale", "基金对比"],
    ["market", "bars", "市场"], ["dragon", "activity", "龙虎榜"], ["news", "newspaper", "资讯"],
  ] as const;

  return <header className="mast">
    <div className="mastInner">
      <a className="brand" href="#fund-detail">
        <svg viewBox="0 0 42 24" aria-hidden="true"><path d="M2 11 Q12 2 21 8 T40 5M2 19 Q12 11 21 16 T38 13"/></svg>观澜
      </a>
      <nav aria-label="研究导航">
        {links.map(([id, icon, label]) => id === "compare"
          ? <button key={id} onClick={openCompare}><Icon name={icon}/>{label}</button>
          : <a key={id} href={"#" + id} aria-current={section === id ? "page" : undefined}><Icon name={icon}/>{label}</a>)}
      </nav>
      <SearchBar key={code} value="" loading={loading} onSearch={onSearch}/>
      <button className="circleButton" title="最近查看" aria-label="最近查看" onClick={() => {
        setHistory(recent()); recents.current?.showModal();
      }}><Icon name="clock"/></button>
      <button className="circleButton" onClick={refresh} aria-label="刷新研究数据" title="刷新研究数据" disabled={refreshing}><Icon name="refresh"/></button>
    </div>
    <dialog ref={recents} className="paperDialog recentDialog" aria-label="最近查看">
      <header className="sheetTitle"><h2>最近查看</h2>
        <button className="circleButton" aria-label="关闭" onClick={() => recents.current?.close()}><Icon name="close"/></button>
      </header>
      {history.length ? history.map(fund => <button className="recentRow" key={fund.code}
        onClick={() => { recents.current?.close(); onSearch(fund.code); }}>
        <span>{fund.name}</span><code>{fund.code}</code></button>) : <p>暂无查看记录</p>}
    </dialog>
    <dialog ref={dialog} className="paperDialog compareDialog" onClose={closeCompare} aria-label="基金对比">
      <header className="sheetTitle"><h2><Icon name="scale"/>基金对比</h2>
        <button className="circleButton" aria-label="关闭" onClick={() => dialog.current?.close()}><Icon name="close"/></button>
      </header>
      <p>选择当前基金或自选基金，最多对比 4 只。</p>
      <div className="comparePicks">{[...new Set([code, ...watchlist.map(f => f.code), ...compare])].map(id => {
        const checked = compare.includes(id);
        return <button key={id} className="paperButton" aria-pressed={checked} disabled={!checked && compare.length >= 4}
          onClick={() => setCompare(checked ? compare.filter(c => c !== id) : [...compare, id])}>
          <Icon name={checked ? "check" : "plus"}/>{watchlist.find(f => f.code === id)?.name || id}
        </button>;
      })}</div>
      {results.loading ? <p>正在读取对比数据…</p> : results.error ? <p>{results.error}</p> : results.data &&
        <div className="compareTable"><table className="metricsTable">
          <thead><tr><th>基金</th><th>近 1 月</th><th>近 3 月</th><th>近 1 年</th><th>最大回撤</th><th>年化波动</th></tr></thead>
          <tbody>{results.data.funds.map(f => <tr key={f.code}>
            <th>{f.name}<small>{f.code}</small></th>
            <td>{percent(f.metrics.return1m)}</td><td>{percent(f.metrics.return3m)}</td>
            <td>{percent(f.metrics.return1y)}</td><td>{percent(f.metrics.maxDrawdown)}</td><td>{percent(f.metrics.volatility, false)}</td>
          </tr>)}</tbody>
        </table></div>}
      <small>各基金按最近披露日统计，风险指标取最近最多 252 个净值更新日。</small>
    </dialog>
  </header>;
}
