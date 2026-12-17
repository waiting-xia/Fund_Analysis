import assert from 'node:assert/strict';
import test from 'node:test';
import { cumulativeSeries, dailyReturn, quantify, riskMetrics } from '../server/quant.mjs';
import { cachedResource, evidenceKey, publicationTime } from '../server/fund-service.mjs';

function history(days = 60, growth = 1) {
  return Array.from({ length: days + 1 }, (_, i) => ({
    date: new Date(Date.UTC(2025, 0, i + 1)).toISOString().slice(0, 10),
    nav: 1, dayGrowth: i ? growth : null,
  }));
}
function near(actual, expected) { assert.ok(Math.abs(actual - expected) < 1e-8, String(actual)); }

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
  assert.notEqual(key(), key({ investorMemory: { risk: 'low' } }));
});
