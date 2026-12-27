import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { fetchAlipayFund, fetchFund, fetchFundNews, fetchFundRealtime, fetchFundPortfolio, fetchRiskWorkspace, fetchValuation, fetchWatchlist, fetchSecurityQuotes } from "./api";
import { DragonTiger } from "./components/DragonTiger";
import { AIAnalysis } from "./components/AIAnalysis";
import { FundRealtime } from "./components/FundRealtime";
import { AllocationComparison, HoldingChanges } from "./components/HoldingChanges";
import { Icon } from "./components/Icon";
import { NavChart } from "./components/NavChart";
import { NewsRadar } from "./components/NewsRadar";
import { PortfolioMonitor } from "./components/PortfolioMonitor";
import { RealtimeMarket } from "./components/RealtimeMarket";
import { RiskCenter } from "./components/RiskCenter";
import { ResearchFeed } from "./components/ResearchFeed";
import { ResearchHeader } from "./components/ResearchHeader";
import { ValuationPanel } from "./components/ValuationPanel";
import type { FundData } from "./types";
import { usePolling } from "./usePolling";

const DEFAULT_WATCHLIST = ["510300", "161725", "005827", "110011"];
const FUND_CACHE_KEY = "guanlan:fundCache:v4";
const WATCHLIST_KEY = "guanlan:watchlist";
const FUND_CACHE_TTL = 15 * 60 * 1000;

function readWatchlist() {
  try {
    const value = JSON.parse(localStorage.getItem(WATCHLIST_KEY) || "null");
    if (Array.isArray(value) && value.length === 4 && value.every((code) => /^\d{6}$/.test(code))) return value as string[];
  } catch { /* use defaults */ }
  return DEFAULT_WATCHLIST;
}

function readCachedFund(code: string): FundData | null {
  try {
    const cache = JSON.parse(localStorage.getItem(FUND_CACHE_KEY) || "{}") as Record<string, { cachedAt: number; fund: FundData }>;
    const item = cache[code];
    if (!item?.fund || Date.now() - item.cachedAt > FUND_CACHE_TTL || !Array.isArray(item.fund.history)) return null;
    return item.fund;
  } catch { return null; }
}

function saveCachedFund(fund: FundData) {
  try {
    const cache = JSON.parse(localStorage.getItem(FUND_CACHE_KEY) || "{}") as Record<string, { cachedAt: number; fund: FundData }>;
    cache[fund.code] = { cachedAt: Date.now(), fund };
    const entries = Object.entries(cache).sort((left, right) => right[1].cachedAt - left[1].cachedAt).slice(0, 8);
    localStorage.setItem(FUND_CACHE_KEY, JSON.stringify(Object.fromEntries(entries)));
  } catch { /* storage can be unavailable */ }
}

function recentFunds() {
  try {
    const records = JSON.parse(localStorage.getItem(FUND_CACHE_KEY) || "{}") as Record<string, { cachedAt: number; fund: FundData }>;
    return Object.values(records).sort((a, b) => b.cachedAt - a.cachedAt).map(record => record.fund);
  } catch { return []; }
}

function shortTime(value?: string) {
  if (!value) return "--:--";
  return new Date(value).toLocaleString("zh-CN", { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false });
}

function currentSection() {
  const id = location.hash.slice(1);
  return ["market", "portfolio", "dragon", "news"].includes(id) ? id : "fund-detail";
}

export default function App() {
  const initialWatchlist = useMemo(() => readWatchlist(), []);
  const queryCode = new URLSearchParams(location.search).get("code") || "";
  const initialCode = /^\d{6}$/.test(queryCode) ? queryCode : initialWatchlist[0];
  const [watchlistCodes, setWatchlistCodes] = useState(initialWatchlist);
  const [code, setCode] = useState(initialCode);
  const [section, setSection] = useState(currentSection);
  const [isHeld, setHeld] = useState(false);
  const [compare, setCompare] = useState<string[]>([]);
  const [comparing, setComparing] = useState(false);
  const research = section === "fund-detail";
  const watching = section === "portfolio";
  const [revision, setRevision] = useState(0);
  const [watchlistMessage, setWatchlistMessage] = useState("");
  const [watchlistPickerOpen, setWatchlistPickerOpen] = useState(false);
  const [portfolioNews, setPortfolioNews] = useState(false);
  const [reviewNews, setReviewNews] = useState(false);
  useEffect(() => {
    function navigate() {
      setSection(currentSection());
      setPortfolioNews(false);
      setReviewNews(false);
      if (currentSection() !== "portfolio") setWatchlistPickerOpen(false);
      if (location.hash !== "#holdings") window.scrollTo(0, 0);
    }
    window.addEventListener("hashchange", navigate);
    return () => window.removeEventListener("hashchange", navigate);
  }, []);
  const cached = useMemo(() => readCachedFund(code), [code]);
  const detail = usePolling(code, signal => fetchFund(code, signal), 60_000, revision, research);
  const fund = detail.data ?? cached;
  const live = usePolling(fund?.valueKind === "money" ? "" : code, signal => fetchFundRealtime(code, signal),
    value => value.isIntradayEstimate ? 20_000 : 60_000, revision, research);
  const positions = usePolling(code, signal => fetchFundPortfolio(code, signal), 1_800_000, revision, section === "dragon" || (research && fund?.valueKind === "nav"));
  const portfolio = positions.data;
  const quoteKey = portfolio?.holdingChanges.filter(h => !h.thscode || /\.(SH|SZ|BJ)$/.test(h.thscode))
    .map(item => item.code).filter(symbol => /^(?:[03468]\d{5}|92\d{4})$/.test(symbol)).slice(0, 20).join(",") ?? "";
  const quotes = usePolling(quoteKey && `${code}:${quoteKey}`,
    signal => fetchSecurityQuotes(quoteKey.split(","), signal, code), 20_000, revision, research);
  const assistant = useRef<HTMLDialogElement>(null);
  const openAssistant = () => assistant.current?.showModal();
  const alipay = usePolling(fund?.alipay?.configured ? code : "", signal => fetchAlipayFund(code, signal), 900_000, revision, research);
  const showValuation = research && fund?.valueKind === "nav";
  const base = usePolling(code, signal => fetchValuation(code, signal), 900_000, revision, showValuation);
  const full = usePolling(base.data ? code : "", signal => fetchValuation(code, signal, true), 900_000, revision, showValuation);
  const list = usePolling(watchlistCodes.join(), signal => fetchWatchlist(watchlistCodes, signal), 65_000, revision, watching || comparing);
  const watchlist = list.data;
  const risk = usePolling(watchlistCodes.join(), signal => fetchRiskWorkspace(watchlistCodes, signal), 120_000, revision, watching);
  const newsCodes = section === "news" && portfolioNews ? watchlistCodes : [code];
  const news = usePolling(newsCodes.join() + (reviewNews ? ":ai" : ""),
    signal => fetchFundNews(newsCodes, signal, reviewNews), reviewNews ? 0 : 125_000,
    reviewNews ? 0 : revision, research || section === "news");
  const selectFund = useCallback((nextCode: string) => {
    if (!/^\d{6}$/.test(nextCode)) return;
    if (nextCode !== code) setHeld(false);
    setSection("fund-detail");
    setCode(nextCode);
    setReviewNews(false);
    setPortfolioNews(false);
    setWatchlistPickerOpen(false);
    if (nextCode === code) setRevision(key => key + 1);
    history.replaceState(null, "", `?code=${nextCode}`);
    window.scrollTo(0, 0);
  }, [code]);
  useEffect(() => {
    if (detail.data) saveCachedFund(detail.data);
  }, [detail.data]);
  useEffect(() => {
    try { localStorage.setItem(WATCHLIST_KEY, JSON.stringify(watchlistCodes)); } catch { /* storage unavailable */ }
  }, [watchlistCodes]);

  const openWatchlistPicker = () => {
    setWatchlistPickerOpen(!watchlistCodes.includes(code));
    location.hash = "portfolio";
  };

  const replaceWatchFund = (index: number) => {
    if (watchlistCodes.includes(code) || index < 0 || index > 3) return;
    const replaced = watchlist?.funds[index];
    setReviewNews(false);
    setWatchlistCodes((current) => current.map((currentCode, currentIndex) => currentIndex === index ? code : currentCode));
    setWatchlistPickerOpen(false);
    setWatchlistMessage(`已用当前基金替换位置 ${index + 1}${replaced ? `（原 ${replaced.name}）` : ""}`);
    window.setTimeout(() => setWatchlistMessage(""), 2600);
  };

  const saveWatchlistCodes = (nextCodes: string[]) => {
    setReviewNews(false);
    setWatchlistPickerOpen(false);
    setWatchlistCodes(nextCodes);
    setWatchlistMessage("自选已更新");
    window.setTimeout(() => setWatchlistMessage(""), 3200);
  };

  const selectedInWatchlist = watchlistCodes.includes(code);
  const openCompare = () => {
    if (!compare.includes(code) && compare.length < 4) setCompare([...compare, code]);
    setComparing(true);
  };
  const officialDate = fund && fund.valueKind !== "money" && live.data && live.data.officialNavDate > fund.latest.date
    ? live.data.officialNavDate : fund?.latest.date;
  const outdated = Boolean(detail.error || !detail.data || fund?.latest.date !== officialDate);

  return <main id="top" className="workspace">
    <ResearchHeader code={code} section={section} loading={research && !fund && detail.loading} refreshing={research && detail.refreshing}
      onSearch={selectFund} recent={recentFunds} refresh={() => setRevision(n => n + 1)}
      watchlist={watchlist?.funds || []} compare={compare} setCompare={setCompare}
      comparing={comparing} openCompare={openCompare} closeCompare={() => setComparing(false)}/>
    <div className="dashboardContent">
      <section className="study" id="fund-detail" hidden={!research}>
        {detail.loading && !fund && <div className="fundLoading sheet"><span className="spinner"/><b>正在读取基金详情</b></div>}
        {detail.error && !fund && <div className="fundError sheet"><Icon name="alert"/><div><b>暂时无法获取该基金</b><p>{detail.error}</p></div><button type="button" onClick={() => selectFund(code)}>重试</button></div>}
        {fund && <>
          <article className="sheet fundSummary">
            <header>
              <div className="fundIdentity">
                <h1>{fund.name} <code>{fund.code}</code>
                  <button className="positionStar" aria-label={selectedInWatchlist ? "管理自选" : "添加到自选"}
                    title={selectedInWatchlist ? "已在自选，点击管理" : "添加到自选"} aria-pressed={selectedInWatchlist}
                    onClick={openWatchlistPicker}>
                    <Icon name="star"/>
                  </button>
                </h1>
                <div className="identityMeta">
                  {[fund.type, fund.manager, fund.company, alipay.data?.available && alipay.data.saleStatus].filter(Boolean).map((part, i) => <span key={i}>{part}</span>)}
                  <time title={"抓取时间 " + shortTime(fund.retrievedAt)}>{fund.valueKind === "money" ? "收益日" : "净值日"} {officialDate}</time>
                </div>
              </div>
              <div className="summaryButtons">
                <div className="perspective" role="group" aria-label="买卖分析视角">
                  <button aria-pressed={!isHeld} onClick={() => setHeld(false)}>未持有</button>
                  <button aria-pressed={isHeld} onClick={() => setHeld(true)}>已持有</button>
                </div>
                <button className="paperButton analyzeButton" onClick={openAssistant}><Icon name="chat"/>买卖分析</button>
              </div>
            </header>
            <FundRealtime fund={fund} live={live.data} error={live.error}/>
            {(!detail.data || detail.error) && <p role="status" className="dataWarning">{detail.error ? "更新失败，显示上次成功的净值与指标" : "正在校验本地缓存…"}</p>}
            {fund.stale && <p className="dataWarning">历史数据已超过 7 天未更新，先核对最新披露和公告。</p>}
            {fund.fromPage && <p className="dataWarning" role="status">
              历史接口暂缺或滞后，使用 <a href={fund.sources.history} target="_blank" rel="noreferrer">{fund.historySource}公开网页</a> 的 {fund.history.length} 条记录。未覆盖的区间不计算收益或评分。
            </p>}
          </article>
          <div className="researchGrid">
            <NavChart key={code} fund={fund} portfolio={portfolio} loading={showValuation && positions.loading}/>
            <ResearchFeed key={"feed" + code} portfolio={portfolio} quotes={quotes.error ? null : quotes.data}
              items={news.data?.items ?? []} loading={news.loading || (showValuation && positions.loading)}
              error={Boolean(news.error || positions.error)}/>
            <AIAnalysis key={code + (isHeld ? ":held" : ":entry")} fund={fund} dialog={assistant} outdated={outdated}
              estimateTime={live.data?.isIntradayEstimate && !live.error ? live.data.estimateTime : undefined}
              isHeld={isHeld} sectors={(portfolio?.industries || []).map(item => item.name)}/>
          </div>
          <div className="studyNote"><span>持仓按报告期披露，估算与分析仅供参考，不执行交易。</span>
            <a href={fund.sources.profile} target="_blank" rel="noreferrer">基金档案<Icon name="arrowUpRight"/></a></div>
        </>}
      </section>

      <div className="otherModules">
        {section === "market" && <RealtimeMarket revision={revision}/>}
        {section === "dragon" && <DragonTiger portfolio={portfolio} revision={revision} code={code} loading={positions.loading}/>}
        {watching && <>
          {list.error && <p className="dataWarning">自选净值更新失败，已有数据可能滞后。</p>}
          <PortfolioMonitor funds={watchlist?.funds || []} codes={watchlistCodes} selectedCode={code} loading={list.loading} pendingFund={watchlistPickerOpen && fund?.code === code ? { code: fund.code, name: fund.name } : null} onSelect={selectFund} onReplace={replaceWatchFund} onCancelReplace={() => setWatchlistPickerOpen(false)} onSaveCodes={saveWatchlistCodes}/>
          {watchlistMessage && <div className="toastMessage"><Icon name="check"/>{watchlistMessage}</div>}
          {risk.error && <p className="dataWarning">自选风险更新失败，已有数据可能滞后。</p>}
          <RiskCenter data={risk.data} loading={risk.loading}/>
        </>}

        {showValuation && <>
          {(positions.error || base.error || full.error) && <p className="dataWarning">{positions.error && "持仓更新失败。"}{(base.error || full.error) && "估值更新失败。"}已有数据可能滞后。</p>}
          <div className="insightGrid">
            <HoldingChanges key={code} portfolio={portfolio} loading={positions.loading} quotes={quotes.data} error={quotes.error}/>
            <div className="valuationStack">
              <ValuationPanel data={full.data ?? base.data} loading={base.loading}/>
              {portfolio?.sources.allocations && <AllocationComparison rows={portfolio.allocations} source={portfolio.sources.allocations}/>}
            </div>
          </div>
        </>}
        {section === "news" && <NewsRadar code={code} data={news.data} loading={news.loading} portfolio={portfolioNews} review={reviewNews}
          error={news.error} onScope={value => { setPortfolioNews(value); setReviewNews(false); }} onReview={() => setReviewNews(!reviewNews)}/>}
      </div>
    </div>
  </main>;
}
