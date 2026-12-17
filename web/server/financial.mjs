import { callMcpTool, prepareFinancialProvider } from "./mcp-client.mjs";

export const SOURCE = "同花顺 Financial API";
export const docs = "https://github.com/Hithink-Tech-Org/Financial-API/blob/main/docs/api/fund/";
export const enabled = () => Boolean(process.env.HITHINK_FINANCE_API_KEY?.trim());

// Optional enrichments never delay the public fallback indefinitely.
export async function financial(tool, args, timeout = 5500) {
  if (!enabled()) return null;
  let timer;
  try {
    // The first call may also have to launch Python and negotiate stdio.
    const ready = await Promise.race([
      prepareFinancialProvider(),
      new Promise(resolve => { timer = setTimeout(() => resolve(null), 6500); }),
    ]);
    clearTimeout(timer);
    if (!ready) return null;
    return await Promise.race([
      callMcpTool("hithink", tool, args),
      new Promise(resolve => { timer = setTimeout(() => resolve(null), timeout); }),
    ]);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export function historyCandidate(code, response, fallback) {
  if (response?.code !== code || !response.history?.length || fallback.valueKind === "money") return null;
  // A constant unit NAV is not the daily income of a money-market fund.
  if (response.history.every(p => p.nav === 1) || response.history.some(p => !(p.nav > 0))) return null;
  return { code, name: fallback.name || response.name, valueKind: "nav", history: response.history,
    thscode: response.thscode, source: SOURCE, url: docs + "fund-performance.md" };
}

export function stockSymbol(code) {
  if (!/^(?:[03468]\d{5}|92\d{4})$/.test(code)) return null;
  return code + (/^6/.test(code) ? ".SH" : /^[03]/.test(code) ? ".SZ" : ".BJ");
}

export function indexQuotes(payload, symbols) {
  const quotes = symbols.map(id => payload?.quotes?.find(q => q.thscode === id));
  if (!quotes.every(q => q?.price > 0 && q.name && Number.isFinite(q.changePercent))) return null;
  return { response: { stocks: quotes.map(q => ({
    ...q, now: q.price, percent: q.changePercent / 100, yesterday: q.previousClose,
    quoteTimestamp: payload.timestamp, code: q.thscode.slice(-2) + q.code,
  })), provider: SOURCE, retrievedAt: new Date().toISOString() } };
}

export function valuationFromSnapshot(holdings, payload) {
  const rows = new Map(payload?.items?.map(r => [r.symbol, r]));
  const securities = holdings.flatMap(({ code, name, weight }) => {
    const symbol = stockSymbol(code);
    const row = rows.get(symbol);
    const ratio = Number.parseFloat(weight);
    if (!symbol || !row || !(ratio > 0)) return [];
    return [{ code, name, weight: ratio, pe: row.pe, peKind: "TTM", pb: row.pb, price: null, changePercent: null }];
  });
  const sum = items => items.reduce((n, i) => n + i.weight, 0);
  function harmonic(field) {
    const valid = securities.filter(r => Number.isFinite(r[field]) && r[field] > 0);
    const coverage = sum(valid);
    const denominator = valid.reduce((n, r) => n + r.weight / r[field], 0);
    return [denominator ? coverage / denominator : null, coverage];
  }
  const [pe, peCoverage] = harmonic("pe");
  const [pb, pbCoverage] = harmonic("pb");
  if (pe == null && pb == null) return null;
  return { available: true, pe, pb, peCoverage, pbCoverage, securities, source: SOURCE,
    disclosedWeight: holdings.reduce((n, h) => n + (Number.parseFloat(h.weight) || 0), 0),
    coverage: sum(securities.filter(i => i.pe > 0 || i.pb > 0)), peLabel: "PE (TTM)",
    method: "持仓权重调和平均", retrievedAt: new Date().toISOString(),
    notice: "同花顺 PE TTM、PB MRQ 按披露权重分别计算调和平均，仅纳入正值，不代表全基金估值。" };
}

export function matchedEvidence(board, holdings) {
  if (!board?.tradeDate) return null;
  const symbols = new Set(holdings.map(h => h.thscode || stockSymbol(h.code)).filter(Boolean));
  const matches = rows => rows.filter(r => symbols.has(r.thscode)).slice(0, 20);
  return { tradeDate: board.tradeDate, source: SOURCE, missing: board.missing,
    org: matches(board.org), hot: matches(board.hot) };
}
