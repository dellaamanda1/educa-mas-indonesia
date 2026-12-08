from app.clustering import cache_directory, cluster_artifact
from app.data import DATASET, calculate_indicators, load_dataset


def test_cache_rebuilds_invalid_result(tmp_path):
    rows, audit = load_dataset(DATASET)
    indicators = calculate_indicators(rows)
    version = audit["sha256"]
    result, cached = cluster_artifact(indicators, version, tmp_path, 3)
    assert cached is False
    assert cache_directory(tmp_path, version) != cache_directory(tmp_path, "changed")

    result_path = cache_directory(tmp_path, version) / "k3.json"
    result_path.write_text("{}", encoding="utf-8")
    rebuilt, cached = cluster_artifact(indicators, version, tmp_path, 3)
    assert cached is False
    assert rebuilt["metrics"] == result["metrics"]
    _, cached = cluster_artifact(indicators, version, tmp_path, 3)
    assert cached is True
