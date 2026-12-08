import pytest

from app import nodes
from app.reporting import export_run
from main import invoke


@pytest.fixture
def run(tmp_path):
    def analyze(query):
        return invoke(query, "demo", artifact_dir=tmp_path / "artifacts")
    return analyze


def test_national_and_profile(run, tmp_path):
    national = run("Analisis seluruh provinsi")
    assert national["status"] == "completed", national.get("errors")
    assert len(national["output"]["rows"]) == 38
    assert [event["node"] for event in national["trace"]] == [
        "supervisor", "pengolahan_data", "klasterisasi", "analisis", "rekomendasi", "validasi",
    ]
    assert national["metrics"]["silhouette"] == pytest.approx(0.357545, abs=0.00001)
    assert sorted(national["metrics"]["sizes"]) == [3, 15, 20]
    assert national["metrics"]["ari_median"] == 1
    assert {item["k"] for item in national["cluster_attempts"]} == {2, 3, 4, 5}
    profile = run("Bagaimana profil Jatim?")
    assert profile["status"] == "completed", profile.get("errors")
    assert [row["province"] for row in profile["output"]["rows"]] == ["Jawa Timur"]
    assert len(profile["analysis"]["rows"]) == 38
    assert all(item["cached"] for item in profile["cluster_attempts"])
    folder = export_run(national, tmp_path / "runs")
    assert (folder / "graph.png").read_bytes().startswith(b"\x89PNG")
    assert (folder / "cluster_plot.png").read_bytes().startswith(b"\x89PNG")
    assert "klasterisasi" in (folder / "graph.mmd").read_text(encoding="utf-8")


def test_statistics_bypasses_clustering(run):
    result = run("Berapa siswa per rombel di Jawa Timur?")
    assert result["status"] == "completed", result.get("errors")
    assert result["output"]["type"] == "statistics"
    assert result["output"]["requested_indicator"] == "students_per_group"
    assert [event["node"] for event in result["trace"]] == ["supervisor", "pengolahan_data"]


@pytest.mark.parametrize("query", ["", "Profil Jawa Utara", "Profil Jawa Timur dan Bali",
                                   "Bagaimana cuaca di Bali?", "Statistik SMP Jawa Timur",
                                   "Berapa jumlah sekolah di Jawa Timur?",
                                   "Profil Luar Negeri"])
def test_invalid_queries(run, query):
    result = run(query)
    assert result["status"] == "invalid_input"
    assert "data_version" not in result


def test_failed_baseline_loops_through_candidates_once(run, monkeypatch):
    def candidate(state, k):
        quality = k == 4
        return {"quality": quality, "metrics": {"k": k}}, {"k": k, "quality": quality}
    monkeypatch.setattr(nodes, "evaluate_candidate", candidate)
    result = run("Analisis seluruh provinsi")
    assert result["status"] == "review_required"
    assert [attempt["k"] for attempt in result["cluster_attempts"]] == [3, 4, 5, 2]
    assert "analysis" not in result


def test_recommendation_retries_once(run, monkeypatch):
    original = nodes.run_role
    attempts = []

    def invalid_selection(role, *args):
        data, decision = original(role, *args)
        if role == "rekomendasi":
            attempts.append(role)
            return data, {"evidence_ids": ["rumor"]}
        return data, decision

    monkeypatch.setattr(nodes, "run_role", invalid_selection)
    result = run("Profil Jawa Timur")
    assert result["status"] == "review_required"
    assert len(attempts) == 2


def test_bad_dataset_routes_to_review(tmp_path):
    result = invoke("Analisis seluruh provinsi", "demo", dataset=tmp_path / "missing.csv")
    assert result["status"] == "review_required"
    assert [step["node"] for step in result["trace"]] == ["supervisor", "pengolahan_data", "Analisis Terhenti"]
