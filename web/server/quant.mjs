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

// A rule-based screen, not the historical performance score or an LLM confidence.
// Keep both perspectives on the same NAV snapshot; switching never requires I/O.
export function quantSignal({ valueKind, stale, fromPage, latest, quant, metrics }) {
  const skip = (reason, review) => ({ entry: '暂不判断', held: '暂不判断', reason, review, thresholds: null });
  if (valueKind === 'money') {
    return skip('货币基金不适用净值趋势策略。', '比较每万份收益、七日年化和申赎安排。');
  }
  if (stale) return skip('净值已超过 7 天未更新。', '核对最新公告，等待净值恢复更新。');
  if (fromPage) return skip('目前只有网页短样本。', '待完整净值序列恢复后再判断。');
  if (!quant || !latest?.date || quant.asOf !== latest.date) {
    return skip('量化数据与最新净值未对齐。', '等待同一净值日的完整数据。');
  }
  const { sessions, r20, r60, drawdown, fallbackDays } = quant;
  if (sessions < 60) {
    return skip(`仅有 ${sessions} 个收益样本，需要 60 个。`, `还需 ${60 - sessions} 个净值更新日。`);
  }
  if (fallbackDays > 0) {
    return skip(`近 60 日有 ${fallbackDays} 天缺少有效涨跌幅，分红或拆分可能干扰判断。`, '等待有效日收益补齐后复核。');
  }
  const volatility = metrics?.volatility;
  if (sessions !== 60 || fallbackDays !== 0 || ![r20, r60, drawdown, volatility].every(Number.isFinite)
      || volatility < 0 || drawdown > 0 || drawdown < -100 || r20 < -100 || r60 < -100) {
    return skip('收益或风险指标缺失或异常。', '核实净值、波动率和回撤后再判断。');
  }

  // Half a horizon's volatility, with a floor to filter small moves. Compare
  // at the displayed precision so that e.g. -9.999999% is treated as -10%.
  const round = n => Number(n.toFixed(2));
  const band = (days, floor) => round(Math.max(floor, 0.5 * volatility * Math.sqrt(days / 252)));
  const thresholds = { t20: band(20, 1), t60: band(60, 2), entryDrawdown: 5, exitDrawdown: 10 };
  const { t20, t60, entryDrawdown, exitDrawdown } = thresholds;
  const rising = round(r20) >= t20 && round(r60) >= t60;
  const falling = round(r20) <= -t20 && round(r60) <= -t60;
  const loss = -round(drawdown);
  if (rising && loss < entryDrawdown) {
    return { entry: '买入', held: '加仓', thresholds,
      reason: `20 日、60 日收益均达到上涨门槛，回撤小于 ${entryDrawdown}%。`,
      review: `任一收益跌破对应门槛，或回撤达到 ${entryDrawdown}%，买入信号失效。` };
  }
  if (falling && loss >= exitDrawdown) {
    return { entry: '维持空仓', held: '卖出', thresholds,
      reason: `20 日、60 日跌幅均达到门槛，回撤已达 ${exitDrawdown}% 预警线。`,
      review: `任一跌幅低于对应门槛，或回撤小于 ${exitDrawdown}%，重新评估下行风险。` };
  }
  const reason = rising ? `两段收益达标，但回撤尚未收窄到 ${entryDrawdown}% 以下。`
    : falling ? `两段收益同步走弱，但回撤尚未达到 ${exitDrawdown}% 预警线。`
    : loss >= exitDrawdown ? '回撤较深，但两段收益未同时触发下行条件。'
    : r20 * r60 < 0 ? '20 日与 60 日走势相反，短中期趋势不一致。'
    : '20 日、60 日收益未同时达到同方向的门槛。';
  const review = rising ? `关注回撤能否降至 ${entryDrawdown}% 以下，同时两段收益继续达标。`
    : falling ? `若两段收益仍弱且回撤达到 ${exitDrawdown}%，重新评估风险。`
    : `下次净值更新时，复核两段收益是否同向越过 ±${t20}% 和 ±${t60}% 的门槛。`;
  return { entry: '维持空仓', held: '持有', reason, review, thresholds };
}
