import { docs, SOURCE } from "./financial.mjs";

// Each source must stand on its own. Do not splice two NAV curves, or transfer
// change ratios from a different reporting period to an HTML holdings table.
export function pickHistory(primary, pages, today) {
  const candidates = [primary, ...pages].filter(source =>
    source?.code === primary.code && source.name && source.history?.length &&
    ['nav', 'money'].includes(source.valueKind) &&
    (!primary.valueKind || source.valueKind === primary.valueKind) &&
    source.history.every((row, i) => row.date <= today && Number.isFinite(row.nav) &&
      (!i || row.date > source.history[i - 1].date)));
  return candidates.sort((a, b) => b.history.at(-1).date.localeCompare(a.history.at(-1).date))[0] ?? null;
}

function statementDate(date) {
  const quarter = date?.match(/^(\d{4})年([1-4])季度$/);
  if (quarter) return quarter[1] + '-' + ['03-31', '06-30', '09-30', '12-31'][quarter[2] - 1];
  return /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : null;
}

// Eastmoney's SZ can be in CNY or in ten-thousand CNY. Require a unique
// match to the disclosed weight for the same report, not a fund-type guess.
function verifiedIndustries(industry, allocations) {
  const assets = allocations?.find(row => row.date === industry.period)?.netAssets;
  return industry.industries.map(row => {
    const amount = row.marketValue;
    const candidates = assets > 0 && Number.isFinite(amount) && amount > 0
      ? [amount, amount / 10000].filter(n => Math.abs(n * 10000 / assets * 100 - row.weight) <= 0.01)
      : [];
    return { ...row, marketValue: candidates.length === 1 ? candidates[0] : null };
  });
}

export function selectPortfolio(code, position, archive, industry, page, hithink, sectors) {
  const snapshots = [
    { period: statementDate(hithink?.period), items: hithink?.stocks, source: SOURCE, changes: true },
    { period: statementDate(position.period), items: position.stocks, source: '天天基金', changes: true },
    { period: statementDate(archive.period), source: '天天基金档案',
      items: archive.holdings?.map(h => ({ ...h, weight: Number.parseFloat(h.weight) })) },
    { period: page?.holdingPeriod, source: page?.source, items: page?.holdings, web: true },
  ].map(s => ({ ...s, items: (s.items ?? []).filter(h =>
    h.code && h.name && Number.isFinite(h.weight) && h.weight >= 0 && h.weight <= 100).slice(0, 10) }));
  const chosen = snapshots.filter(s => s.items.length && (!(s.web || s.source === SOURCE) || s.period))
    .sort((a, b) => (b.period ?? '').localeCompare(a.period ?? ''))[0];
  const items = chosen?.items ?? [];
  const coverage = rows => rows.reduce((n, row) => n + row.weight, 0);
  // Cross-border portfolios can have only the mainland sleeve in the industry feed.
  const useFinancial = sectors?.industries?.length && sectors.period && (!industry.industries.length ||
    sectors.period > industry.period || (sectors.period === industry.period &&
      coverage(sectors.industries) >= coverage(industry.industries) - 0.5));
  if (useFinancial) industry = sectors;
  const usePageIndustry = Boolean(page?.industries?.length && page.industryPeriod &&
    (!industry.industries.length || page.industryPeriod > (industry.period ?? '')));
  const holdingsUrl = `https://fundf10.eastmoney.com/ccmx_${code}.html`;
  return {
    holdings: items.map(({ code, name, weight, shares, marketValue }) => ({
      code, name, weight: `${weight}%`, shares, marketValue: marketValue || '',
    })),
    holdingPeriod: chosen?.period ?? null,
    holdingSource: chosen?.source ?? null,
    holdingChanges: chosen?.changes ? items : items.map(({ code, name, weight }) => ({
      code, name, weight, changeType: '未披露变动', changeRatio: null,
    })),
    holdingChangeNotice: chosen?.source === SOURCE ? hithink.notice : chosen?.changes ? position.notice : '仅取得公开持仓权重，暂无可核实的增减持数据。',
    industries: usePageIndustry ? page.industries : verifiedIndustries(industry, page?.allocations),
    industryPeriod: usePageIndustry ? page.industryPeriod : industry.period,
    allocations: page?.allocations ?? [],
    sources: {
      holdings: chosen?.source === SOURCE ? docs + "portfolio-holdings.md" : chosen?.web ? page.url : holdingsUrl,
      industries: usePageIndustry ? page.url : useFinancial ? docs + "fund-portfolio.md" : `https://fundf10.eastmoney.com/hytz_${code}.html`,
      allocations: page?.allocations?.length ? page.url : null,
    },
  };
}

export function combineNotices(items) {
  const unique = new Map();
  for (const item of items) {
    if (!item.title) continue;
    const id = item.url?.match(/,(AN\d+)\.html$/)?.[1];
    const key = id || `${item.publishedAt}:${item.title}`;
    if (!unique.has(key) || (unique.get(key).partialTitle && !item.partialTitle)) unique.set(key, item);
  }
  return [...unique.values()];
}
