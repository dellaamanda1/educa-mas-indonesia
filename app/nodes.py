"""Node agent, validasi silang, dan keluaran graph."""

from pathlib import Path

import pandas as pd

from app.agents import AgentError, run_role
from app.analysis import build_evidence, label_clusters
from app.clustering import BASELINE, CANDIDATES, cluster_artifact
from app.data import ARTIFACTS, FEATURES, DataError
from app.llm import redact
from app.recommendation import matching_actions, preferred_evidence, validate_recommendations
from app.state import ANALYSIS_STOPPED
from app.tools import prepare_data, select_route


def supervise(state, call):
    query = redact(state.get("query", ""))
    route, decision = call(lambda: select_route(query), lambda result: result, query)
    assert_decision(decision, {key: route[key] for key in ("intent", "province")})
    if route["intent"] == "invalid":
        return {**route, "status": "invalid_input", "errors": [route["reason"]]}
    return {**route, "scope": "province" if route["province"] else "national"}


def process_data(state, call):
    result, decision = call(lambda: prepare_data(state), lambda data: {
        "domestic_rows": data["audit"]["domestic_rows"], "data_version": data["data_version"]
    })
    assert_decision(decision, {"domestic_rows": result["audit"]["domestic_rows"]})
    return result


def evaluate_candidate(state, k):
    frame = pd.DataFrame(state["records"])
    root = Path(state.get("artifact_dir", ARTIFACTS))
    result, cached = cluster_artifact(frame, state["data_version"], root, k)
    return result, {**result["metrics"], "quality": result["quality"], "cached": cached}


def cluster(state, call):
    previous = state.get("cluster_attempts", [])
    k = CANDIDATES[len(previous)]
    (result, attempt), decision = call(
        lambda: evaluate_candidate(state, k), lambda output: output[1],
        f"Evaluasi kandidat K-Means dengan k={k}.",
    )
    assert_decision(decision, {"k": k, "quality": result["quality"]})
    updates = {"cluster_attempts": [*previous, attempt]}
    if k == BASELINE:
        updates.update(cluster_result=result, metrics=result["metrics"])
        if result["quality"]:
            # Sensitivitas dihitung satu kali per kandidat dan menggunakan cache yang sama.
            updates["cluster_attempts"].extend(
                evaluate_candidate(state, other)[1] for other in CANDIDATES[1:]
            )
    elif k == CANDIDATES[-1]:
        updates.update(status="review_required",
                       errors=["Baseline k=3 gagal memenuhi ambang kualitas prototipe."])
    return updates


def analyze(state, call):
    analysis, decision = call(
        lambda: label_clusters(state["records"], state["cluster_result"]),
        lambda output: {"labels": [group["label"] for group in output["clusters"]]},
    )
    assert_decision(decision, {"labels": [group["label"] for group in analysis["clusters"]]})
    return {"analysis": analysis, "label_map": analysis["label_map"],
            "evidence": build_evidence(analysis, state.get("province"))}


def recommend(state, call):
    evidence = state["evidence"]
    _, decision = call(
        lambda: matching_actions(evidence),
        lambda actions: {
            "evidence_ids": preferred_evidence(evidence),
            "candidates": [{**item, **evidence[item["evidence_id"]]} for item in actions],
        },
        "Pilih usulan berdasarkan bukti." if state.get("revision_count", 0) == 0 else (
            "Seleksi sebelumnya gagal. Salin semua evidence_ids dari tool dalam urutan yang sama."
        ),
    )
    return {"selection": decision["evidence_ids"]}


def assert_decision(actual, expected):
    if any(actual.get(key) != value for key, value in expected.items()):
        raise AgentError("Keputusan agent tidak cocok dengan hasil tool yang terverifikasi.")


def agent_node(role, operation):
    def execute(state):
        mode = state.get("mode", "demo")
        events = []

        def call(compute, summarize, prompt="Jalankan tugas peran ini."):
            model = {"model_id": state["model"]} if mode == "groq" and state.get("model") else {}
            return run_role(role, mode, compute, summarize, events, prompt, **model)

        try:
            update = operation(state, call)
        except DataError as error:
            update = {"status": "review_required", "errors": [str(error)]}
        except AgentError as error:
            update = {"status": "tool_error", "errors": [str(error)]}
        except Exception as error:
            code = getattr(error, "status_code", None)
            reason = f" HTTP {code}." if isinstance(code, int) else "."
            update = {"status": "tool_error", "errors": [f"{role}: {type(error).__name__}{reason}"]}
        return {**update, "trace": [{
            "node": role, "mode": mode, "status": update.get("status", "ok"), "events": events,
            "data_version": update.get("data_version", state.get("data_version")),
        }]}

    return execute


def validate(state):
    revision = state.get("revision_count", 0)
    recommendation = validate_recommendations(state["selection"], state["evidence"])
    if recommendation is not None:
        return {"recommendation": recommendation, "trace": [{"node": "validasi", "status": "ok"}]}
    trace = [{"node": "validasi", "status": "rejected", "attempt": revision + 1}]
    if revision == 0:
        return {"revision_count": 1, "trace": trace}
    return {"status": "review_required", "trace": trace,
            "errors": ["Pilihan rekomendasi tidak memenuhi aturan bukti setelah satu revisi."]}


def statistics(state):
    row = next(row for row in state["records"] if row["province"] == state["province"])
    requested = state.get("indicator")
    return {"status": "completed", "output": {
        "type": "statistics", "province": state["province"],
        "indicators": {key: row[key] for key in FEATURES}, "requested_indicator": requested,
    }}


def report(state):
    province = state.get("province")
    analysis = state["analysis"]
    rows = [row for row in analysis["rows"] if not province or row["province"] == province]
    clusters = [item for item in analysis["clusters"]
                if not province or item["cluster"] == rows[0]["cluster"]]
    return {"status": "completed", "output": {
        "type": "profile" if province else "national", "province": province, "rows": rows,
        "clusters": clusters, "national_mean": analysis["national_mean"], "notes": analysis["notes"],
        "evidence": state["evidence"], "recommendations": state["recommendation"],
    }}


def review(state):
    return {"output": {"type": "review", "errors": state.get("errors", [])},
            "trace": [{"node": ANALYSIS_STOPPED, "status": state["status"]}]}
