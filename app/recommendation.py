"""Usulan terikat pada katalog dan indikator yang terukur."""

from app.data import FEATURES, FEATURE_NAMES

CATALOG = dict(zip(FEATURES, (
    "Evaluasi distribusi siswa dan rombongan belajar",
    "Telaah kebutuhan rehabilitasi ruang kelas",
    "Telaah program peningkatan kualifikasi kepala sekolah dan guru",
)))


def matching_actions(evidence):
    return [
        {"evidence_id": key, "action": CATALOG[item["indicator"]],
         "priority": "telaah" if item["above_national"] else "pemantauan"}
        for key, item in evidence.items()
    ]


def preferred_evidence(evidence):
    selection = []
    for subject in dict.fromkeys(item["subject"] for item in evidence.values()):
        items = {key: item for key, item in evidence.items() if item["subject"] == subject}
        flagged = [key for key, item in items.items() if item["above_national"]]
        if flagged:
            selection.extend(flagged)
        else:
            selection.append(max(items, key=lambda key: (
                items[key]["value"] / items[key]["national_mean"] if items[key]["national_mean"] else 0
            )))
    return selection


def validate_recommendations(selected, evidence):
    allowed = {item["evidence_id"]: item for item in matching_actions(evidence)}
    if not selected or len(selected) != len(set(selected)) or any(key not in allowed for key in selected):
        return None
    subjects = {evidence[key]["subject"] for key in selected}
    if subjects != {item["subject"] for item in evidence.values()}:
        return None
    required = [key for key, item in evidence.items() if item["above_national"]]
    if any(key not in selected for key in required):
        return None
    results = []
    for key in selected:
        item = evidence[key]
        relation = "di atas rerata" if item["above_national"] else "setara atau di bawah rerata"
        narrative = (
            f"{FEATURE_NAMES[item['indicator']]} pada {item['subject']} sebesar "
            f"{item['value']:.2f}, {relation} provinsi ({item['national_mean']:.2f})."
        )
        results.append({**allowed[key], "subject": item["subject"], "narrative": narrative})
    return results
