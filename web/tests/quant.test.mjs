import assert from 'node:assert/strict';
import test from 'node:test';
import { cumulativeSeries, dailyReturn, quantify, quantSignal, riskMetrics } from '../server/quant.mjs';
import fundService, { cachedResource, evidenceKey, publicationTime } from '../server/fund-service.mjs';

function history(days = 60, growth = 1) {
  return Array.from({ length: days + 1 }, (_, i) => ({
    date: new Date(Date.UTC(2025, 0, i + 1)).toISOString().slice(0, 10),
    nav: 1, dayGrowth: i ? growth : null,
  }));
}
function near(actual, expected) { assert.ok(Math.abs(actual - expected) < 1e-8, String(actual)); }

function navFund(rows) {
  return { latest: rows.at(-1), valueKind: 'nav', quant: quantify(rows, [], 'nav'),
    metrics: riskMetrics(rows), stale: false, fromPage: false };
}

test('same NAV series produces different actions for entry and existing positions without a model or benchmark', () => {
  for (const [growth, entry, held] of [[0.2, '买入', '加仓'], [0, '维持空仓', '持有'], [-0.3, '维持空仓', '卖出']]) {
    const fund = navFund(history(60, growth));
    const result = quantSignal(fund);
    assert.equal(result.entry, entry);
    assert.equal(result.held, held);
    assert.ok(result.reason && result.review);
    assert.deepEqual(quantSignal({ ...fund, score: { total: growth > 0 ? 0 : 100 } }), result);
  }
});

test('volatility widens trigger bands and drawdown alone cannot force a sale', () => {
  const fund = navFund(history());
  const signal = (r20, r60, drawdown, volatility = 0) => quantSignal({
    ...fund, metrics: { volatility }, quant: { ...fund.quant, r20, r60, drawdown },
  });
  assert.equal(signal(1, 2, 0).entry, '买入');
  assert.equal(signal(1, 2, 0, 30).entry, '维持空仓');
  assert.equal(signal(6, 9, -5).held, '持有');
  assert.equal(signal(6, 9, -4.99).held, '加仓');
  assert.equal(signal(3, -12, -14).held, '持有');
  assert.equal(signal(-3, -5, -9.99).held, '持有');
  assert.equal(signal(-1, -2, -9.999999999).held, '卖出');
  assert.equal(signal(-1, -2, -10, 35).held, '持有');
});

test('missing, stale and unsuitable data are not treated as holds or sells', () => {
  const fund = navFund(history(60, -0.5));
  const distributed = history(60, 0);
  distributed.at(-1).nav = 0.7;
  distributed.at(-1).dayGrowth = null;
  for (const overrides of [
    navFund(distributed), navFund(history(59)), { valueKind: 'money', quant: null },
    { stale: true }, { fromPage: true }, { latest: { date: '2026-01-01' } },
    { metrics: { volatility: null } }, { quant: { ...fund.quant, drawdown: NaN } },
    { quant: { ...fund.quant, r20: null } }, { quant: { ...fund.quant, r60: -Infinity } },
  ]) {
    const result = quantSignal({ ...fund, ...overrides });
    assert.equal(result.entry, '暂不判断');
    assert.equal(result.held, '暂不判断');
    assert.equal(result.thresholds, null);
    assert.ok(result.reason && result.review);
  }
});

test('fund details provide the same local decision with and without model credentials', async t => {
  const savedKey = process.env.HITHINK_FINANCE_API_KEY;
  delete process.env.HITHINK_FINANCE_API_KEY;
  t.after(() => {
    if (savedKey !== undefined) process.env.HITHINK_FINANCE_API_KEY = savedKey;
  });
  const rows = history(60, 0.2).map((point, i) => ({
    x: Date.now() - (60 - i) * 86400000, y: 1.002 ** i, equityReturn: point.dayGrowth,
  }));
  const script = `var fS_code="123456";var fS_name="测试基金";var Data_netWorthTrend=${JSON.stringify(rows)};`;
  const fetch = t.mock.method(globalThis, 'fetch', async url =>
    new Response(url.includes('pingzhongdata') ? script : ''));
  const detail = async env => {
    const response = await fundService.fetch(new Request('http://localhost/api/fund?code=123456'), env);
    assert.equal(response.status, 200);
    return response.json();
  };
  const offline = await detail({});
  assert.equal(offline.modelConfigured, false);
  assert.equal(offline.quantSignal.entry, '买入');
  const online = await detail({ OPENAI_API_KEY: 'test-only-credential' });
  assert.equal(online.modelConfigured, true);
  assert.doesNotMatch(JSON.stringify(online), /test-only-credential/);
  assert.deepEqual(offline.quantSignal, online.quantSignal);
  assert.equal(fetch.mock.callCount(), 2); // NAV and profile only, then a cache hit.
});

test('compounds 20/60 updates, rebases benchmark and refuses mismatched dates', () => {
  const rows = history();
  const points = [{ date: rows[0].date, value: 20 }, { date: rows.at(-1).date, value: 32 }];
  const compare = [{ name: 'index', role: 'benchmark', points }];
  const result = quantify(rows, compare, 'nav');
  near(result.r20, (1.01 ** 20 - 1) * 100);
  near(result.r60, (1.01 ** 60 - 1) * 100);
  near(result.excess, result.r60 - 10);
  assert.equal(result.fallbackDays, 0);
  points[0].date = rows[1].date;
  assert.equal(quantify(rows, compare, 'nav').excess, null);
});

test('prefers published growth on distribution days and counts NAV fallbacks', () => {
  const rows = history(20, 0);
  rows.at(-1).nav = .8;
  near(cumulativeSeries(rows).at(-1).value, 0);
  rows.at(-1).dayGrowth = null;
  near(dailyReturn(rows.at(-1), rows.at(-2)), -20);
  assert.equal(quantify(rows, [], 'nav').fallbackDays, 1);
  near(riskMetrics(rows).maxDrawdown, -20);
  near(riskMetrics(rows).volatility, Math.sqrt(252 * 20));
});

test('no artificial one-year signals or money-fund NAV ratios', () => {
  assert.equal(quantify(history(), [], 'money'), null);
  assert.equal(quantify(history(19), [], 'nav').r20, null);
  assert.equal(quantify(history(59), [], 'nav').drawdown, null);
  assert.equal(riskMetrics(history(19)).volatility, null);
  const rows = history(60, 0);
  rows.at(-2).dayGrowth = -20;
  rows.at(-1).dayGrowth = 5;
  const result = quantify(rows, [], 'nav');
  near(result.drawdown, -16);
  near(riskMetrics(rows).maxDrawdown, -20);
  assert.match(result.headline, /回撤/);
});

test('coalesces pending requests, expires completed ones, retries after failure', async () => {
  const cache = new Map();
  let calls = 0;
  const load = () => ++calls;
  const get = () => cachedResource(cache, 'a', 0, load);
  assert.deepEqual(await Promise.all([get(), get()]), [1, 1]);
  assert.equal(await get(), 2);
  await assert.rejects(cachedResource(cache, 'a', 100, () => { throw new Error('failed'); }));
  assert.equal(await get(), 3);
});

test('China-local news is not delayed by a server configured for UTC', () => {
  assert.equal(publicationTime('2026-12-11 10:00:00'), Date.parse('2026-12-11T02:00:00Z'));
  assert.equal(publicationTime('2026-12-11'), Date.parse('2026-12-10T16:00:00Z'));
});

test('AI cache tracks evidence and investor context, not transport time', () => {
  const key = overrides => evidenceKey('model', 'relay', {
    latest: { date: '2026-12-11' }, recentInformation: [], investorMemory: {},
    snapshot: { market: { price: 3, fetchedAt: 1 } }, ...overrides,
  });
  assert.equal(key(), key({ snapshot: { market: { price: 3, fetchedAt: 2 } } }));
  assert.notEqual(key(), key({ snapshot: { market: { price: 4, fetchedAt: 2 } } }));
  assert.notEqual(key(), key({ latest: { date: '2026-12-12' } }));
  assert.notEqual(key(), key({ recentInformation: ['news'] }));
  assert.notEqual(key({ portfolioRelation: { isHeld: false } }), key({ portfolioRelation: { isHeld: true } }));
  assert.notEqual(key(), key({ investorMemory: { risk: 'low' } }));
});
