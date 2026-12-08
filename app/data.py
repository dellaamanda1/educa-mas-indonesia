"""Validasi dan pengolahan snapshot pendidikan dasar 2023/2024."""

from collections import Counter
from csv import Error as CsvError, reader
from hashlib import sha256
from io import StringIO
from pathlib import Path
import re
from uuid import uuid4

import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parents[1]
DATASET = ROOT / "kelayakan-pendidikan-indonesia.csv"
ARTIFACTS = ROOT / "artifacts"
SOURCE = "https://www.kaggle.com/datasets/puanbeningpastika/dataset-pendidikan-sd-indonesia-2023-2024"
YEAR = "2023/2024"
FEATURES = ("students_per_group", "damaged_classroom_pct", "educators_below_s1_pct")
FEATURE_NAMES = dict(zip(FEATURES, (
    "Siswa per rombel", "Ruang kelas rusak sedang/berat (%)",
    "Kepala sekolah dan guru di bawah S1 (%)",
)))
CLASSES = [f"Ruang kelas({condition})" for condition in
           ("baik", "rusak ringan", "rusak sedang", "rusak berat")]
BELOW = "Kepala Sekolah dan Guru(<S1)"
ABOVE = "Kepala Sekolah dan Guru(≥ S1)"
NUMERIC = [
    "Sekolah", "Siswa", "Mengulang", "Putus Sekolah", BELOW, ABOVE,
    "Tenaga Kependidikan(SM)", "Tenaga Kependidikan(>SM)", "Rombongan Belajar",
    *CLASSES,
]
PROVINCES = (
    "Aceh|Bali|Banten|Bengkulu|DI Yogyakarta|DKI Jakarta|Gorontalo|Jambi|Jawa Barat|"
    "Jawa Tengah|Jawa Timur|Kalimantan Barat|Kalimantan Selatan|Kalimantan Tengah|"
    "Kalimantan Timur|Kalimantan Utara|Kepulauan Bangka Belitung|Kepulauan Riau|"
    "Lampung|Maluku|Maluku Utara|Nusa Tenggara Barat|Nusa Tenggara Timur|Papua|"
    "Papua Barat|Papua Barat Daya|Papua Pegunungan|Papua Selatan|Papua Tengah|Riau|"
    "Sulawesi Barat|Sulawesi Selatan|Sulawesi Tengah|Sulawesi Tenggara|Sulawesi Utara|"
    "Sumatera Barat|Sumatera Selatan|Sumatera Utara"
).split("|")


class DataError(ValueError):
    """Snapshot tidak memenuhi kontrak data."""


def normalized(text):
    lowered = re.sub(r"(?<=\w)\.(?=\w)", "", text.casefold())
    return " ".join(re.findall(r"\w+", lowered))


ALIASES = {normalized(province): province for province in PROVINCES}
ALIASES.update({
    "jakarta": "DKI Jakarta", "yogyakarta": "DI Yogyakarta", "diy": "DI Yogyakarta",
    "jogja": "DI Yogyakarta", "d i yogyakarta": "DI Yogyakarta", "d k i jakarta": "DKI Jakarta",
    "jatim": "Jawa Timur", "jateng": "Jawa Tengah", "jabar": "Jawa Barat",
    "ntb": "Nusa Tenggara Barat", "ntt": "Nusa Tenggara Timur", "kepri": "Kepulauan Riau",
    "babel": "Kepulauan Bangka Belitung", "bangka belitung": "Kepulauan Bangka Belitung",
})


def provinces_in(text):
    candidates = []
    text = normalized(text)
    for alias, province in ALIASES.items():
        for match in re.finditer(rf"(?<!\w){re.escape(alias)}(?!\w)", text):
            candidates.append((match.start(), match.end(), province))
    return sorted({
        province for start, end, province in candidates
        if not any(left <= start and end <= right and (start, end) != (left, right)
                   for left, right, _ in candidates)
    })


def atomic_write(path, content):
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = path.with_name(f".{path.name}.{uuid4().hex}.tmp")
    try:
        temporary.write_bytes(content)
        temporary.replace(path)
    finally:
        temporary.unlink(missing_ok=True)


def load_dataset(path):
    try:
        content = Path(path).read_bytes()
        decoded = content.decode("utf-8-sig")
        header = next(reader(StringIO(decoded)), [])
        header = ["Kepala Sekolah dan Guru(≥ S1)" if name == "Kepala Sekolah dan Guru(>= S1)"
                  else name for name in header]
        if any(count > 1 for name, count in Counter(header).items() if name):
            raise DataError("CSV memuat nama kolom yang duplikat.")
        frame = pd.read_csv(StringIO(decoded))
    except DataError:
        raise
    except (OSError, ValueError, CsvError) as error:
        raise DataError("CSV tidak dapat dibaca. Periksa lokasi, format, dan encoding UTF-8.") from error
    empty = [col for col in frame if col.startswith("Unnamed:") and frame[col].isna().all()]
    frame = frame.drop(columns=empty)
    frame = frame.rename(columns={"Kepala Sekolah dan Guru(>= S1)": ABOVE})
    missing = sorted(set(["Provinsi", *NUMERIC]) - set(frame))
    if missing:
        raise DataError(f"Kolom wajib hilang {missing}.")

    source_names = frame["Provinsi"].fillna("").map(normalized)
    foreign = source_names.eq("luar negeri")
    names = source_names[~foreign].str.replace(r"^prov(?:insi)? ", "", regex=True).map(ALIASES)
    if len(names) != len(PROVINCES) or set(names.dropna()) != set(PROVINCES):
        raise DataError("CSV harus memuat persis 38 provinsi domestik yang berbeda.")

    domestic = frame.loc[~foreign, NUMERIC].apply(pd.to_numeric, errors="coerce")
    if not np.isfinite(domestic.to_numpy()).all() or (domestic < 0).any().any():
        raise DataError("Kolom numerik domestik berisi nilai kosong, tidak sah, atau negatif.")
    domestic.insert(0, "province", names)
    version = sha256(content).hexdigest()
    return domestic, {
        "source": SOURCE, "year": YEAR, "sha256": version, "file": Path(path).name,
        "input_rows": len(frame), "domestic_rows": len(domestic),
        "removed_foreign_rows": int(foreign.sum()), "removed_empty_columns": empty,
    }


def calculate_indicators(domestic):
    totals = domestic[CLASSES].sum(axis=1)
    educators = domestic[BELOW] + domestic[ABOVE]
    groups = domestic["Rombongan Belajar"]
    if any((denominator <= 0).any() for denominator in (totals, educators, groups)):
        raise DataError("Penyebut indikator harus positif untuk setiap provinsi.")
    indicators = pd.DataFrame({
        "province": domestic["province"],
        FEATURES[0]: domestic["Siswa"] / groups,
        FEATURES[1]: 100 * domestic[CLASSES[2:]].sum(axis=1) / totals,
        FEATURES[2]: 100 * domestic[BELOW] / educators,
    }).sort_values("province")
    values = indicators[list(FEATURES)]
    if not np.isfinite(values.to_numpy()).all() or not values[list(FEATURES[1:])].apply(
        lambda column: column.between(0, 100)
    ).all().all():
        raise DataError("Hasil indikator tidak sah atau persentase di luar 0–100.")
    return indicators
