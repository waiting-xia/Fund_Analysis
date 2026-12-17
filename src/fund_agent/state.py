"""JSON-serializable state shared by all LangGraph nodes."""

from __future__ import annotations

import operator
from typing import Annotated, Any, Literal, TypedDict


ReportType = Literal["morning", "evening", "on_demand"]
SpecialistAgentName = Literal[
    "market",
    "fund",
    "news",
    "valuation",
    "risk",
    "flow_holdings",
]


class AgentRequest(TypedDict):
    fund_code: str
    report_type: ReportType
    as_of: str | None


class AgentAssignment(TypedDict):
    """Supervisor-to-specialist task envelope."""

    task_id: str
    agent: SpecialistAgentName
    objective: str
    input_domains: list[str]
    allowed_tools: list[str]


class AgentResult(TypedDict):
    """Specialist-to-supervisor result envelope."""

    task_id: str
    agent: SpecialistAgentName
    status: Literal["completed", "degraded", "failed"]
    confidence: float
    tool_calls: list[str]
    output: dict[str, Any]
    reasoning: str
    warnings: list[str]


class FundAgentState(TypedDict, total=False):
    request: AgentRequest
    raw_snapshot: dict[str, Any]
    data_quality: dict[str, Any]
    knowledge_context: list[dict[str, Any]]
    agent_plan: list[AgentAssignment]
    agent_results: Annotated[list[AgentResult], operator.add]
    current_agent_results: list[AgentResult]
    agent_summary: dict[str, Any]
    agent_trace: list[dict[str, Any]]
    market_analysis: dict[str, Any]
    fund_analysis: dict[str, Any]
    news_analysis: dict[str, Any]
    valuation_analysis: dict[str, Any]
    risk_analysis: dict[str, Any]
    factor_signal: dict[str, Any]
    flow_analysis: dict[str, Any]
    deep_analysis: dict[str, Any]
    report: str
    errors: list[str]
    warnings: list[str]
    status: Literal["pending", "running", "completed", "failed"]
