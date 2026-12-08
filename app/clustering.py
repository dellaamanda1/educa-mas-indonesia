"""Klasterisasi dan cache hasil yang terikat pada data dan parameter."""

from hashlib import sha256
from io import BytesIO
import json

import joblib
import numpy as np
import sklearn
from sklearn.cluster import KMeans
from sklearn.decomposition import PCA
from sklearn.metrics import adjusted_rand_score, silhouette_score
from sklearn.preprocessing import StandardScaler
from threadpoolctl import threadpool_limits

from app.data import FEATURES, atomic_write

BASELINE = 3
CANDIDATES = (3, 4, 5, 2)
SEEDS = (0, 1, 7, 21, 99)
PARAMETERS = {
    "implementation": 1, "scikit_learn": sklearn.__version__, "features": FEATURES,
    "n_init": 20, "random_state": 42, "seeds": SEEDS, "scaler": "StandardScaler",
    "min_silhouette": 0.30, "min_cluster_size": 2, "min_median_ari": 0.75,
}


def evaluate_clusters(scaled, labels, k):
    sizes = np.bincount(labels, minlength=k)
    silhouette = float(silhouette_score(scaled, labels)) if len(set(labels)) > 1 else None
    return {"k": k, "silhouette": silhouette, "sizes": sizes.tolist()}


def fit_kmeans(indicators, k):
    values = indicators[list(FEATURES)].to_numpy()
    scaler = StandardScaler()
    scaled = scaler.fit_transform(values)
    with threadpool_limits(limits=1):
        model = KMeans(k, n_init=PARAMETERS["n_init"], random_state=42).fit(scaled)
        labels = model.labels_
        metrics = evaluate_clusters(scaled, labels, k)
        if k == BASELINE:
            scores = {
                str(seed): float(adjusted_rand_score(labels, KMeans(
                    k, n_init=PARAMETERS["n_init"], random_state=seed
                ).fit_predict(scaled))) for seed in SEEDS
            }
            metrics.update(ari_by_seed=scores, ari_median=float(np.median(list(scores.values()))),
                           ari_min=min(scores.values()))
        projection = PCA(n_components=2)
        coordinates = projection.fit_transform(scaled)
        # PCA menghasilkan NaN untuk rasio varians bila seluruh indikator konstan.
        variance = np.nan_to_num(projection.explained_variance_ratio_).tolist()
    quality = (
        metrics["silhouette"] is not None
        and metrics["silhouette"] >= PARAMETERS["min_silhouette"]
        and min(metrics["sizes"]) >= PARAMETERS["min_cluster_size"]
        and metrics.get("ari_median", 1) >= PARAMETERS["min_median_ari"]
    )
    result = {
        "metrics": metrics, "quality": bool(quality), "labels": labels.tolist(),
        "centroids_standardized": model.cluster_centers_.tolist(),
        "centroids_original": scaler.inverse_transform(model.cluster_centers_).tolist(),
        "pca": {"coordinates": coordinates.tolist(), "explained_variance": variance},
    }
    return result, {"scaler": scaler, "model": model}


def cache_directory(root, version):
    signature = json.dumps({"sha256": version, **PARAMETERS}, sort_keys=True).encode()
    return root / sha256(signature).hexdigest()


def cluster_artifact(indicators, version, root, k):
    folder = cache_directory(root, version)
    result_file = folder / f"k{k}.json"
    model_file = folder / f"k{k}.joblib"
    if result_file.is_file() and model_file.is_file():
        try:
            cached = json.loads(result_file.read_text(encoding="utf-8"))
            if (cached["metrics"]["k"] == k
                and type(cached["quality"]) is bool
                and len(cached["labels"]) == len(cached["pca"]["coordinates"]) == len(indicators)
                and len(cached["centroids_original"]) == len(cached["centroids_standardized"]) == k):
                return cached, True
        except (KeyError, TypeError, ValueError, OSError):
            pass

    result, bundle = fit_kmeans(indicators, k)
    serialized = BytesIO()
    joblib.dump(bundle, serialized)
    atomic_write(model_file, serialized.getvalue())
    atomic_write(folder / "manifest.json", json.dumps(
        {"data_sha256": version, "parameters": PARAMETERS}, indent=2
    ).encode())
    atomic_write(result_file, json.dumps(result, allow_nan=False).encode())
    return result, False
