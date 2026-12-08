"""Riwayat lokal dan event LangGraph untuk dashboard."""

import json
from dataclasses import dataclass, field
from datetime import datetime, timezone
from threading import Condition, Lock, Thread
from time import monotonic
from uuid import uuid4

from app.data import ARTIFACTS, DATASET, atomic_write
from app.graph import graph
from app.llm import redact
from app.reporting import OUTPUTS, export_run
from app.state import ANALYSIS_STOPPED

AGENTS = {
    "supervisor": ("Supervisor Agent", "Memahami permintaan dan menentukan rute analisis."),
    "pengolahan_data": ("Data Processing Agent", "Mengaudit dataset dan menghitung indikator pendidikan."),
    "klasterisasi": ("Clustering Agent", "Menjalankan K-Means dan memeriksa kualitas hasil."),
    "analisis": ("Analysis & Labeling Agent", "Memberi label relatif dan menyusun bukti indikator."),
    "rekomendasi": ("Recommendation Agent", "Memilih usulan tindak lanjut berdasarkan bukti."),
}
NODE_NAMES = {
    **{node: label for node, (label, _) in AGENTS.items()},
    "__start__": "Mulai", "__end__": "Selesai", "validasi": "Validasi bukti",
    "laporan": "Laporan", "statistik": "Statistik", ANALYSIS_STOPPED: ANALYSIS_STOPPED,
}
FILES = ("summary.md", "run_report.json", "trace.json", "evaluation.json", "clusters.csv",
         "centroids.csv", "graph.png", "graph.mmd", "cluster_plot.png", "data_audit.json",
         "web_events.json")
EXPORT_LOCK = Lock()


def timestamp():
    return datetime.now(timezone.utc).isoformat()


def read_json(path):
    return json.loads(path.read_text(encoding="utf-8"))


def run_folders(root=OUTPUTS):
    if not root.is_dir():
        return []
    folders = [folder for folder in root.iterdir()
               if len(folder.name) == 32 and (folder / "run_report.json").is_file()]
    return sorted(folders, key=lambda folder: (folder / "run_report.json").stat().st_mtime, reverse=True)


def run_detail(folder):
    report = read_json(folder / "run_report.json")
    report.pop("features_ref", None)
    return {
        **report,
        "date": datetime.fromtimestamp((folder / "run_report.json").stat().st_mtime, timezone.utc).isoformat(),
        "trace": read_json(folder / "trace.json") if (folder / "trace.json").is_file() else [],
        "evaluation": read_json(folder / "evaluation.json") if (folder / "evaluation.json").is_file() else None,
        "events": read_json(folder / "web_events.json") if (folder / "web_events.json").is_file() else [],
        "files": [name for name in FILES if (folder / name).is_file()],
    }


def history(root=OUTPUTS):
    items = []
    for folder in run_folders(root):
        try:
            report = read_json(folder / "run_report.json")
            output = report.get("output") or {}
            items.append({
                "id": folder.name, "query": redact(report["query"]), "mode": report["mode"], "model": report.get("model"),
                "status": report["status"], "type": output.get("type"), "province": output.get("province"),
                "date": datetime.fromtimestamp(
                    (folder / "run_report.json").stat().st_mtime, timezone.utc
                ).isoformat(),
            })
        except (OSError, ValueError, KeyError):
            continue
    return items


def summarize_state(state):
    keys = ("query", "intent", "scope", "province", "model", "data_version", "metrics", "label_map",
            "selection", "errors", "revision_count")
    summary = {key: state[key] for key in keys if key in state}
    if state.get("audit"):
        summary["domestic_rows"] = state["audit"]["domestic_rows"]
    if state.get("evidence"):
        summary["evidence_ids"] = list(state["evidence"])
    if state.get("cluster_attempts"):
        summary["candidates"] = [item["k"] for item in state["cluster_attempts"]]
    if state.get("output"):
        summary["output_type"] = state["output"]["type"]
    return summary


@dataclass
class Run:
    query: str
    mode: str
    model: str | None = None
    id: str = field(default_factory=lambda: uuid4().hex)
    events: list = field(default_factory=list)
    condition: Condition = field(default_factory=Condition)
    done: bool = False

    def publish(self, kind, **payload):
        item = {"kind": kind, "at": timestamp(), **payload}
        safe = json.loads(redact(json.dumps(item, ensure_ascii=False)))
        with self.condition:
            self.events.append(safe)
            if kind == "finished":
                self.done = True
            self.condition.notify_all()

    def listen(self, cursor):
        while True:
            with self.condition:
                self.condition.wait_for(lambda: cursor < len(self.events) or self.done, timeout=10)
                pending = self.events[cursor:]
                done = self.done
            for item in pending:
                cursor += 1
                yield f"id: {cursor}\ndata: {json.dumps(item, ensure_ascii=False)}\n\n"
            if done:
                return
            if not pending:
                yield ": heartbeat\n\n"


class RunManager:
    def __init__(self, output_root=OUTPUTS, artifact_root=ARTIFACTS, dataset=DATASET):
        self.output_root = output_root
        self.artifact_root = artifact_root
        self.dataset = dataset
        self.active = None
        self.runs = {}
        self.lock = Lock()

    def start(self, query, mode, model=None):
        with self.lock:
            if self.active and not self.active.done:
                return None
            run = Run(redact(query), mode, model)
            self.runs[run.id] = run
            if len(self.runs) > 20:
                self.runs.pop(next(iter(self.runs)))
            self.active = run
        Thread(target=self.execute, args=(run,), daemon=True).start()
        return run

    def execute(self, run):
        state = {"query": run.query, "mode": run.mode, "request_id": run.id,
                 "dataset": str(self.dataset), "artifact_dir": str(self.artifact_root)}
        if run.model:
            state["model"] = run.model
        started = {}
        updates = {}
        previous = None
        seen = set()
        folder = None
        run.publish("started", query=run.query, mode=run.mode, model=run.model)
        try:
            config = {"recursion_limit": 20, "run_name": "EDUCA-MAS Website",
                      "metadata": {"educa_request_id": run.id, "educa_mode": run.mode}}
            for channel, event in graph.stream(state, config=config,
                                               stream_mode=["tasks", "updates", "values"]):
                if channel == "values":
                    state = event
                elif channel == "updates":
                    updates.update({node: value for node, value in event.items() if isinstance(value, dict)})
                elif "input" in event and event["name"] in NODE_NAMES:
                    node = event["name"]
                    if node.startswith("__"):
                        continue
                    seen.add(node)
                    started[node] = monotonic()
                    run.publish("node_started", node=node, previous=previous,
                                input=summarize_state(event["input"]))
                elif event.get("name") in started:
                    node = event["name"]
                    update = updates.pop(node, {})
                    if not update and isinstance(event.get("result"), list):
                        update = dict(event["result"])
                    step = next((step for step in update.get("trace", []) if step["node"] == node), {})
                    status = update.get("status") or step.get("status", "ok")
                    failed = bool(event.get("error")) or status in ("tool_error", "review_required", "invalid_input")
                    run.publish("node_finished", node=node, status="failed" if failed else (
                        "retry" if status == "rejected" else "completed"
                    ), duration_ms=round(1000 * (monotonic() - started.pop(node))),
                        output=summarize_state(update), trace=step)
                    previous = node
            with EXPORT_LOCK:
                folder = export_run(state, self.output_root)
            final = {"status": state["status"], "output_type": state["output"]["type"],
                     "errors": state.get("errors", [])}
        except Exception as error:
            final = {"status": "tool_error", "errors": [
                f"Workflow tidak dapat selesai. Periksa data dan server lokal ({type(error).__name__})."
            ]}
        for node in AGENTS:
            if node not in seen:
                run.publish("node_skipped", node=node)
        final.update(at=timestamp(), report_id=run.id if folder else None)
        if folder:
            try:
                recorded = [*run.events, {"kind": "finished", **final}]
                atomic_write(folder / "web_events.json", redact(json.dumps(recorded, ensure_ascii=False)).encode())
            except OSError:
                final["errors"].append("Log waktu eksekusi tidak dapat disimpan.")
        run.publish("finished", **final)
