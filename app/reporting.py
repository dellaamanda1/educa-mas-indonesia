"""Laporan Markdown, tabel dan grafik dari hasil eksekusi."""

import json
from pathlib import Path

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
from matplotlib.patches import FancyArrowPatch, FancyBboxPatch
import pandas as pd

from app.data import FEATURES, FEATURE_NAMES, ROOT
from app.graph import graph
from app.llm import redact
from app.state import ANALYSIS_STOPPED

OUTPUTS = ROOT / "outputs"


def write_json(path, value):
    content = json.dumps(value, ensure_ascii=False, indent=2, allow_nan=False)
    path.write_text(redact(content) + "\n", encoding="utf-8")


def export_graph(folder):
    folder.mkdir(parents=True, exist_ok=True)
    compiled = graph.get_graph()
    (folder / "graph.mmd").write_text(compiled.draw_mermaid(), encoding="utf-8")
    positions = {
        "__start__": (0, 8), "supervisor": (0, 7), "pengolahan_data": (0, 6),
        "klasterisasi": (0, 4.9), "analisis": (0, 3.8), "rekomendasi": (0, 2.7),
        "validasi": (0, 1.6), "laporan": (0, 0.5), "__end__": (0, -0.7),
        "statistik": (-3, 2.8), ANALYSIS_STOPPED: (3, 2.8),
    }
    names = {
        "__start__": "Mulai", "supervisor": "Supervisor", "pengolahan_data": "Pengolahan data",
        "klasterisasi": "Klasterisasi", "analisis": "Analisis", "rekomendasi": "Rekomendasi",
        "validasi": "Validasi bukti", "laporan": "Laporan", "__end__": "Selesai",
        "statistik": "Statistik", ANALYSIS_STOPPED: ANALYSIS_STOPPED,
    }
    fig, ax = plt.subplots(figsize=(8, 9), layout="constrained")
    ax.set_title("Orkestrasi EDUCA-MAS Indonesia", loc="left", fontsize=16, pad=12)
    boxes = {}
    for node in compiled.nodes:
        x, y = positions[node]
        color = "#173b52" if node in ("__start__", "__end__") else "#23646d"
        box = FancyBboxPatch((x - 0.9, y - 0.28), 1.8, 0.56,
                             boxstyle="round,pad=0.05,rounding_size=0.13",
                             facecolor=color, edgecolor="none", zorder=3)
        ax.add_patch(box)
        boxes[node] = box
        ax.text(x, y, names[node], ha="center", va="center", color="white", fontsize=10, zorder=4)
    for edge in compiled.edges:
        start, end = positions[edge.source], positions[edge.target]
        curve = -0.12 if edge.target == ANALYSIS_STOPPED else 0
        if "statistik" in (edge.source, edge.target):
            curve = 0.26
        elif edge.source == ANALYSIS_STOPPED:
            curve = -0.24
        patches = {"patchA": boxes[edge.source], "patchB": boxes[edge.target]}
        if edge.source == edge.target:
            x, y = start
            start, end = (x - 0.94, y + 0.16), (x - 0.94, y - 0.16)
            curve, patches = 2.5, {}
            ax.text(x - 1.45, y, "Kandidat berikutnya", ha="right", va="center", fontsize=8)
        if edge.source == "validasi" and edge.target == "rekomendasi":
            curve = -1.05
            ax.text(-1.10, 2.15, "Satu revisi", ha="right", va="center", fontsize=8)
        ax.add_patch(FancyArrowPatch(
            start, end, **patches, arrowstyle="-|>", mutation_scale=14,
            connectionstyle=f"arc3,rad={curve}", linewidth=1.15,
            linestyle="--" if edge.conditional else "-", color="#657988",
        ))
    ax.set(xlim=(-4.3, 4.3), ylim=(-1.35, 8.7))
    ax.set_axis_off()
    fig.savefig(folder / "graph.png", dpi=150, facecolor="white")
    plt.close(fig)


def plot_clusters(rows, variance, path):
    fig, ax = plt.subplots(figsize=(9, 6), layout="constrained")
    frame = pd.DataFrame(rows)
    for label, group in frame.groupby("label", sort=False):
        ax.scatter(group["pc1"], group["pc2"], label=label, s=52, alpha=0.8)
        if label.startswith("Prioritas"):
            for row in group.itertuples():
                ax.annotate(row.province, (row.pc1, row.pc2), xytext=(5, 4),
                            textcoords="offset points", fontsize=8)
    ax.set(title="Profil klaster provinsi — proyeksi PCA",
           xlabel=f"PC1 ({variance[0]:.1%} varians)", ylabel=f"PC2 ({variance[1]:.1%} varians)")
    ax.margins(x=0.18)
    ax.legend(loc="best", frameon=False)
    ax.grid(alpha=0.18)
    fig.savefig(path, dpi=150)
    plt.close(fig)


def markdown(state):
    output = state["output"]
    mode = "demo/offline" if state["mode"] == "demo" else "Groq"
    lines = ["# EDUCA-MAS Indonesia", "", f"Mode **{mode}** · Status **{state['status']}**"]
    if "audit" in state:
        audit = state["audit"]
        lines += ["", f"Snapshot SD {audit['year']} · {audit['domestic_rows']} provinsi · [Sumber CSV]({audit['source']})"]
    if output["type"] == "review":
        return "\n".join([*lines, "", "## Penyebab analisis terhenti", "",
                          *[f"- {error}" for error in output["errors"]], ""])
    if output["type"] == "statistics":
        lines += ["", f"## {output['province']}", ""]
        requested = output["requested_indicator"]
        ordered = sorted(FEATURES, key=lambda indicator: indicator != requested)
        lines.extend(f"- {FEATURE_NAMES[key]} **{output['indicators'][key]:.2f}**" for key in ordered)
        return "\n".join([*lines, ""])

    metrics = state["metrics"]
    lines += ["", output["province"] or "Analisis nasional", "",
              f"K-Means k={metrics['k']} · Silhouette **{metrics['silhouette']:.4f}** · "
              f"ARI median **{metrics['ari_median']:.4f}** · ARI minimum **{metrics['ari_min']:.4f}**",
              "", "## Indikator", ""]
    if output["type"] == "profile":
        row = output["rows"][0]
        centroid = output["clusters"][0]["centroid"]
        lines += [f"Klaster **{row['label']}**", "",
                  "| Indikator | Provinsi | Rerata nasional | Centroid klaster |",
                  "|---|---:|---:|---:|"]
        for key in FEATURES:
            lines.append(f"| {FEATURE_NAMES[key]} | {row[key]:.2f} | "
                         f"{output['national_mean'][key]:.2f} | {centroid[key]:.2f} |")
    else:
        lines += ["| Klaster | Provinsi | Siswa/rombel | Kelas rusak (%) | Pendidik <S1 (%) |",
                  "|---|---:|---:|---:|---:|"]
        for group in output["clusters"]:
            values = " | ".join(f"{group['centroid'][key]:.2f}" for key in FEATURES)
            lines.append(f"| {group['label']} | {group['size']} | {values} |")
        for group in output["clusters"]:
            members = ", ".join(row["province"] for row in output["rows"] if row["cluster"] == group["cluster"])
            lines += ["", f"**{group['label']}** · {members}"]
    for group in output["clusters"]:
        if group["trade_off"]:
            higher = ", ".join(FEATURE_NAMES[key] for key, z in group["standardized"].items() if z > 0)
            lower = ", ".join(FEATURE_NAMES[key] for key, z in group["standardized"].items() if z < 0)
            lines += ["", f"{group['label']} berada di atas rerata provinsi pada {higher} "
                      f"dan di bawah rerata pada {lower}."]
    lines += ["", *output["notes"], "", "## Usulan tindak lanjut", ""]
    for item in output["recommendations"]:
        lines.append(f"- **{item['action']}** ({item['priority']}, `{item['evidence_id']}`). {item['narrative']}")
    lines += ["", "Label menunjukkan kebutuhan relatif berdasarkan tiga indikator dengan bobot setara. "
              "Ambang evaluasi dan usulan tindak lanjut berlaku untuk prototipe akademik.", ""]
    return "\n".join(lines)


def export_run(state, root=OUTPUTS):
    folder = Path(root) / state["request_id"]
    folder.mkdir(parents=True, exist_ok=False)
    write_json(folder / "run_report.json", {
        key: state[key] for key in ("request_id", "query", "mode", "model", "status", "audit",
                                    "data_version", "features_ref", "output") if key in state
    })
    write_json(folder / "trace.json", state["trace"])
    (folder / "summary.md").write_text(markdown(state), encoding="utf-8")
    if "audit" in state:
        write_json(folder / "data_audit.json", state["audit"])
    if "metrics" in state:
        write_json(folder / "evaluation.json", {
            "baseline": state["metrics"], "candidates": sorted(state["cluster_attempts"], key=lambda item: item["k"]),
        })
    if "analysis" in state:
        analysis = state["analysis"]
        rows = analysis["rows"]
        pd.DataFrame(rows).to_csv(folder / "clusters.csv", index=False, encoding="utf-8-sig")
        centroids = []
        for group in analysis["clusters"]:
            centroids.append({
                "cluster": group["cluster"], "label": group["label"], "size": group["size"],
                "index": group["index"], **group["centroid"],
                **{f"z_{key}": value for key, value in group["standardized"].items()},
            })
        pd.DataFrame(centroids).to_csv(folder / "centroids.csv", index=False, encoding="utf-8-sig")
        plot_clusters(rows, state["cluster_result"]["pca"]["explained_variance"], folder / "cluster_plot.png")
    export_graph(folder)
    return folder
