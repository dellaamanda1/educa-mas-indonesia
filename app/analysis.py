"""Pelabelan relatif dan bukti terstruktur."""

import pandas as pd

from app.data import FEATURES

LABELS = ("Layak (relatif)", "Cukup (relatif)", "Prioritas (relatif)")


def label_clusters(records, result):
    standardized = result["centroids_standardized"]
    original = result["centroids_original"]
    scores = [sum(row) / len(FEATURES) for row in standardized]
    ranking = sorted(range(len(scores)), key=scores.__getitem__)
    label_map = {str(cluster): label for cluster, label in zip(ranking, LABELS)}
    rows = [
        {**record, "cluster": cluster, "label": label_map[str(cluster)], "pc1": coordinates[0],
         "pc2": coordinates[1]}
        for record, cluster, coordinates in zip(
            records, result["labels"], result["pca"]["coordinates"], strict=True
        )
    ]
    national = pd.DataFrame(records)[list(FEATURES)].mean().to_dict()
    summaries = []
    for cluster in ranking:
        center = dict(zip(FEATURES, original[cluster]))
        z_scores = dict(zip(FEATURES, standardized[cluster]))
        summaries.append({
            "cluster": cluster, "label": label_map[str(cluster)], "index": scores[cluster],
            "size": sum(row["cluster"] == cluster for row in rows), "centroid": center,
            "standardized": z_scores,
            "trade_off": any(z > 0 for z in z_scores.values()) and any(z < 0 for z in z_scores.values()),
        })
    notes = []
    if any(scores[right] - scores[left] < 0.05 for left, right in zip(ranking, ranking[1:])):
        notes.append("Indeks beberapa centroid berdekatan. Tafsirkan urutan kebutuhan dengan hati-hati.")
    return {"label_map": label_map, "rows": rows, "national_mean": national,
            "clusters": summaries, "notes": notes}


def build_evidence(analysis, province):
    if province:
        row = next(row for row in analysis["rows"] if row["province"] == province)
        group = next(item for item in analysis["clusters"] if item["cluster"] == row["cluster"])
        subjects = [(province, row, group["centroid"])]
    else:
        subjects = [(item["label"], item["centroid"], item["centroid"])
                    for item in analysis["clusters"]]
    evidence = {}
    for index, (subject, values, center) in enumerate(subjects, start=1):
        for feature in FEATURES:
            key = f"E{index}-{feature}"
            national = analysis["national_mean"][feature]
            evidence[key] = {"subject": subject, "indicator": feature, "value": values[feature],
                             "national_mean": national, "cluster_mean": center[feature],
                             "above_national": values[feature] > national}
    return evidence
