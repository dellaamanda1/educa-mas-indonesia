import pandas as pd
import pytest

from app.data import DATASET, FEATURES, DataError, calculate_indicators, load_dataset


def test_indicators_and_snapshot():
    domestic, audit = load_dataset(DATASET)
    indicators = calculate_indicators(domestic)
    row = indicators.set_index("province").loc["Jawa Timur"]
    assert list(row[list(FEATURES)]) == pytest.approx([18.785435, 27.540626, 1.608374])
    assert audit["domestic_rows"] == 38
    assert audit["removed_foreign_rows"] == 1
    assert len(audit["sha256"]) == 64
    assert list(indicators.columns) == ["province", *FEATURES]


@pytest.mark.parametrize(("column", "value"), [
    ("Siswa", -1), ("Siswa", None), ("Rombongan Belajar", 0), ("Provinsi", "Prov. Jawa Timur"),
])
def test_invalid_snapshot(tmp_path, column, value):
    frame = pd.read_csv(DATASET)
    frame.loc[0, column] = value
    path = tmp_path / "invalid.csv"
    frame.to_csv(path, index=False)
    with pytest.raises(DataError):
        domestic, _ = load_dataset(path)
        calculate_indicators(domestic)
