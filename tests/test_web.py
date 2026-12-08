import json
from threading import Event

import pytest

pytest.importorskip("fastapi")
pytest.importorskip("reportlab")

from fastapi.testclient import TestClient
from groq import Groq
import httpx

from app import web
from app.data import PROVINCES
from app.web import create_app
from app.web_runs import AGENTS, RunManager


@pytest.fixture
def manager(tmp_path):
    return RunManager(output_root=tmp_path / "outputs", artifact_root=tmp_path / "artifacts")


def test_dashboard_api_and_map(manager):
    with TestClient(create_app(manager)) as client:
        assert client.get("/").status_code == 200
        assert client.get("/api/health").json()["backend"] == "online"
        data = client.get("/api/dataset").json()
        assert data["audit"]["input_rows"] == 39
        assert data["audit"]["domestic_rows"] == 38
        assert len(data["processed"]["rows"]) == 38
        assert "students_per_group" in client.get("/api/dataset/processed.csv").text
        assert len(client.get("/api/graph").json()["nodes"]) == 11
        features = client.get("/web/vendor/indonesia.geojson").json()["features"]
        names = {feature["properties"]["PROVINSI"] for feature in features}
        names.remove("Daerah Istimewa Yogyakarta")
        assert names | {"DI Yogyakarta"} == set(PROVINCES)
        assert len(features) == len(PROVINCES)
        assert client.get("/api/runs").json() == []


@pytest.mark.parametrize(("available", "status"), [
    (True, "online"), (False, "model_unavailable"),
])
def test_groq_health_lists_models_with_slash(manager, monkeypatch, available, status):
    model = "qwen/qwen3.8-27b"
    alternate = "openai/gpt-oss-20b"
    calls = []

    def respond(request):
        calls.append((request.method, request.url.path))
        ids = [alternate, "whisper-large-v3"] + ([model] if available else [])
        data = [{"id": key, "active": True, "object": "model", "created": 0,
                 "owned_by": "test"} for key in ids]
        return httpx.Response(200, json={"object": "list", "data": data})

    monkeypatch.setenv("GROQ_MODEL", model)
    monkeypatch.setenv("GROQ_API_KEY", "test-only")
    monkeypatch.setattr(web, "Groq", lambda **kwargs: Groq(
        **kwargs, http_client=httpx.Client(transport=httpx.MockTransport(respond))
    ))
    monkeypatch.setattr(manager, "execute", lambda run: run.publish("finished", status="completed"))
    payload = {"query": "Statistik Jawa Timur", "mode": "groq", "model": alternate}
    with TestClient(create_app(manager)) as client:
        assert client.get("/api/health").json()["groq_check"] == {}
        assert client.post("/api/runs", json=payload).status_code == 422
        assert not calls
        check = client.post("/api/health/groq").json()
        assert check["status"] == status
        assert {"id": alternate, "selectable": True} in check["models"]
        assert {"id": "whisper-large-v3", "selectable": False} in check["models"]
        assert client.get("/api/health").json()["groq_check"]["model"] == model
        assert client.post("/api/runs", json={**payload, "model": "whisper-large-v3"}).status_code == 422
        assert client.post("/api/runs", json={**payload, "mode": "demo"}).status_code == 422
        started = client.post("/api/runs", json=payload)
        assert started.status_code == 202
        assert manager.runs[started.json()["id"]].model == alternate
        assert calls == [("GET", "/openai/v1/models")]


@pytest.mark.parametrize(("query", "expected"), [
    ("Analisis seluruh provinsi", list(AGENTS)),
    ("Profil Jawa Timur", list(AGENTS)),
    ("Statistik Jawa Timur", ["supervisor", "pengolahan_data"]),
])
def test_real_stream_and_exports(manager, query, expected):
    with TestClient(create_app(manager)) as client:
        start = client.post("/api/runs", json={"query": query, "mode": "demo"})
        assert start.status_code == 202
        run_id = start.json()["id"]
        source = client.get(f"/api/runs/{run_id}/events")
        events = [json.loads(line[6:]) for line in source.text.splitlines() if line.startswith("data: ")]
        assert events[-1]["status"] == "completed", events[-1]
        agents = [event for event in events if event["kind"] == "node_finished" and event["node"] in AGENTS]
        assert [event["node"] for event in agents] == expected
        assert all(event["duration_ms"] >= 0 and event["trace"]["events"][0]["tool"] for event in agents)
        skipped = [event["node"] for event in events if event["kind"] == "node_skipped"]
        assert set(skipped) == set(AGENTS) - set(expected)
        report = client.get(f"/api/runs/{run_id}").json()
        assert report["status"] == "completed" and "features_ref" not in report
        assert report["events"][0]["kind"] == "started"
        assert report["events"][-1]["kind"] == "finished"
        assert client.get(f"/api/runs/{run_id}/files/laporan.pdf").content.startswith(b"%PDF")
        assert client.get(f"/api/runs/{run_id}/files/graph.png").content.startswith(b"\x89PNG")
        assert client.get(f"/api/runs/{run_id}/files/.env").status_code == 404
        if query.startswith("Analisis"):
            assert len(client.get("/api/bootstrap").json()["national"]["output"]["rows"]) == 38
            assert client.get(f"/api/runs/{run_id}/files/clusters.csv").status_code == 200


def test_blocks_duplicate_run_and_cross_site(manager, monkeypatch):
    ready = Event()
    release = Event()

    def hold(run):
        ready.set()
        release.wait(5)
        run.publish("finished", status="tool_error")

    monkeypatch.setattr(manager, "execute", hold)
    payload = {"query": "Analisis seluruh provinsi", "mode": "demo"}
    with TestClient(create_app(manager)) as client:
        try:
            assert client.post("/api/runs", json=payload).status_code == 202
            assert ready.wait(2)
            assert client.post("/api/runs", json=payload).status_code == 409
            assert client.post("/api/runs", json=payload, headers={"Sec-Fetch-Site": "cross-site"}).status_code == 403
        finally:
            release.set()


def test_assistant_requires_groq_key(manager, monkeypatch):
    monkeypatch.delenv("GROQ_API_KEY", raising=False)
    with TestClient(create_app(manager)) as client:
        message = {"messages": [{"role": "user", "content": "Cara pakai?"}]}
        response = client.post("/api/assistant", json=message)
        assert response.status_code == 503
        assert "GROQ_API_KEY" in response.json()["detail"]
        assert client.post("/api/assistant", json={"messages": [
            {"role": "assistant", "content": "hai"}]}).status_code == 422
        assert client.post("/api/assistant", json=message,
                           headers={"sec-fetch-site": "cross-site"}).status_code == 403


def test_assistant_answers_with_website_guide(manager, monkeypatch):
    seen = {}

    def respond(request):
        seen.update(json.loads(request.content))
        return httpx.Response(200, json={
            "id": "x", "object": "chat.completion", "created": 0, "model": seen["model"],
            "choices": [{"index": 0, "finish_reason": "stop",
                         "message": {"role": "assistant", "content": "<think>…</think>Buka **Dashboard**."}}]})

    monkeypatch.setenv("GROQ_API_KEY", "test-only")
    monkeypatch.setenv("GROQ_MODEL", "openai/gpt-oss-20b")
    monkeypatch.setattr("app.assistant.Groq", lambda **kwargs: Groq(
        **kwargs, http_client=httpx.Client(transport=httpx.MockTransport(respond))))
    with TestClient(create_app(manager)) as client:
        body = client.post("/api/assistant", json={"page": "Dashboard", "messages": [
            {"role": "user", "content": "Mulai dari mana?"}]}).json()
    assert body == {"reply": "Buka **Dashboard**.", "model": "openai/gpt-oss-20b"}
    assert "Multi-Agent System" in seen["messages"][0]["content"]
    assert "halaman: Dashboard" in seen["messages"][0]["content"]
