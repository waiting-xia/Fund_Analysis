// Returns are in percentage units. The first observation is only the starting base.
export function dailyReturn(point, previous) {
  if (Number.isFinite(point.dayGrowth) && point.dayGrowth > -100) return point.dayGrowth;
  return (point.nav / previous.nav - 1) * 100;
}

export function cumulativeSeries(points) {
  let wealth = 1;
  return points.map((point, index) => {
    if (index) wealth *= 1 + dailyReturn(point, points[index - 1]) / 100;
    return { date: point.date, value: (wealth - 1) * 100 };
  });
}

export function riskMetrics(points) {
  const window = points.slice(-253);
  if (window.length < 21) return { volatility: null, maxDrawdown: null };
  const returns = window.slice(1).map((point, index) => dailyReturn(point, window[index]));
  const mean = returns.reduce((sum, value) => sum + value, 0) / returns.length;
  const variance = returns.reduce((sum, value) => sum + (value - mean) ** 2, 0) / (returns.length - 1);
  let peak = 1;
  let maxDrawdown = 0;
  for (const { value } of cumulativeSeries(window)) {
    const wealth = 1 + value / 100;
    peak = Math.max(peak, wealth);
    maxDrawdown = Math.min(maxDrawdown, (wealth / peak - 1) * 100);
  }
  return { volatility: Math.sqrt(variance * 252), maxDrawdown };
}

function relativeReturn(benchmark, start, end, fundReturn) {
  if (!benchmark || fundReturn === null) return null;
  const base = benchmark.points.find(p => p.date === start)?.value;
  const last = benchmark.points.find(p => p.date === end)?.value;
  if (!Number.isFinite(base) || !Number.isFinite(last) || base <= -100) return null;
  return fundReturn - (last - base) / (100 + base) * 100;
}

export function quantify(history, comparisons, kind) {
  if (kind === 'money' || !history.length) return null;
  const window = history.slice(-61);
  const curve = cumulativeSeries(window);
  const latest = curve.at(-1);
  const sessions = window.length - 1;
  const r20 = sessions >= 20 ? cumulativeSeries(window.slice(-21)).at(-1).value : null;
  const r60 = sessions === 60 ? latest.value : null;
  const peak = curve.reduce((best, point) => point.value >= best.value ? point : best);
  const drawdown = r60 === null ? null : (latest.value - peak.value) / (100 + peak.value) * 100;
  const benchmark = comparisons.find(s => s.role === 'benchmark');
  const excess = relativeReturn(benchmark, window[0].date, latest.date, r60);
  const fallbackDays = window.slice(1).filter(p => !Number.isFinite(p.dayGrowth) || p.dayGrowth <= -100).length;
  let headline = '等待完整样本';
  let review = `还需 ${60 - sessions} 个净值更新日，才能判断中短期方向是否一致。`;
  if (r60 !== null) {
    if (r20 > 0 && r60 > 0) {
      headline = '中短期同步走强';
      review = '若近 20 日收益回落至 0% 或以下，重新评估上行趋势。';
    } else if (r20 < 0 && r60 < 0) {
      headline = '中短期同步走弱';
      review = '先核对组合风险敞口。近 20 日收益转正后，再评估是否企稳。';
    } else if (r20 < 0) {
      headline = '中期上涨，短期回落';
      review = '关注近 60 日收益能否保持为正。若转负，复核持仓集中度。';
    } else if (r20 > 0) {
      headline = '短期修复，中期承压';
      review = '近 60 日收益转正前，暂不把短期反弹视为趋势反转。';
    } else {
      headline = '短期持平';
      review = '等近 20 日收益与中期方向一致后再复核趋势。';
    }
    if (drawdown <= -10) {
      headline = '回撤超过预警线';
      review = '距 60 日高点回撤已达 10%，先复核可承受损失。回撤收窄至 10% 以内再检查动量。';
    }
  }
  return { asOf: latest.date, sessions, r20, r60, drawdown, peakDate: r60 === null ? null : peak.date,
    benchmark: benchmark?.name ?? null, excess, fallbackDays, headline, review };
}
