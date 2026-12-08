"""Tool deterministik bagi tiap peran agent."""

from pathlib import Path
import re

from app.data import ARTIFACTS, DATASET, FEATURES, atomic_write, calculate_indicators
from app.data import load_dataset, normalized, provinces_in

STATISTICS = {
    FEATURES[0]: r"rombel|rombongan belajar",
    FEATURES[1]: r"ruang kelas(?: yang)? rusak|kelas rusak|kerusakan(?: ruang)? kelas|sarana",
    FEATURES[2]: r"di bawah s1|bawah s1|kualifikasi|tenaga pendidik|guru",
}


def select_route(query):
    text = normalized(query)
    provinces = provinces_in(text)
    invalid = {"intent": "invalid", "province": None, "indicator": None}
    if len(provinces) > 1:
        return {**invalid, "reason": "Sebutkan satu provinsi atau minta analisis nasional."}
    years = set(re.findall(r"\b(?:19|20)\d{2}\b", text))
    outside_sector = re.search(r"\b(?:smp|sma|smk|paud|universitas|terkini|terbaru|luar negeri)\b", text)
    if outside_sector or years - {"2023", "2024"}:
        return {**invalid, "reason": "Cakupan hanya pendidikan SD domestik pada snapshot 2023/2024."}
    profile = bool(re.search(r"\b(?:profil|rekomendasi|klaster|cluster|analisis|kelayakan|jelaskan)\b", text))
    national = bool(re.search(r"\b(?:nasional|semua provinsi|seluruh provinsi|indonesia)\b", text))
    indicator = next((key for key, pattern in STATISTICS.items() if re.search(
        rf"\b(?:{pattern})\b", text
    )), None)
    statistics = indicator or re.search(r"\b(?:statistik|indikator|data pendidikan|data sd)\b", text)
    if provinces and (profile or statistics or text == normalized(provinces[0])):
        return {"intent": "profile" if profile else "statistics", "province": provinces[0],
                "indicator": indicator}
    group_query = re.search(r"\b(?:prioritas|kelompok|klaster|cluster)\b", text)
    if (national and (profile or statistics or group_query)) or (
        group_query and re.search(r"\b(?:provinsi mana|antarprovinsi|kelompok prioritas)\b", text)
    ):
        return {"intent": "national", "province": None, "indicator": None}
    return {**invalid, "reason": "Gunakan nama provinsi yang valid dan minta statistik SD, profil, atau analisis nasional."}


def prepare_data(state):
    domestic, audit = load_dataset(state.get("dataset", DATASET))
    indicators = calculate_indicators(domestic)
    location = Path(state.get("artifact_dir", ARTIFACTS)) / "data" / audit["sha256"] / "indicators.csv"
    atomic_write(location, indicators.to_csv(index=False).encode("utf-8"))
    return {"audit": audit, "data_version": audit["sha256"], "features_ref": str(location),
            "records": indicators.to_dict(orient="records")}
