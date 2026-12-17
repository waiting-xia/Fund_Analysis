"""Supervisor and specialist agents for the fund research graph.

The specialists deliberately keep deterministic financial calculations inside
whitelisted tools.  Their model call is used to explain the evidence, not to
recalculate authoritative metrics.  This makes every specialist independently
prompted and auditable without allowing an LLM to invent tool results.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any, Callable, Mapping

from fund_agent.analytics import calculate_risk, compare_holdings
from fund_agent.providers import AnalysisProvider
from fund_agent.state import AgentAssignment, AgentResult, SpecialistAgentName


Tool = Callable[[dict[str, Any]], dict[str, Any]]


def read_market_snapshot(snapshot: dict[str, Any]) -> dict[str, Any]:
    market = snapshot["market"]
    return {
        "index_change": market["index_change"],
        "turnover_billion": market["turnover_billion"],
        "advance_decline_ratio": market["advancers"] / max(market["decliners"], 1),
        "market_regime": market["regime"],
        "northbound_note": "采用当前公开口径，不展示已停止公开的实时买卖额",
        "as_of": market["as_of"],
    }


def read_fund_nav(snapshot: dict[str, Any]) -> dict[str, Any]:
    fund = snapshot["fund"]
    nav = snapshot["nav"]
    return {
        "code": fund["code"],
        "name": fund["name"],
        "category": fund["category"],
        "manager": fund["manager"],
        "latest_official_nav": nav[-1],
        "official_nav_published": fund["official_nav_published"],
        "share_change_1d": fund.get("share_change_1d"),
        "momentum": snapshot.get("momentum", {}),
    }


def filter_fund_news(snapshot: dict[str, Any]) -> dict[str, Any]:
    fund = snapshot["fund"]
    holdings = {item["name"] for item in snapshot["holdings"]["current"]}
    keywords = {fund["name"], fund["category"], *holdings}
    selected: list[dict[str, Any]] = []
    for item in snapshot["news"]:
        matches = sorted(word for word in keywords if word and word in item["title"] + item["summary"])
        if matches or item.get("market_wide"):
            importance = item.get("importance", 2)
            selected.append({**item, "matched_entities": matches, "priority": f"P{importance}"})
    return {
        "items": sorted(selected, key=lambda item: item["priority"]),
        "method": "关键词/实体预筛 + News Agent 独立复核",
    }


def calculate_fund_valuation(snapshot: dict[str, Any]) -> dict[str, Any]:
    valuation = snapshot["valuation"]
    percentile = float(valuation["pe_percentile_5y"])
    label = "偏低" if percentile < 30 else "适中" if percentile < 70 else "偏高"
    return {
        **valuation,
        "label": label,
        "score": round(100 - percentile, 2),
        "coverage_note": "基金估值由披露持仓或跟踪指数映射，受披露滞后影响",
    }


def calculate_portfolio_risk(snapshot: dict[str, Any]) -> dict[str, Any]:
    nav_values = [float(item["value"]) for item in snapshot["nav"]]
    benchmark_values = [float(item["value"]) for item in snapshot["benchmark"]]
    return calculate_risk(nav_values, benchmark_values)


def compare_public_holdings(snapshot: dict[str, Any]) -> dict[str, Any]:
    holdings = snapshot["holdings"]
    changes = compare_holdings(holdings["previous"], holdings["current"])
    share_change = snapshot["fund"].get("share_change_1d")
    return {
        "changes": changes,
        "previous_period": holdings["previous_period"],
        "current_period": holdings["current_period"],
        "etf_share_change_1d": share_change,
        "etf_flow_interpretation": (
            "份额增加，显示净申购方向；不等同于基金买入某只证券"
            if share_change is not None and share_change > 0
            else "份额未显示净增加，不能据此确认具体证券交易"
        ),
        "disclaimer": "非披露期内的具体买卖无法从公开数据确认",
    }


TOOL_REGISTRY: Mapping[str, Tool] = {
    "read_market_snapshot": read_market_snapshot,
    "read_fund_nav": read_fund_nav,
    "filter_fund_news": filter_fund_news,
    "calculate_fund_valuation": calculate_fund_valuation,
    "calculate_portfolio_risk": calculate_portfolio_risk,
    "compare_public_holdings": compare_public_holdings,
}


@dataclass(frozen=True)
class SpecialistAgent:
    """A bounded agent with an independent prompt and tool whitelist."""

    name: SpecialistAgentName
    display_name: str
    objective: str
    input_domains: tuple[str, ...]
    allowed_tools: tuple[str, ...]
    system_prompt: str

    def assignment(self, fund_code: str) -> AgentAssignment:
        return {
            "task_id": f"{fund_code}:{self.name}",
            "agent": self.name,
            "objective": self.objective,
            "input_domains": list(self.input_domains),
            "allowed_tools": list(self.allowed_tools),
        }

    def run(
        self,
        assignment: AgentAssignment,
        snapshot: dict[str, Any],
        data_quality: dict[str, Any],
        knowledge_context: list[dict[str, Any]],
        analysis_provider: AnalysisProvider,
    ) -> AgentResult:
        warnings: list[str] = []
        missing = [domain for domain in self.input_domains if not snapshot.get(domain)]
        if missing:
            warnings.append(f"缺少输入域：{', '.join(missing)}")

        tool_calls: list[str] = []
        try:
            outputs: list[dict[str, Any]] = []
            for tool_name in assignment["allowed_tools"]:
                if tool_name not in self.allowed_tools:
                    raise PermissionError(f"{self.display_name} 无权调用工具 {tool_name}")
                tool = TOOL_REGISTRY.get(tool_name)
                if tool is None:
                    raise LookupError(f"未注册工具 {tool_name}")
                outputs.append(tool(snapshot))
                tool_calls.append(tool_name)
            output = outputs[0] if len(outputs) == 1 else {"tool_outputs": outputs}
        except (KeyError, IndexError, TypeError, ValueError, PermissionError, LookupError) as exc:
            return {
                "task_id": assignment["task_id"],
                "agent": self.name,
                "status": "failed",
                "confidence": 0.0,
                "tool_calls": tool_calls,
                "output": {},
                "reasoning": "",
                "warnings": [*warnings, str(exc)],
            }

        confidence = max(0.0, min(float(data_quality.get("score", 0.0)) - 0.15 * len(missing), 1.0))
        status = "degraded" if warnings else "completed"
        reasoning_context = {
            "task": assignment,
            "tool_evidence": output,
            "data_quality": data_quality,
            "theory_knowledge": knowledge_context[:3],
            "rules": [
                "工具结果是事实或确定性计算，禁止重新计算或篡改数值",
                "理论知识只用于解释，不得当作当前基金事实",
                "必须明确数据日期、限制和不确定性",
            ],
        }
        try:
            reasoning = analysis_provider.analyze_specialist(
                self.display_name,
                self.system_prompt,
                reasoning_context,
            )
        except (AttributeError, RuntimeError, OSError, ValueError) as exc:
            status = "degraded"
            warnings.append(f"模型复核不可用，保留确定性工具结果：{exc}")
            reasoning = f"{self.display_name}已完成确定性工具分析，结论以结构化 output 为准。"

        return {
            "task_id": assignment["task_id"],
            "agent": self.name,
            "status": status,
            "confidence": round(confidence, 2),
            "tool_calls": tool_calls,
            "output": output,
            "reasoning": reasoning,
            "warnings": warnings,
        }


SPECIALIST_AGENTS: dict[SpecialistAgentName, SpecialistAgent] = {
    "market": SpecialistAgent(
        name="market",
        display_name="Market Agent",
        objective="识别市场环境、成交活跃度与市场宽度，不直接生成基金交易动作。",
        input_domains=("market",),
        allowed_tools=("read_market_snapshot",),
        system_prompt=(
            "你是 Market Agent。只解释指数涨跌、成交额、市场宽度和市场状态；"
            "引用工具数值并标明时点，不得编造北向资金或替代最终决策 Agent 给出交易指令。"
        ),
    ),
    "fund": SpecialistAgent(
        name="fund",
        display_name="Fund Agent",
        objective="分析基金净值、类别、经理、动量和份额信息。",
        input_domains=("fund", "nav", "momentum"),
        allowed_tools=("read_fund_nav",),
        system_prompt=(
            "你是 Fund Agent。严格区分正式净值、估算信息和收益动量；"
            "只分析基金自身信息，不推测未披露持仓，也不输出最终买卖动作。"
        ),
    ),
    "news": SpecialistAgent(
        name="news",
        display_name="News Agent",
        objective="对基金、板块与重仓相关资讯进行实体匹配、分级和事实核验。",
        input_domains=("fund", "holdings", "news"),
        allowed_tools=("filter_fund_news",),
        system_prompt=(
            "你是 News Agent。根据标题、摘要、来源、日期和匹配实体判断相关性；"
            "必须区分报道事实与影响推断，不得把新闻标题扩写成未经证实的事实。"
        ),
    ),
    "valuation": SpecialistAgent(
        name="valuation",
        display_name="Valuation Agent",
        objective="解释 PE/PB、历史分位和持仓映射估值，并披露估值口径限制。",
        input_domains=("valuation", "holdings"),
        allowed_tools=("calculate_fund_valuation",),
        system_prompt=(
            "你是 Valuation Agent。只使用工具给出的 PE、PB 和历史分位；"
            "强调基金估值是持仓或指数映射且存在披露滞后，不得把低估值等同于必然上涨。"
        ),
    ),
    "risk": SpecialistAgent(
        name="risk",
        display_name="Risk Agent",
        objective="计算并解释波动率、最大回撤、相关性和风险调整后收益。",
        input_domains=("nav", "benchmark"),
        allowed_tools=("calculate_portfolio_risk",),
        system_prompt=(
            "你是 Risk Agent。风险指标必须以确定性工具结果为准，不得自行改算；"
            "解释样本窗口和历史指标局限，不替代用户风险承受能力判断。"
        ),
    ),
    "flow_holdings": SpecialistAgent(
        name="flow_holdings",
        display_name="Flow & Holdings Agent",
        objective="比较公开持仓期差异和基金份额变化，识别可验证的资金方向。",
        input_domains=("fund", "holdings"),
        allowed_tools=("compare_public_holdings",),
        system_prompt=(
            "你是 Flow & Holdings Agent。只比较两个公开披露期的持仓权重和份额变化；"
            "不得把季度差异描述为具体交易日买卖，不得声称跟踪到个人或机构实时操作。"
        ),
    ),
}


class FundResearchSupervisor:
    """Plans specialist work and validates the fan-in contract."""

    name = "Fund Research Supervisor Agent"
    system_prompt = (
        "你负责基金研究任务拆分、权限隔离、结果完整性校验和最终决策汇总。"
        "专业指标以 Specialist Agent 的工具结果为准；不得补造失败 Agent 的证据。"
    )

    def create_plan(self, fund_code: str) -> list[AgentAssignment]:
        return [agent.assignment(fund_code) for agent in SPECIALIST_AGENTS.values()]

    def merge(self, plan: list[AgentAssignment], results: list[AgentResult]) -> dict[str, Any]:
        by_agent = {result["agent"]: result for result in results}
        expected = [assignment["agent"] for assignment in plan]
        failures: list[str] = []
        warnings: list[str] = []
        ordered_results: list[AgentResult] = []

        for agent_name in expected:
            result = by_agent.get(agent_name)
            if result is None:
                failures.append(f"{agent_name} 未返回结果")
                continue
            ordered_results.append(result)
            warnings.extend(f"{agent_name}: {warning}" for warning in result["warnings"])
            if result["status"] == "failed":
                failures.append(f"{agent_name} 执行失败")

        outputs = {
            result["agent"]: result["output"]
            for result in ordered_results
            if result["status"] != "failed"
        }
        summary = {
            "supervisor": self.name,
            "protocol": "AgentAssignment/AgentResult over LangGraph Shared State",
            "planned": len(plan),
            "completed": sum(result["status"] == "completed" for result in ordered_results),
            "degraded": sum(result["status"] == "degraded" for result in ordered_results),
            "failed": len(failures),
            "agents": [
                {
                    "name": result["agent"],
                    "status": result["status"],
                    "confidence": result["confidence"],
                    "tool_calls": result["tool_calls"],
                }
                for result in ordered_results
            ],
        }
        return {
            "outputs": outputs,
            "ordered_results": ordered_results,
            "summary": summary,
            "warnings": warnings,
            "errors": failures,
        }
