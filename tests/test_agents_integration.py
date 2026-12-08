import json
import os

import httpx
from langchain_groq import ChatGroq
import pytest

from app import agents
from app.graph import graph
from main import invoke


@pytest.mark.parametrize(("query", "rejected_function", "failures", "selected"), [
    ("Analisis seluruh provinsi", None, 0, None),
    ("Analisis seluruh provinsi", None, 0, "selected-test"),
    ("Profil Jawa Timur", "audit_and_calculate_indicators", 1, None),
    ("Profil Jawa Timur", "RecommendationDecision", 1, None),
    ("Profil Jawa Timur", "RecommendationDecision", 2, None),
])
def test_groq_tool_protocol(monkeypatch, tmp_path, query, rejected_function, failures, selected):
    expected = {
        "select_route": ("SupervisorDecision", ("intent", "province")),
        "audit_and_calculate_indicators": ("DataDecision", ("domestic_rows",)),
        "load_or_fit_kmeans": ("ClusterDecision", ("k", "quality")),
        "rank_cluster_centroids": ("AnalysisDecision", ("labels",)),
        "match_actions_to_evidence": ("RecommendationDecision", ("evidence_ids",)),
    }
    seen = []
    rejected_models = []
    rejected = 0

    def respond(request):
        nonlocal rejected
        payload = json.loads(request.content)
        if selected:
            assert payload["model"] == selected
        function = payload["tools"][0]["function"]["name"]
        assert len(payload["tools"]) == 1
        if function in expected:
            seen.append(function)
            assert payload["tool_choice"] == {"type": "function", "function": {"name": function}}
            action = payload["tools"][0]["function"]["parameters"]["properties"]["action"]
            assert action["const"] == "run"
            assert f"Panggil {function}" in payload["messages"][0]["content"]
            arguments = {"action": "run"}
        else:
            assert payload["tool_choice"] == "required"
            previous = seen[-1]
            schema, keys = expected[previous]
            assert function == schema
            instruction = payload["messages"][0]["content"]
            assert f"Panggil {schema}" in instruction
            assert f"Panggil {previous}" not in instruction
            tool_result = json.loads(payload["messages"][-1]["content"])
            arguments = {key: tool_result[key] for key in keys}
        if function == rejected_function and rejected < failures:
            rejected += 1
            rejected_models.append(payload["model"])
            return httpx.Response(400, json={"error": {
                "code": "tool_use_failed", "message": "Failed to call a function",
                "failed_generation": "raw-model-output",
            }})
        return httpx.Response(200, json={
            "id": f"test-{function}", "object": "chat.completion", "created": 0, "model": "test",
            "choices": [{"index": 0, "finish_reason": "tool_calls", "message": {
                "role": "assistant", "content": None, "tool_calls": [{
                    "id": f"call-{function}", "type": "function",
                    "function": {"name": function, "arguments": json.dumps(arguments)},
                }],
            }}],
            "usage": {"prompt_tokens": 10, "completion_tokens": 2, "total_tokens": 12},
        })

    with httpx.Client(transport=httpx.MockTransport(respond)) as client:
        def model(name="primary-test"):
            return ChatGroq(model=name, api_key="local-test", max_retries=0, http_client=client)

        monkeypatch.setattr(agents, "groq_model", model)
        monkeypatch.setattr(agents, "fallback_model_id", lambda: "fallback-test")
        if selected:
            result = graph.invoke({"query": query, "mode": "groq", "model": selected, "artifact_dir": str(tmp_path)})
        else:
            result = invoke(query, "groq", artifact_dir=tmp_path)
    assert rejected == failures
    assert rejected_models == ["primary-test", "fallback-test"][:failures]
    role_index = 1 if rejected_function in expected else 4
    events = result["trace"][role_index]["events"]
    error_events = [event for event in events if event.get("error") == "tool_use_failed"]
    assert len(error_events) == failures
    phase = "local_tool" if rejected_function in expected else "structured_response"
    assert all(event["phase"] == phase for event in error_events)
    assert "raw-model-output" not in json.dumps(result["trace"])
    if failures == 2:
        assert result["status"] == "tool_error"
        assert "tool_use_failed" in result["errors"][0]
        assert seen == [*expected, "match_actions_to_evidence"]
        return
    assert result["status"] == "completed", result["trace"]
    expected_calls = list(expected)
    if failures:
        expected_calls.insert(role_index, expected_calls[role_index])
        assert events[-1]["model"] == "fallback-test"
    assert seen == expected_calls
    assert len(result["output"]["rows"]) == (1 if failures else 38)
    assert all(step["events"][-1]["usage"] for step in result["trace"][:5])


def test_groq_rate_limit_stops_without_fallback(monkeypatch, tmp_path):
    calls = []

    def rate_limit(request):
        calls.append(request)
        return httpx.Response(429, json={"error": {"message": "test limit"}})

    with httpx.Client(transport=httpx.MockTransport(rate_limit)) as client:
        model = ChatGroq(model="test", api_key="local-test", max_retries=0, http_client=client)
        monkeypatch.setattr(agents, "groq_model", lambda: model)
        result = invoke("Analisis seluruh provinsi", "groq", artifact_dir=tmp_path)
    assert result["status"] == "tool_error"
    assert len(calls) == 1
    assert "429" in result["errors"][0]
    assert [step["node"] for step in result["trace"]] == ["supervisor", "Analisis Terhenti"]


@pytest.mark.skipif(os.getenv("EDUCA_TEST_GROQ") != "1", reason="Smoke test dengan API Groq bersifat opt-in")
def test_five_groq_agents(tmp_path):
    result = invoke("Analisis seluruh provinsi", "groq", artifact_dir=tmp_path)
    assert result["status"] == "completed", result.get("errors")
    steps = result["trace"][:5]
    assert len({step["node"] for step in steps}) == 5
    assert all(step["mode"] == "groq" and any(
        "tool" in event and event["status"] == "ok" for event in step["events"]
    ) for step in steps)
    assert len(result["output"]["rows"]) == 38
