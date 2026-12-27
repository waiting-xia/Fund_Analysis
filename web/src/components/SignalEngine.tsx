import type { FundData, QuantSignal } from "../types";
import { Icon } from "./Icon";

function indicator(label: string, n: number | null, threshold?: number) {
  return <div>
    <dt>{label}</dt>
    <dd>{n == null || !Number.isFinite(n) ? "—" : (threshold && n > 0 ? "+" : "") + n.toFixed(2) + "%"}</dd>
    {threshold != null && <dd className="triggerBand">门槛 ±{threshold.toFixed(2)}%</dd>}
  </div>;
}

export function SignalEngine({ fund, signal, isHeld }: { fund: FundData; signal: QuantSignal; isHeld: boolean }) {
  const { quant, score, latest } = fund;
  const { thresholds, reason, review } = signal;
  const action = isHeld ? signal.held : signal.entry;
  return <section className="quantPanel" id="signals" aria-label="投资信号引擎">
    <header>
      <span><Icon name="pulse"/>量化解读</span>
      <time>净值截至 {latest.date}</time>
    </header>
    <div className="quantVerdict">
      <strong data-action={action}>{action}</strong>
      <span>{reason}</span>
    </div>
    {quant && <dl>
      {indicator("20 日收益", quant.r20, thresholds?.t20)}
      {indicator("60 日收益", quant.r60, thresholds?.t60)}
      {indicator("距 60 日高点", quant.drawdown)}
      {indicator("年化波动率", fund.metrics.volatility)}
    </dl>}
    <div className="reviewPoint"><b><Icon name="target"/>下次复核</b>{review}</div>
    {quant && <details>
      <summary>查看判断规则与计算口径{score.total != null ? ` · 历史表现评分 ${score.total.toFixed(0)}/100` : ""}</summary>
      {thresholds && <>
        <p><b>买入 / 加仓：</b>20 日收益 ≥ +{thresholds.t20}%，60 日收益 ≥ +{thresholds.t60}%，且回撤幅度小于 {thresholds.entryDrawdown}%。</p>
        <p><b>卖出：</b>20 日收益 ≤ −{thresholds.t20}%，60 日收益 ≤ −{thresholds.t60}%，且回撤幅度达到 {thresholds.exitDrawdown}% 或以上。未持有时维持空仓。</p>
        <p><b>其他情况：</b>已持有则持有，未持有则维持空仓。门槛按年化波动率 × √(天数 / 252) × 0.5 计算，20 日最低 1%，60 日最低 2%。按百分数保留两位小数比较。</p>
      </>}
      <p>按净值更新日复合计算收益，回撤相对于近 60 日收益曲线的高点。年化波动率使用最近最多 252 日的收益。{quant.fallbackDays > 0 && `其中 ${quant.fallbackDays} 天使用单位净值倒算收益，不据此触发买卖。`}</p>
      <p>{quant.excess != null ? `60 日同期${quant.excess > 0 ? "跑赢" : quant.excess < 0 ? "落后" : "持平于"}${quant.benchmark} ${Math.abs(quant.excess).toFixed(2)} 个百分点。` : "缺少同区间基准或净值，暂不比较超额。"}</p>
      {score.total != null && <>
        {score.factors.map(f => f.score != null && <div className="factorLine" key={f.key}><span>{f.detail}</span><meter min={0} max={100} value={f.score}/><b>{f.score.toFixed(0)}</b></div>)}
        <p>历史评分按近 1 月、3 月、1 年收益、年化波动和最大回撤各占 20% 计算，不参与买卖判断。</p>
      </>}
    </details>}
    <small>仅依据历史净值，未计入新闻、个人成本或交易费。规则未经回测验证，仅供研究。</small>
  </section>;
}
