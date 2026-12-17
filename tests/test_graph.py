import unittest

from fund_agent.agents import SPECIALIST_AGENTS
from fund_agent.graph import build_graph
from fund_agent.providers import DeterministicAnalysisProvider


class RecordingAnalysisProvider(DeterministicAnalysisProvider):
    def __init__(self):
        self.specialist_calls: list[tuple[str, str]] = []

    def analyze_specialist(self, agent_name, system_prompt, context):
        self.specialist_calls.append((agent_name, system_prompt))
        return super().analyze_specialist(agent_name, system_prompt, context)


class FailingSpecialistProvider(DeterministicAnalysisProvider):
    def analyze_specialist(self, agent_name, system_prompt, context):
        raise RuntimeError(f"{agent_name} model unavailable")


def invoke(graph, fund_code="510300", report_type="evening"):
    return graph.invoke(
        {
            "request": {
                "fund_code": fund_code,
                "report_type": report_type,
                "as_of": None,
            },
            "status": "pending",
        },
        config={"configurable": {"thread_id": f"test-{fund_code}-{report_type}"}},
    )


class GraphTests(unittest.TestCase):
    def test_graph_generates_complete_report(self):
        provider = RecordingAnalysisProvider()
        result = invoke(build_graph(analysis_provider=provider))
        self.assertEqual(result["status"], "completed")
        self.assertGreater(result["factor_signal"]["total_score"], 0)
        self.assertTrue(result["flow_analysis"]["changes"])
        self.assertTrue(result["knowledge_context"])
        self.assertEqual(result["agent_summary"]["planned"], 6)
        self.assertEqual(result["agent_summary"]["completed"], 6)
        self.assertEqual(result["agent_summary"]["failed"], 0)
        self.assertEqual(len(result["agent_results"]), 6)
        self.assertEqual(len(result["agent_trace"]), 12)
        self.assertEqual({item["agent"] for item in result["agent_results"]}, set(SPECIALIST_AGENTS))
        self.assertEqual({name for name, _prompt in provider.specialist_calls}, {
            agent.display_name for agent in SPECIALIST_AGENTS.values()
        })
        self.assertEqual(len({prompt for _name, prompt in provider.specialist_calls}), 6)
        self.assertIn("资金与持仓变动分析", result["report"])
        self.assertIn("理论依据", result["report"])
        self.assertIn("正式净值尚未披露", result["report"])

    def test_graph_rejects_invalid_fund_code(self):
        result = invoke(build_graph(analysis_provider=DeterministicAnalysisProvider()), fund_code="ABC")
        self.assertEqual(result["status"], "failed")
        self.assertIn("6 位数字", result["report"])

    def test_specialist_rejects_tool_outside_its_whitelist(self):
        market_agent = SPECIALIST_AGENTS["market"]
        assignment = market_agent.assignment("510300")
        assignment["allowed_tools"] = ["calculate_portfolio_risk"]
        result = market_agent.run(
            assignment,
            {},
            {"score": 1.0},
            [],
            DeterministicAnalysisProvider(),
        )
        self.assertEqual(result["status"], "failed")
        self.assertFalse(result["tool_calls"])
        self.assertIn("无权调用工具", result["warnings"][-1])

    def test_specialist_model_failure_degrades_to_tool_evidence(self):
        result = invoke(build_graph(analysis_provider=FailingSpecialistProvider()))
        self.assertEqual(result["status"], "completed")
        self.assertEqual(result["agent_summary"]["degraded"], 6)
        self.assertEqual(result["agent_summary"]["failed"], 0)
        self.assertTrue(result["risk_analysis"])
        self.assertTrue(result["flow_analysis"]["changes"])


if __name__ == "__main__":
    unittest.main()
