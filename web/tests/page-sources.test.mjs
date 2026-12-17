import assert from "node:assert/strict";
import test from "node:test";
import { combineNotices, pickHistory, selectPortfolio } from "../server/page-sources.mjs";

const code = "510300";
const today = "2026-01-07";
const primary = { code, name: "样本", valueKind: "nav", history: [{ date: "2026-01-05", nav: 1 }] };
const next = { ...primary, history: [{ date: "2026-01-06", nav: 1.02 }] };

test("selects the newest complete source; ties preserve the primary series", () => {
  assert.equal(pickHistory(primary, [{ ...primary }], today), primary);
  assert.equal(pickHistory(primary, [next], today), next);
  assert.equal(pickHistory(primary, [
    { ...next, code: "000198" }, { ...next, valueKind: "money" }, null,
    { ...next, history: [{ date: "2026-01-08", nav: 1.1 }] },
  ], today), primary);
  assert.equal(pickHistory({ ...primary, history: [] }, [null, next], today), next);
  assert.equal(pickHistory({ ...primary, history: [] }, [null], today), null);
});

test("does not carry over older position changes when a webpage is newer", () => {
  const older = { period: "2025-06-30", stocks: [{ code: "300308", name: "甲", weight: 3, changeRatio: 1 }] };
  const page = { code, holdingPeriod: "2025-09-30", source: "证券之星", url: "https://fund.stockstar.com/funds/510300.shtml",
    holdings: [{ code: "300308", name: "甲", weight: 4 }], industries: [{ name: "技术" }],
    industryPeriod: "2025-09-30", allocations: [{ date: "2025-09-30", cash: 10 }] };
  const result = selectPortfolio(code, older, {}, { industries: [] }, page);
  assert.equal(result.holdings[0].weight, "4%");
  assert.equal(result.holdingChanges[0].changeRatio, null);
  assert.equal(result.sources.holdings, page.url);
  assert.equal(result.sources.industries, page.url);
  assert.equal(result.allocations[0].cash, 10);
  const matched = selectPortfolio(code, { ...older, period: "2025-09-30" }, {}, { industries: [] }, page);
  assert.equal(matched.holdingChanges[0].changeRatio, 1);
  assert.equal(matched.holdingSource, "天天基金");
});

test("missing crawler never blocks data from primary sources", () => {
  const archive = { period: "2025年4季度", holdings: [{ code: "000001", name: "乙", weight: "2.1%" }] };
  const result = selectPortfolio(code, {}, archive, { industries: [] }, null);
  assert.equal(result.holdingPeriod, "2025-12-31");
  assert.equal(result.holdingChanges[0].weight, 2.1);
  assert.deepEqual(result.allocations, []);
  assert.equal(result.sources.allocations, null);
});

test("keeps full titles for overlapping announcement links", () => {
  const item = { title: "公告完整标题", url: "https://fund.eastmoney.com/gonggao/510300,AN20251231123456.html" };
  const preview = { ...item, title: "公告…", partialTitle: true };
  assert.deepEqual(combineNotices([preview, item, preview]), [item]);
});

test("industry amount units must agree with weights and same-period assets", () => {
  const period = "2025-09-30";
  const industry = { period, industries: [
    { weight: 55, marketValue: 5500 },
    { weight: 30, marketValue: 30000000 },
    { weight: 10, marketValue: 999999 },
  ] };
  const amounts = date => selectPortfolio(code, {}, {}, industry, {
    allocations: [{ date, netAssets: 100000000 }],
  }).industries.map(row => row.marketValue);
  assert.deepEqual(amounts(period), [5500, 3000, null]);
  assert.deepEqual(amounts("2025-06-30"), [null, null, null]);
});
