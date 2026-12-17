import test from "node:test";
import assert from "node:assert/strict";
import { intervalPerformance } from "../src/performance.ts";
import { riskMetrics } from "../server/quant.mjs";

const point = (i, value) => ({ date: new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10), value });

test("chart, return and drawdown use the same selected endpoints", () => {
  const fund = { role: "fund", name: "测试", points: [point(0, 0), point(1, 20), point(2, 50), point(3, 5)] };
  const peer = { role: "peer", name: "同类", points: [point(1, 10), point(3, 21)] };
  const other = { role: "benchmark", name: "基准", points: [point(0, 7), point(3, 12)] };
  const result = intervalPerformance([], [fund, peer, other], false, {start:"2026-01-02", end:"2026-01-04"});
  assert.equal(result.series.length, 2);
  assert.equal(result.fund.path[0].value, 0);
  assert.ok(Math.abs(result.fund.gain + 12.5) < 1e-8);
  assert.ok(Math.abs(result.fund.maxDrawdown + 30) < 1e-8);
  assert.ok(Math.abs(result.series[1].gain - 10) < 1e-8);
  assert.equal(result.series[1].volatility, null);
});

test("full-period volatility matches the daily returns used by the risk service", () => {
  const history = Array.from({length: 84}, (_, i) => ({ date: point(i).date, nav: 1, dayGrowth: i % 3 - 1 }));
  const result = intervalPerformance(history, [], false, "90");
  assert.equal(result.label, "可用区间");
  assert.ok(Math.abs(result.fund.volatility - riskMetrics(history).volatility) < 1e-8);
  assert.equal(intervalPerformance(history, [], false, {start:"2026-02-01", end:"2026-02-01"}), null);
  assert.equal(intervalPerformance(history, [], false, "30").fund.path.length, 31);
});

test("money funds compound income instead of treating seven-day yield as daily growth", () => {
  const history = [1, 2, 3].map((nav, i) => ({date: point(i).date, nav, dayGrowth: 5}));
  const { fund } = intervalPerformance(history, [], true, "all");
  assert.ok(Math.abs(fund.gain - (1.0002 * 1.0003 - 1) * 100) < 1e-8);
  assert.equal(fund.volatility, null);
  assert.equal(fund.maxDrawdown, null);
});
