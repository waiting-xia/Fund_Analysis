import type { FundData } from "../types";
import { Icon } from "./Icon";

function indicator(label: string, n: number | null, unit = "%") {
  return <div><dt>{label}</dt><dd>{n == null ? "—" : (n > 0 ? "+" : "") + n.toFixed(2) + unit}</dd></div>;
}

export function SignalEngine({ fund, onAnalyze }: { fund: FundData; onAnalyze: () => void }) {
  const { quant, score, latest } = fund;
  return <article className="quantPanel" id="signals" aria-label="投资信号引擎">
    <header><span><Icon name="pulse"/>量化解读</span><time>{latest.date}</time></header>
    <h2>{quant?.headline || "关注收益稳定性"}</h2>
    {quant ? <>
      <dl>
        {indicator("20 日收益", quant.r20)}
        {indicator("60 日收益", quant.r60)}
        {indicator("距 60 日高点", quant.drawdown)}
        {indicator("60 日超额", quant.excess, " pp")}
      </dl>
      <p>{quant.excess != null ? `同期${quant.excess > 0 ? "跑赢" : quant.excess < 0 ? "落后" : "持平于"}${quant.benchmark} ${Math.abs(quant.excess).toFixed(2)} 个百分点。` : "缺少同区间基准或净值，暂不比较超额。"}</p>
      <div className="reviewPoint"><b><Icon name="target"/>下次复核</b>{quant.review}</div>
      <details><summary>计算口径{score.total != null ? ` · 历史表现评分 ${score.total.toFixed(0)}/100` : " · 暂不评分"}</summary>
        <p>按净值更新日复合计算。窗口内有 {quant.fallbackDays} 天缺少有效日涨跌幅，改用单位净值变化，分红或拆分可能影响结果。10% 为回撤提示线，非止损指令。pp 表示百分点。</p>
        {score.total != null && score.factors.map(f => f.score != null && <div className="factorLine" key={f.key}><span>{f.detail}</span><meter min={0} max={100} value={f.score}/><b>{f.score.toFixed(0)}</b></div>)}
        <p>评分由近 1 月、3 月、1 年收益及近 252 个更新日的年化波动、最大回撤各占 20% 构成，不预测收益。</p>
      </details>
    </> : <p>货币基金请比较每万份收益和七日年化，不套用净值型基金的动量、回撤和综合评分。</p>}
    <button className="paperButton" onClick={onAnalyze}>结合资讯分析<Icon name="arrowRight"/></button>
  </article>;
}
