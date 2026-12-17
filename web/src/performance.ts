import type { NavPoint, PerformancePoint, PerformanceSeries } from "./types";

export const periods = { "30": "1月", "90": "3月", "180": "6月", "365": "1年", "1095": "3年", all: "全部" };
export type Period = keyof typeof periods;
export type Window = Period | { start: string; end: string };

export function percent(value: number | null | undefined, signed = true) {
  if (value == null || !Number.isFinite(value)) return "—";
  const n = Math.abs(value) < 0.005 ? 0 : value;
  return (n > 0 && signed ? "+" : "") + n.toFixed(2) + "%";
}

function fromHistory(history: NavPoint[], money: boolean): PerformanceSeries {
  let wealth = 1;
  return {
    name: money ? "万份收益折算" : "本基金", role: "fund",
    points: history.map(({ nav, dayGrowth, date }, i) => {
      if (i) {
        if (money) wealth *= 1 + nav / 10000;
        else wealth *= dayGrowth != null && dayGrowth > -100 ? 1 + dayGrowth / 100 : nav / history[i - 1].nav;
      }
      return { date, value: (wealth - 1) * 100 };
    }),
  };
}

function measure(points: PerformancePoint[], money: boolean) {
  const base = 100 + points[0].value;
  let peak = 1, previous = 1, maxDrawdown = 0;
  const returns: number[] = [];
  const path = points.map(({ date, value }, i) => {
    const wealth = (100 + value) / base;
    if (i) returns.push((wealth / previous - 1) * 100);
    previous = wealth;
    peak = Math.max(peak, wealth);
    const drawdown = (wealth / peak - 1) * 100;
    maxDrawdown = Math.min(maxDrawdown, drawdown);
    return { date, value: (wealth - 1) * 100, drawdown };
  });
  let volatility = null;
  if (!money && returns.length >= 20) {
    const mean = returns.reduce((sum, value) => sum + value, 0) / returns.length;
    const variance = returns.reduce((sum, value) => sum + (value - mean) ** 2, 0) / (returns.length - 1);
    volatility = Math.sqrt(variance * 252);
  }
  return { path, gain: path.at(-1)!.value, maxDrawdown: money ? null : maxDrawdown, volatility };
}

export function intervalPerformance(history: NavPoint[], comparisons: PerformanceSeries[], money: boolean, range: Window) {
  const primary = (!money && comparisons.find(s => s.role === "fund")) || fromHistory(history, money);
  const valid = (p: PerformancePoint) => Number.isFinite(p.value) && p.value > -100;
  const points = primary.points.filter(valid);
  const custom = typeof range !== "string";
  const last = (custom ? points.filter(p => p.date <= range.end) : points).at(-1)?.date;
  if (!last || points.length < 2) return null;
  const cutoff = custom || range === "all" ? -Infinity : Date.parse(last) - Number(range) * 86400000;
  const start = custom ? points.find(p => p.date >= range.start) : points.filter(p => Date.parse(p.date) <= cutoff).at(-1);
  const first = start?.date ?? points[0].date;
  if (first >= last || (custom && !start)) return null;
  const inWindow = (p: PerformancePoint) => p.date >= first && p.date <= last && valid(p);
  const fund = { role: primary.role, name: money ? primary.name : "本基金", ...measure(points.filter(inWindow), money) };
  const references = money ? [] : comparisons.filter(s => s.role !== "fund").flatMap(({ name, role, points }) => {
    const window = points.filter(inWindow).sort((a, b) => a.date.localeCompare(b.date));
    if (window[0]?.date !== first || window.at(-1)?.date !== last) return [];
    return [{ name, role, ...measure(window, false) }];
  });
  const label = custom ? "自选" : range === "all" || !start ? "可用区间" : "近" + periods[range];
  return { first, last, label, fund, series: [fund, ...references] };
}

export type Performance = NonNullable<ReturnType<typeof intervalPerformance>>;
