import test from "node:test";
import assert from "node:assert/strict";
import { SOURCE, historyCandidate, indexQuotes, matchedEvidence, stockSymbol, valuationFromSnapshot } from "../server/financial.mjs";
import { handleApi } from "../server/fund-service.mjs";
import { pickHistory, selectPortfolio } from "../server/page-sources.mjs";

test("board API rejects invalid input before requesting data, and fails closed without a key", async () => {
  const get = (suffix, method = "GET") =>
    handleApi(new Request("http://localhost/api/market/dragon-tiger" + suffix, { method }), {});
  assert.equal((await get("?date=2026-02-30")).status, 400);
  assert.equal((await get("?date=2099-01-01")).status, 400);
  assert.equal((await get("", "POST")).status, 405);
  const saved = process.env.HITHINK_FINANCE_API_KEY;
  try {
    delete process.env.HITHINK_FINANCE_API_KEY;
    assert.equal((await get("")).status, 503);
  } finally {
    if (saved !== undefined) process.env.HITHINK_FINANCE_API_KEY = saved;
  }
});

test("give AI only matching securities; do not merge dates, periods or labels", () => {
  const one = { thscode: "600000.SH", days: 1, net: 13 };
  const three = { ...one, days: 3, net: -44 };
  const foreign = { thscode: "000001.SZ" };
  const board = { tradeDate: "2026-01-06", org: [one, three, foreign], hot: [foreign], missing: [] };
  assert.equal(stockSymbol("920001"), "920001.BJ");
  assert.equal(stockSymbol("NVDA"), null);
  const result = matchedEvidence(board, [{ code: "600000" }, { code: "000001", thscode: "000001.HK" }]);
  assert.deepEqual(result.org, [one, three]);
  assert.deepEqual(result.hot, []);
  assert.equal(result.tradeDate, board.tradeDate);
  assert.equal(matchedEvidence(null, []), null);
});

test("prefer Financial API on equal dates, retain newer history and money income", () => {
  const base = { code: "012922", valueKind: "nav", name: "A", history: [{ date: "2026-01-05", nav: 2 }] };
  const api = historyCandidate(base.code, base, base);
  assert.equal(pickHistory(api, [base], "2026-01-06").source, SOURCE);
  const fresh = { ...base, history: [{ date: "2026-01-06", nav: 3 }] };
  assert.equal(pickHistory(api, [fresh], "2026-01-06"), fresh);
  assert.equal(historyCandidate(base.code, base, { valueKind: "money" }), null);
  assert.equal(historyCandidate(base.code, { ...base, history: [{ nav: 1 }] }, base), null);
  const source = { period: "2026-03-31", stocks: [{ name: "A", code: "600000", weight: 2 }] };
  const select = period => selectPortfolio(base.code, source, {}, { industries: [] }, null, { ...source, period });
  assert.equal(select(source.period).holdingSource, SOURCE);
  assert.equal(select("2025-12-31").holdingSource, "天天基金");
});

test("index ratios are converted once and incomplete sets use fallback", () => {
  const q = { code: "000001", name: "上证指数", thscode: "000001.SH", price: 3000, changePercent: 2.5 };
  assert.equal(indexQuotes({ quotes: [q] }, [q.thscode]).response.stocks[0].percent, 0.025);
  assert.equal(indexQuotes({ quotes: [q] }, [q.thscode, "399001.SZ"]), null);
});

test("PE and PB use separate positive-only weighted harmonic coverage", () => {
  const v = valuationFromSnapshot([{ code: "600000", weight: "3%" }, { code: "000001", weight: "6%" }],
    { items: [{ symbol: "600000.SH", pe: 10, pb: -1 }, { symbol: "000001.SZ", pe: 20, pb: 4 }] });
  assert.deepEqual([v.pe, v.pb, v.peCoverage, v.pbCoverage], [15, 4, 9, 6]);
});
