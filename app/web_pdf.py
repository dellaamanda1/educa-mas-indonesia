"""Laporan PDF untuk satu hasil eksekusi yang dipilih."""

from html import escape
from io import BytesIO

from reportlab.lib import colors
from reportlab.lib.styles import getSampleStyleSheet
from reportlab.lib.units import cm
from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

from app.data import FEATURES, FEATURE_NAMES


def render_pdf(run):
    buffer = BytesIO()
    styles = getSampleStyleSheet()
    styles["Title"].textColor = colors.HexColor("#0F172A")
    styles["Heading2"].textColor = colors.HexColor("#2563EB")
    output = run["output"]
    label = output.get("province") or run["query"]
    blocks = []

    def paragraph(value, style="BodyText"):
        blocks.append(Paragraph(escape(str(value)), styles[style]))

    def table(rows):
        grid = Table(rows, colWidths=[5.5 * cm, 2.6 * cm, 2.3 * cm, 2.3 * cm, 2.3 * cm],
                     repeatRows=1, hAlign="LEFT")
        grid.setStyle(TableStyle([
            ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#0F172A")),
            ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
            ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, colors.HexColor("#F1F5F9")]),
            ("BOTTOMPADDING", (0, 0), (-1, -1), 7),
            ("TOPPADDING", (0, 0), (-1, -1), 7),
            ("FONTSIZE", (0, 0), (-1, -1), 8),
        ]))
        blocks.append(grid)

    paragraph("EDUCA-MAS Indonesia", "Title")
    paragraph(label, "Heading2")
    paragraph(f"Eksekusi {run['request_id']}  |  Mode {run['mode']}  |  Status {run['status']}")
    paragraph(f"Waktu UTC {run['date']}")
    if run.get("audit"):
        paragraph(f"Dataset SD {run['audit']['year']} · {run['audit']['domestic_rows']} provinsi domestik")
        paragraph(run["audit"]["source"])
    if run.get("evaluation"):
        baseline = run["evaluation"]["baseline"]
        score = baseline["silhouette"]
        paragraph(f"K-Means k={baseline['k']} | Silhouette {score:.4f}" if score is not None else
                  f"K-Means k={baseline['k']} | Silhouette tidak tersedia")
    if output.get("rows"):
        blocks.append(Spacer(1, 12))
        table([["Provinsi", "Klaster relatif", "Siswa/rombel", "Kelas rusak (%)", "Pendidik <S1 (%)"], *[
            [record["province"], record["label"].split(" (")[0],
             *(f"{record[key]:.2f}" for key in FEATURES)] for record in output["rows"]
        ]])
    for key, value in output.get("indicators", {}).items():
        paragraph(f"{FEATURE_NAMES[key]}: {value:.2f}")
    if output.get("recommendations"):
        paragraph("Usulan tindak lanjut", "Heading2")
        for recommendation in output["recommendations"]:
            paragraph(recommendation["action"], "Heading3")
            paragraph(f"{recommendation['narrative']} Bukti {recommendation['evidence_id']}.")
    for error in output.get("errors", []):
        paragraph(error)
    paragraph("Kategori mengikuti pengelompokan relatif pada snapshot penelitian 2023/2024.")
    SimpleDocTemplate(buffer, title=f"EDUCA-MAS | {label}").build(blocks)
    return buffer.getvalue()
